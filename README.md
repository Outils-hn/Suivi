# Suivi

Suivi des colis par QR code, de la logistique au chantier (démo).

- Adresse : https://outils-hn.github.io/Suivi/
- Le QR code de la feuille de colisage ouvre `https://outils-hn.github.io/Suivi/?t=<numéro de tâche>`
  (généré par le module VBA `modQRCode` du classeur de liste de fabrication).
- Pas de compte : le prénom suffit (démo). Un code PIN commun peut être exigé en mettant le réglage `pin_requis` à `oui` dans `suivi_parametres` ; il est alors vérifié dans la base (fonctions `suivi_*`).
- Base : projet Supabase `outils-hn` (Suisse), script à lancer une fois : `supabase/suivi.sql`.

## Tester

- `npm test` : fonctions de calcul (`js/core.js`).
- Check-up dans un navigateur (base simulée) : `python3 -m http.server 8090` puis `node e2e/checkup.mjs out`.

## Bibliothèque incluse
- `js/vendor/jsQR.js` : [jsQR](https://github.com/cozmo/jsQR) 1.4.0 (licence Apache 2.0, voir `js/vendor/jsQR-LICENSE.txt`), lecture des QR codes quand le téléphone n'a pas de lecteur intégré (iPhone). Chargée seulement au premier scan.
