#!/usr/bin/env bash
# Met en ligne « On joue ! » : ./deploy.sh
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

echo "▶ Envoi des fichiers vers $DEPLOY_SSH:$DEPLOY_PATH"
ssh "$DEPLOY_SSH" "mkdir -p '$DEPLOY_PATH'"
# --delete retire du serveur les fichiers supprimés ici ; les éléments exclus (données, config.php) sont conservés.
rsync -az --delete \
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
} | ssh "$DEPLOY_SSH" "umask 077 && cat > '$DEPLOY_PATH/config.php'"
echo "  ✔ config.php écrit (lisible par toi seul)"

echo "▶ Base de données"
ssh "$DEPLOY_SSH" "cd '$DEPLOY_PATH' && php -r 'require \"src/bootstrap.php\"; \$c = onjoue_config(); OnJoue\\Db::connect(\$c[\"db\"], \$c[\"data_dir\"]); echo \"  ✔ connexion PostgreSQL OK, tables prêtes\", PHP_EOL;'"

if [ -n "${SITE_URL:-}" ] && command -v curl >/dev/null 2>&1; then
  echo "▶ Vérification de $SITE_URL"
  if curl -fsS --max-time 15 "${SITE_URL%/}/api.php?r=%2Ftime" >/dev/null; then
    echo "  ✔ le site répond"
  else
    echo "  ⚠ le site ne répond pas encore : vérifie dans l'admin alwaysdata que le site pointe vers $DEPLOY_PATH/public"
  fi
fi

echo "✅ Mise en ligne terminée."
