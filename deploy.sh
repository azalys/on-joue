#!/usr/bin/env bash
# Met en ligne « On joue ! » : ./deploy.sh
# Une seule fois, pour ne plus jamais taper le mot de passe SSH : ./deploy.sh --cle
#
# 1. lance les tests (si PHP est installé sur cet ordinateur)
# 2. envoie les fichiers sur le serveur (rsync par SSH), sans toucher aux données (data/)
# 3. écrit config.php sur le serveur à partir de deploy.env (mot de passe compris, jamais dans Git)
#    (les comptes famille sont dans la base : un déploiement ne les touche pas)
# 4. vérifie la connexion à la base (les tables sont créées au premier passage) et que le site répond
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f deploy.env ]; then
  echo "❌ deploy.env est introuvable."
  echo "   cp deploy.env.example deploy.env   puis complète-le (mot de passe de la base…)."
  exit 1
fi
set -a
# shellcheck disable=SC1091
. ./deploy.env
set +a

for var in DEPLOY_SSH DEPLOY_PATH DB_HOST DB_NAME DB_USER DB_PASSWORD; do
  if [ -z "${!var:-}" ]; then
    echo "❌ $var est vide dans deploy.env"
    exit 1
  fi
done
DB_PORT="${DB_PORT:-5432}"
DEMO_CAPSULE_SECONDS="${DEMO_CAPSULE_SECONDS:-120}"
for var in DB_PORT DEMO_CAPSULE_SECONDS; do
  if ! [[ "${!var}" =~ ^[0-9]+$ ]]; then
    echo "❌ $var doit être un nombre dans deploy.env"
    exit 1
  fi
done
if [[ "$DEPLOY_PATH" == *"'"* ]]; then
  echo "❌ DEPLOY_PATH ne doit pas contenir d'apostrophe"
  exit 1
fi

# ---------- connexion SSH ----------
# Une seule connexion, réutilisée par toutes les étapes : au pire, le mot de passe est demandé une fois.
SSH_CTL="/tmp/onjoue-ssh-$$"
SSH_OPTS=(-o ControlMaster=auto -o "ControlPath=$SSH_CTL" -o ControlPersist=120)
remote() { ssh "${SSH_OPTS[@]}" "$DEPLOY_SSH" "$@"; }
close_ssh() { ssh -o "ControlPath=$SSH_CTL" -O exit "$DEPLOY_SSH" >/dev/null 2>&1 || true; }
trap close_ssh EXIT

# Installe la clé SSH de cet ordinateur sur le serveur (mot de passe demandé une dernière fois).
if [ "${1:-}" = "--cle" ]; then
  KEY="$HOME/.ssh/id_ed25519"
  if [ ! -f "$KEY" ]; then
    echo "▶ Création d'une clé SSH ($KEY)"
    mkdir -p "$HOME/.ssh" && chmod 700 "$HOME/.ssh"
    ssh-keygen -q -t ed25519 -N "" -C "on-joue deploy" -f "$KEY"
  fi
  echo "▶ Installation de la clé sur $DEPLOY_SSH (ton mot de passe SSH, une dernière fois)"
  PUB="$(cat "$KEY.pub")"
  remote "mkdir -p ~/.ssh && chmod 700 ~/.ssh && touch ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys && (grep -qxF '$PUB' ~/.ssh/authorized_keys || echo '$PUB' >> ~/.ssh/authorized_keys)"
  close_ssh
  if ssh -o BatchMode=yes -o ConnectTimeout=15 -i "$KEY" "$DEPLOY_SSH" true 2>/dev/null; then
    echo "✅ C'est fait : ./deploy.sh ne te demandera plus de mot de passe."
  else
    echo "⚠ La clé est envoyée, mais la connexion sans mot de passe ne marche pas encore."
    echo "  Vérifie dans l'admin alwaysdata (Accès distant > SSH) que la connexion par clé est autorisée."
  fi
  exit 0
fi

echo "▶ Tests"
if command -v php >/dev/null 2>&1; then
  if ! php tests/run.php >/tmp/onjoue-tests.log 2>&1; then
    cat /tmp/onjoue-tests.log
    echo "❌ Des tests échouent : rien n'a été mis en ligne."
    exit 1
  fi
  echo "  ✔ $(tail -n 1 /tmp/onjoue-tests.log)"
