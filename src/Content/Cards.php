<?php
declare(strict_types=1);

namespace OnJoue\Content;

// Contenu des jeux de la deuxième série, par tranche d'âge.
// La difficulté s'adapte à l'âge ; les points, eux, sont les mêmes pour tout le monde.
final class Cards
{
    /** 🎭 Mime minute : un mot ou une scène à mimer. */
    public const MIME = [
        'enfant' => [
            'Pingouin', 'Éléphant', 'Se brosser les dents', 'Faire du vélo', 'Un serpent', 'Un robot',
            'Nager', 'Une poule', 'Un kangourou', 'Un pompier', 'Dormir', 'Manger une glace', 'Un singe',
            'Jouer de la guitare', 'Un dinosaure', 'Sauter à la corde',
        ],
        'ado' => [
            'Un selfie raté', 'Jouer aux jeux vidéo', 'Un DJ', 'Attendre le bus sous la pluie', 'Un zombie',
            'Faire du skate', 'Rater une marche', 'Déballer un colis devant une caméra', 'Un gardien de but',
            'Se réveiller en retard', 'Un chat qui fait tomber un verre', 'Danser à une fête',
        ],
        'adulte' => [
            'Quelqu’un qui essaie de plier un drap-housse', 'Monter un meuble en kit', 'Chercher ses clés partout',
            'Un serveur débordé', 'Faire un créneau difficile', 'Un jardinier qui découvre une limace',
            'Démêler des câbles', 'Ouvrir un bocal récalcitrant', 'Un chef d’orchestre',
            'Une réunion en visio qui coupe', 'Porter trop de sacs de courses', 'Marcher sur un jouet pieds nus',
        ],
    ];

    /** 🚫 Le mot interdit : [mot à faire deviner, [mots interdits]]. Les plus jeunes n'ont que le premier. */
    public const INTERDIT = [
        'enfant' => [
            ['Pizza', ['fromage', 'tomate', 'pâte']],
            ['Chat', ['miaou', 'souris', 'moustaches']],
            ['École', ['maîtresse', 'classe', 'cartable']],
            ['Plage', ['sable', 'mer', 'maillot']],
            ['Anniversaire', ['gâteau', 'bougies', 'cadeaux']],
            ['Pompier', ['feu', 'camion', 'échelle']],
            ['Lapin', ['carotte', 'oreilles', 'sauter']],
            ['Neige', ['froid', 'blanc', 'bonhomme']],
            ['Pirate', ['bateau', 'trésor', 'perroquet']],
            ['Banane', ['jaune', 'fruit', 'singe']],
        ],
        'ado' => [
            ['Pizza', ['fromage', 'tomate', 'pâte']],
            ['Cinéma', ['film', 'écran', 'pop-corn']],
            ['Football', ['ballon', 'but', 'joueur']],
            ['Vacances', ['été', 'voyage', 'partir']],
            ['Selfie', ['photo', 'téléphone', 'visage']],
            ['Concert', ['musique', 'chanteur', 'scène']],
            ['Devoirs', ['école', 'professeur', 'cahier']],
            ['Pyjama', ['dormir', 'nuit', 'lit']],
            ['Vampire', ['sang', 'dents', 'Dracula']],
            ['Parapluie', ['pluie', 'mouillé', 'ouvrir']],
        ],
        'adulte' => [
            ['Pizza', ['fromage', 'tomate', 'pâte']],
            ['Lundi', ['semaine', 'travail', 'matin']],
            ['Café', ['boire', 'tasse', 'noir']],
            ['Embouteillage', ['voiture', 'route', 'bouchon']],
            ['Barbecue', ['grillade', 'saucisse', 'jardin']],
            ['Déménagement', ['cartons', 'maison', 'camion']],
            ['Apéritif', ['boire', 'chips', 'soir']],
            ['Bricolage', ['outils', 'marteau', 'réparer']],
            ['Réveil', ['sonner', 'matin', 'dormir']],
            ['Facture', ['payer', 'argent', 'électricité']],
        ],
    ];

