# Journal des versions de Suivi

## 0.10.0 — 12 décembre 2026
- Nouveauté : page d'une tâche plus claire. Une barre de progression (Colisé · Parti · Reçu), un seul gros bouton en bas pour la prochaine étape, les autres actions en petits liens, et l'historique replié.
- Boutons de zone, de colis et de validation plus petits (toujours faciles à toucher).

## 0.9.1 — 12 décembre 2026
- Nouveauté : finitions avant démo. Sur téléphone, une étape touchée ne reste plus encadrée comme si elle était choisie, et le filtre par zone tient proprement sur une ligne.
- Le message « Écris ton prénom » disparaît dès qu'on commence à écrire.

## 0.9 — 9 décembre 2026
- Nouveauté : à la logistique, on scanne la tâche colisée, on indique le nombre de colis et on touche la zone de stockage (Pyramide, Quai A, Quai B). La page de la tâche affiche ensuite en grand où elle se trouve.
- « Elle a bougé » : changer de zone en deux touches, le déplacement reste dans l'historique.
- Toutes les tâches : colonne Zone et filtre par zone. Plusieurs zones possibles si les colis sont séparés.
- Les étapes Parti / Reçu au chantier restent comme avant ; une fois partie, la tâche n'a plus de zone.

## 0.8 — 9 décembre 2026
- Nouveauté : le scanner de l'appli lit bien mieux les QR codes petits, un peu flous ou affichés sur un écran. La version 0.5 avait empiré la lecture sur iPhone ; c'est corrigé.
- L'appli essaie maintenant plusieurs cadrages de l'image, l'un après l'autre (image entière, puis zones centrales).

## 0.7 — 9 décembre 2026
- Nouveauté : le QR code porte le chantier et la tâche. Le chantier s'affiche au-dessus du numéro, et un même numéro de tâche sur deux chantiers donne bien deux tâches séparées.
- Liste « Toutes les tâches » : colonne Chantier, recherche par tâche ou par chantier.
- Ouvrir une tâche à la main : champ Chantier en plus. Les QR déjà imprimés (sans chantier) marchent toujours.

## 0.6 — 9 décembre 2026
- Nouveauté : plus de code PIN pour la démo. On écrit simplement son prénom la première fois (ou on le touche s'il est déjà connu), et le téléphone s'en souvient.
- Un nouveau prénom rejoint tout seul la liste des personnes.
- Le code peut être remis à tout moment depuis la base (réglage « pin_requis »), sans changer l'appli.

## 0.5 — 8 décembre 2026
- Nouveauté : le scanner lit mieux les QR codes, même petits ou un peu loin. La caméra filme en haute définition et l'appli lit le centre de l'image sans le réduire.
- Mise au point automatique en continu quand le téléphone le permet (Android).
- Petite aide sous le cadre : reculer à 25–30 cm si l'image est floue.

## 0.4 — 7 décembre 2026
- Nouveauté : bouton « Scanner » dans l'appli. On vise le QR code de la feuille et la tâche s'ouvre directement, sans passer par la bannière de l'appareil photo, et en restant dans l'appli installée.
- Un QR code qui n'est pas une feuille de colisage est refusé. Si la caméra est refusée, on peut taper le numéro de la tâche.
- La caméra s'éteint dès que le QR est lu ou que la fenêtre est fermée. Le bouton Retour du téléphone revient à la page précédente.
- Lecture par le lecteur du téléphone (Android) ou par la bibliothèque libre jsQR (iPhone), incluse dans l'appli.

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