else
  echo "  ⚠ PHP n'est pas installé sur cet ordinateur : tests non lancés."
fi
if command -v git >/dev/null 2>&1 && [ -n "$(git status --porcelain 2>/dev/null)" ]; then
  echo "  ⚠ Des modifications ne sont pas commitées : elles sont quand même mises en ligne."
fi

if ! ssh -o BatchMode=yes -o ConnectTimeout=15 "$DEPLOY_SSH" true >/dev/null 2>&1; then
  echo "  💡 Pour ne plus taper ton mot de passe SSH : ./deploy.sh --cle (une seule fois)."
fi

echo "▶ Envoi des fichiers vers $DEPLOY_SSH:$DEPLOY_PATH"
remote "mkdir -p '$DEPLOY_PATH'"
# --delete retire du serveur les fichiers supprimés ici ; les éléments exclus (données, config.php) sont conservés.
rsync -az --delete -e "ssh ${SSH_OPTS[*]}" \
  --exclude '.git/' \
  --exclude 'data/' \
  --exclude 'config.php' \
  --exclude 'deploy.env' \
  --exclude 'deploy.env.example' \
  --exclude 'deploy.sh' \
  --exclude 'tests/' \
  --exclude 'node_modules/' \
  --exclude '.DS_Store' \
  ./ "$DEPLOY_SSH:$DEPLOY_PATH/"
echo "  ✔ fichiers envoyés"
# Numéro de version dans l'adresse de la feuille de style : impossible de recevoir l'ancienne (cache, Cloudflare).
VERSION="$(git rev-parse --short HEAD 2>/dev/null || echo x)-$(date +%s)"
remote "sed -i 's/?v=[A-Za-z0-9-]*\"/?v=$VERSION\"/g' '$DEPLOY_PATH/public/index.html'"
# Même numéro sur chaque import entre fichiers JavaScript : jamais de mélange ancienne / nouvelle version.
remote "find '$DEPLOY_PATH/public/js' -name '*.js' -exec sed -i -E \"s#(from '\\.{1,2}/[^']+\\.js)(\\?v=[A-Za-z0-9-]*)?'#\\1?v=$VERSION'#g\" {} +"
echo "  ✔ version $VERSION"

