<?php
declare(strict_types=1);

namespace OnJoue\Content;

// Missions secrètes, rangées par tranche d’âge.
// Toutes valent le même nombre de points : seule la difficulté s’adapte à l’âge.
final class Missions
{
    public const LIST = [
      'enfant' => [
        'Fais dire « banane » à quelqu’un.',
        'Fais rire quelqu’un sans dire un seul mot.',
        'Obtiens qu’on te passe le pain sans dire le mot « pain ».',
        'Fais un clin d’œil à chaque personne de la table sans te faire remarquer.',
        'Fais dire « oui » trois fois de suite à la même personne.',
        'Place le mot « dinosaure » dans une phrase sans que ça paraisse bizarre.',
        'Fais applaudir quelqu’un.',
        'Fais dire « chocolat » à un adulte.',
        'Fredonne une chanson jusqu’à ce que quelqu’un te demande ce que c’est.',
        'Fais un compliment à chaque personne de la table.',
        'Fais dire ton prénom trois fois à quelqu’un.',
        'Fais lever quelqu’un de table pour aller chercher quelque chose.',
        'Fais en sorte que quelqu’un te tape dans la main.',
        'Fais parler quelqu’un de son animal préféré.',
      ],
      'ado' => [
        'Fais dire « incroyable » à deux personnes différentes.',
        'Lance un débat sur un sujet inutile, par exemple la meilleure forme de pâtes.',
        'Place les mots « licorne », « tracteur » et « wifi » dans la conversation.',
        'Fais raconter un souvenir d’enfance à quelqu’un.',
        'Fais déplacer la carafe par quelqu’un sans le lui demander directement.',
        'Imite discrètement les gestes de quelqu’un pendant deux minutes.',
        'Fais dire « c’est vrai ? » à quelqu’un.',
        'Fais rimer trois de tes phrases sans qu’on te le fasse remarquer.',
        'Fais rire toute la table en même temps.',
        'Pose une question à laquelle tout le monde répond en même temps.',
        'Fais en sorte que quelqu’un te demande « ça va ? ».',
        'Commence trois phrases par « Figurez-vous que… ».',
        'Fais dire « vacances » à un adulte.',
        'Fais citer un film de dessin animé à un adulte.',
      ],
      'adulte' => [
        'Fais trinquer deux personnes sans dire le mot « santé ».',
        'Fais raconter à quelqu’un sa pire coupe de cheveux.',
        'Place « hippopotame » dans une conversation sérieuse.',
        'Fais dire « c’est pas faux » à quelqu’un.',
        'Fais-toi resservir sans rien demander.',
        'Fais parler deux personnes de leur tout premier travail.',
        'Fais proposer une sortie pour le week-end par quelqu’un d’autre.',
        'Glisse « saperlipopette » dans la conversation sans qu’on le relève.',
        'Fais dire « je n’en reviens pas » à quelqu’un.',
        'Fais changer trois fois de sujet de conversation.',
        'Fais en sorte que deux personnes se tapent dans la main.',
        'Fais citer un chanteur des années 80 à quelqu’un.',
        'Fais complimenter le repas par deux personnes différentes.',
        'Fais raconter à un enfant de la table sa meilleure blague.',
      ],
    ];
}