    /** 💥 La catégorie qui explose (choisie selon le plus jeune). */
    public const CATEGORIES = [
        'enfant' => [
            'Des animaux de la ferme', 'Des fruits', 'Ça se trouve dans une cuisine', 'Des choses qui volent',
            'Des jouets', 'Des légumes', 'Des animaux de la mer', 'Des vêtements', 'Des choses rondes', 'Des métiers',
        ],
        'ado' => [
            'Des sports', 'Des pays', 'Ça se trouve dans une salle de bain', 'Des instruments de musique',
            'Des desserts', 'Ça se trouve dans un cartable', 'Des moyens de transport', 'Des métiers',
            'Des choses qui piquent', 'Ça se trouve dans une cuisine',
        ],
        'adulte' => [
            'Des fromages', 'Des capitales', 'Ça se trouve dans une cuisine', 'Des mots qui finissent par « -tion »',
            'Des choses qu’on emporte en vacances', 'Des villes de France', 'Des plats qui se mangent chauds',
            'Des fleurs', 'Des boissons', 'Des légumes verts',
        ],
    ];

    /** 🧠 Même idée ? : phrases à compléter (selon le plus jeune). */
    public const IDEES = [
        'enfant' => [
            'Un animal qui vit dans la mer…', 'Un goûter que tout le monde aime…', 'Une couleur de voiture…',
            'Quelque chose de très froid…', 'Un fruit rouge…', 'Un jouet…', 'Un animal qui fait peur…', 'Un dessert…',
        ],
        'ado' => [
            'Un truc qu’on oublie toujours en vacances…', 'Une excuse pour ne pas faire ses devoirs…',
            'Un sport qui fatigue…', 'Un objet qu’on a toujours dans la poche…', 'Un super-pouvoir…',
            'Un plat de cantine…', 'Une ville où on rêve d’aller…', 'Un animal qu’on aimerait avoir…',
        ],
        'adulte' => [
            'Un truc qu’on oublie toujours en vacances…', 'Une excuse pour être en retard…',
            'Ce qu’on fait en premier le matin…', 'Un objet qu’on perd tout le temps…',
            'Une corvée que personne n’aime…', 'Un plat du dimanche…', 'Un mot qu’on dit quand on se fait mal…',
            'Un endroit où on attend toujours…',
        ],
    ];

    /** 🔢 À combien près ? : estimations à vérifier dans la maison (selon le plus jeune). */
    public const ESTIMATIONS = [
        'enfant' => [
            'Combien de pas entre le canapé et la porte ?', 'Combien de cuillères dans le tiroir ?',
            'Combien de chaussures dans l’entrée ?', 'Combien de sauts à cloche-pied pour traverser la pièce ?',
            'Combien de coussins dans la maison ?', 'Combien de fenêtres dans la maison ?',
        ],
        'ado' => [
            'Combien de pas entre le canapé et la porte ?', 'Combien de livres sur l’étagère ?',
            'Combien de marches dans l’escalier ?', 'Combien de prises électriques dans la pièce ?',
            'Combien de chaussures dans l’entrée ?', 'Combien de cuillères dans le tiroir ?',
        ],
        'adulte' => [
            'Combien de pas entre le canapé et la porte ?', 'Combien de livres sur l’étagère ?',
            'Combien de secondes pour faire le tour de la table en marchant ?', 'Combien de prises électriques dans la pièce ?',
            'Combien de pâtes crues tiennent dans une main ?', 'Combien de marches dans l’escalier ?',
        ],
    ];

    /** 🗣️ Question piège : mots à éviter selon l'âge du joueur, et idées de questions pour le piéger. */
    public const PIEGE_MOTS = [
        'enfant' => ['oui'],
        'ado' => ['oui', 'non'],
        'adulte' => ['oui', 'non', 'euh'],
    ];

    public const PIEGE_QUESTIONS = [
        'oui' => ['Tu t’appelles bien {nom} ?', 'Tu aimes les vacances ?', 'C’est toi qui joues, là ?', 'Tu as deux mains ?'],
        'non' => ['Tu es un dinosaure ?', 'Tu as déjà marché sur la Lune ?', 'Tu détestes les bonbons ?', 'Tu dors debout ?'],
        'euh' => ['Quel temps fera-t-il dans trois ans ?', 'Cite trois légumes violets.', 'Combien font 17 fois 3 ?', 'Raconte ton rêve de cette nuit.'],
    ];
}