echo "▶ Configuration (config.php)"
# Chaîne PHP entre apostrophes : on échappe \ et '.
php_str() {
  local s=$1
  s=${s//\\/\\\\}
  s=${s//\'/\\\'}
  printf "'%s'" "$s"
}
{
  echo "<?php"
  echo "// Généré par deploy.sh à partir de deploy.env : ne pas modifier sur le serveur."
  echo "return ["
  echo "    'signup_code' => $(php_str "${SIGNUP_CODE:-}"),"
  echo "    'demo_capsule_seconds' => $DEMO_CAPSULE_SECONDS,"
  echo "    'db' => ["
  echo "        'driver' => 'pgsql',"
  echo "        'host' => $(php_str "$DB_HOST"),"
  echo "        'port' => $DB_PORT,"
  echo "        'name' => $(php_str "$DB_NAME"),"
  echo "        'user' => $(php_str "$DB_USER"),"
  echo "        'password' => $(php_str "$DB_PASSWORD"),"
  echo "    ],"
  echo "];"
} | remote "umask 077 && cat > '$DEPLOY_PATH/config.php'"
echo "  ✔ config.php écrit (lisible par toi seul)"

echo "▶ Base de données"
# Le script PHP de vérification est envoyé tel quel (aucune variable du shell dedans).
if ! remote "cd '$DEPLOY_PATH' && php" <<'PHP'
<?php
require 'src/bootstrap.php';
$c = onjoue_config();
try {
    OnJoue\Db::connect($c['db'], $c['data_dir']);
    echo "  ✔ connexion PostgreSQL OK, tables prêtes", PHP_EOL;
} catch (Throwable $e) {
    $msg = preg_replace('/\s+/', ' ', $e->getMessage());
    echo "  ❌ PostgreSQL refuse la connexion (utilisateur {$c['db']['user']}, base {$c['db']['name']}, serveur {$c['db']['host']})", PHP_EOL;
    if (stripos($msg, 'password authentication failed') !== false) {
        echo "     Mot de passe refusé : vérifie DB_PASSWORD et DB_USER dans deploy.env (mot de passe entre apostrophes),", PHP_EOL;
        echo "     ou réinitialise le mot de passe de l'utilisateur dans l'admin alwaysdata (Bases de données > PostgreSQL > Utilisateurs).", PHP_EOL;
    } elseif (stripos($msg, 'does not exist') !== false) {
        echo "     Base ou utilisateur inexistant : vérifie DB_NAME et DB_USER dans l'admin alwaysdata.", PHP_EOL;
    } elseif (stripos($msg, 'permission denied') !== false) {
        echo "     Droits manquants : donne à cet utilisateur l'accès à la base dans l'admin alwaysdata.", PHP_EOL;
    } else {
        echo "     Détail : $msg", PHP_EOL;
    }
    exit(1);
}
PHP
then
  echo "❌ Les fichiers sont en ligne, mais le site ne pourra pas fonctionner tant que la base refuse la connexion."
  echo "   Corrige deploy.env puis relance ./deploy.sh."
  exit 1
fi

if [ -n "${SITE_URL:-}" ] && command -v curl >/dev/null 2>&1; then
  echo "▶ Vérification de $SITE_URL"
  # La page annonce-t-elle la nouvelle version, et chaque fichier JavaScript se charge-t-il ?
  PAGE="$(curl -fsS --max-time 15 "${SITE_URL%/}/?t=$RANDOM" 2>/dev/null || true)"
  if [[ "$PAGE" == *"app.js?v=$VERSION"* ]]; then
    echo "  ✔ la page annonce la version $VERSION"
  else
    echo "  ❌ la page reçue n'annonce pas la version $VERSION (ancienne page en cache ? Cloudflare : Caching > Purge Everything)"
    echo "     version annoncée : $(printf '%s' "$PAGE" | grep -o 'app\.js?v=[^\"]*' | head -1)"
  fi
  BAD=0
  for f in $(remote "cd '$DEPLOY_PATH/public' && find js -name '*.js'"); do
    INFO="$(curl -sS --max-time 15 -o /dev/null -w '%{http_code} %{content_type}' "${SITE_URL%/}/$f?v=$VERSION" 2>&1 || true)"
    if [[ "$INFO" != 200\ *javascript* ]]; then
      echo "  ❌ $f : $INFO"
      BAD=1
    fi
  done
  [ "$BAD" = 0 ] && echo "  ✔ les fichiers JavaScript se chargent (code 200, type JavaScript)"
  # Fichier témoin : on vérifie que le site sert bien le dossier qu'on vient d'envoyer.
  TOKEN="$(date +%s)-$RANDOM"
  remote "echo '$TOKEN' > '$DEPLOY_PATH/public/deploy-check.txt'"
  SEEN="$(curl -fsS --max-time 15 "${SITE_URL%/}/deploy-check.txt?t=$TOKEN" 2>/dev/null || true)"
  remote "rm -f '$DEPLOY_PATH/public/deploy-check.txt'"
  if [ "$SEEN" = "$TOKEN" ]; then
    if curl -fsS --max-time 15 "${SITE_URL%/}/api.php?r=%2Ftime" >/dev/null 2>&1; then
      echo "  ✔ le site sert bien les fichiers envoyés et PHP répond"
    else
      echo "  ⚠ le site sert bien ce dossier, mais PHP ne répond pas : vérifie que le site est de type PHP (8.1 ou plus) dans l'admin alwaysdata."
    fi
  else
    echo "  ❌ $SITE_URL ne sert PAS le dossier où les fichiers viennent d'être envoyés ($DEPLOY_PATH/public)."
    echo "     Deux solutions :"
    echo "     - dans l'admin alwaysdata (Web > Sites), mettre le répertoire racine du site sur /$DEPLOY_PATH/public/"
    echo "     - ou changer DEPLOY_PATH dans deploy.env pour le dossier que le site utilise (sans le /public final)."
    exit 1
  fi
fi

echo "✅ Mise en ligne terminée."
