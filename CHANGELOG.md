# Journal des versions de Suivi

## 0.3 — 7 décembre 2026
- Nouveauté : sur une tâche jamais scannée, l'étape 1 n'est plus en bleu plein (on aurait cru qu'elle était déjà faite) : elle a un simple contour et la mention « À faire ». Le bleu plein ne sert plus qu'à l'étape suivante d'une tâche déjà commencée.

## 0.2 — 7 décembre 2026
- Nouveauté : l'appli se comporte davantage comme une vraie appli sur téléphone. La page ne rebondit plus quand on la tire, une page courte ne bouge plus du tout, et installée sur l'écran d'accueil elle s'ouvre en plein écran.
- Pas de tirer-pour-rafraîchir, pas de flash gris au toucher, pas de zoom par double toucher.
- Réglages d'installation pour iPhone et Android (nom, orientation portrait, barre d'état).

## 0.1 — 5 décembre 2026
- Nouveauté : première version de démo. On scanne le QR code de la feuille de colisage et on indique en un clic où en est la tâche : prête à la logistique, partie au chantier, reçue au chantier.
- Identification sans compte : prénom choisi dans une liste et code PIN commun, retenus par le téléphone.
- Nombre de colis à la logistique et à l'arrivée : alerte « Incomplet » si des colis manquent.
- Photo facultative (réduite sur le téléphone avant l'envoi), remarque, annulation possible pendant 5 minutes.
- Page « Toutes les tâches » : état de chaque tâche, recherche, filtres, ouverture d'une tâche au clavier, gestion des prénoms.
- Données dans le projet Supabase en Suisse, accessibles seulement avec le PIN (script `supabase/suivi.sql`).
