// Suivi - lecteur de QR code integre a l'appli (camera arriere du telephone).
// Lecteur du telephone (BarcodeDetector) quand il existe (Android), sinon la bibliotheque jsQR
// (js/vendor/jsQR.js, licence Apache 2.0), chargee seulement au premier scan.

let flux = null;       // flux camera en cours
let boucle = 0;        // minuteur de lecture
let lecteur = null;    // fonction (video, canvas) -> Promise<texte | "">

/** Charge le lecteur une seule fois : celui du telephone si possible, sinon jsQR. */
async function preparerLecteur() {
  if (lecteur) return lecteur;
  try {
    if ("BarcodeDetector" in window && (await BarcodeDetector.getSupportedFormats()).includes("qr_code")) {
      const det = new BarcodeDetector({ formats: ["qr_code"] });
      lecteur = async (video) => (await det.detect(video))[0]?.rawValue ?? "";
      return lecteur;
    }
  } catch (e) { /* lecteur du telephone indisponible : on passe a jsQR */ }
  if (!window.jsQR) {
    await new Promise((ok, ko) => {
      const s = document.createElement("script");
      s.src = "js/vendor/jsQR.js?v=1.4.0";
      s.onload = ok; s.onerror = () => ko(new Error("Lecteur de QR code introuvable : recharge la page."));
      document.head.appendChild(s);
    });
  }
  lecteur = async (video, canvas) => {
    // On ne lit que le carre central (la zone du cadre de visee), en pleine definition :
    // un petit QR vu de loin garde assez de pixels. Reduit a 1000 px max pour rester rapide.
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) return "";
    const cote = Math.round(Math.min(w, h) * 0.75);
    const sx = Math.round((w - cote) / 2), sy = Math.round((h - cote) / 2);
    const k = Math.min(1, 1000 / cote);
    canvas.width = canvas.height = Math.round(cote * k);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(video, sx, sy, cote, cote, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return window.jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? "";
  };
  return lecteur;
}

/** Message clair selon la raison pour laquelle la camera ne s'ouvre pas. */
function texteErreurCamera(e) {
  if (!navigator.mediaDevices?.getUserMedia) return "Ce navigateur ne donne pas accès à la caméra. Tape le numéro de la tâche.";
  if (e?.name === "NotAllowedError" || e?.name === "SecurityError")
    return "Accès à la caméra refusé. Autorise-le dans les réglages du téléphone (Safari ou Chrome › Caméra), ou tape le numéro de la tâche.";
  if (e?.name === "NotFoundError" || e?.name === "OverconstrainedError") return "Aucune caméra trouvée. Tape le numéro de la tâche.";
  if (e?.name === "NotReadableError") return "La caméra est déjà utilisée par une autre appli. Ferme-la puis réessaie.";
  return e?.message || "Impossible d'ouvrir la caméra.";
}

/** Coupe la camera (toujours appele a la fermeture : la lumiere de la camera doit s'eteindre). */
export function arreterScan() {
  clearTimeout(boucle); boucle = 0;
  if (flux) { for (const t of flux.getTracks()) t.stop(); flux = null; }
}

/**
 * Lance la lecture dans la fenetre de scan.
 * - interpreter(texte) -> numero de tache ou "" (QR etranger)
 * - surTache(numero) appele une seule fois quand un bon QR est lu
 * - el : { video, canvas, message, secours } elements de la fenetre
 */
export async function lancerScan({ interpreter, surTache, el }) {
  arreterScan();
  el.message.textContent = "Ouverture de la caméra…";
  el.message.className = "scan-msg";
  el.secours.classList.add("hidden");
  try {
    // Haute definition demandee (sinon la camera envoie souvent du 640 x 480, trop peu pour un QR de 4 cm)
    flux = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
    });
  } catch (e) {
    el.message.textContent = texteErreurCamera(e);
    el.message.className = "scan-msg erreur";
    el.secours.classList.remove("hidden");
    return;
  }
  // Mise au point automatique en continu quand le telephone le permet (Android ; Safari l'ignore)
  try {
    const piste = flux.getVideoTracks()[0];
    if (piste?.getCapabilities?.().focusMode?.includes("continuous")) await piste.applyConstraints({ advanced: [{ focusMode: "continuous" }] });
  } catch (e) { /* reglage non disponible : sans gravite */ }
  el.video.srcObject = flux;
  try { await el.video.play(); } catch (e) { /* iPhone : la lecture demarre quand meme (muted + playsinline) */ }

  let lire;
  try { lire = await preparerLecteur(); } catch (e) {
    arreterScan();
    el.message.textContent = e.message; el.message.className = "scan-msg erreur";
    el.secours.classList.remove("hidden");
    return;
  }
  el.message.textContent = "Vise le QR code de la feuille de colisage";

  let dernierRefus = "";
  const tour = async () => {
    if (!flux) return;
    let texte = "";
    try { texte = await lire(el.video, el.canvas); } catch (e) { texte = ""; }
    if (!flux) return;
    if (texte) {
      const numero = interpreter(texte);
      if (numero) {
        arreterScan();
        try { navigator.vibrate?.(60); } catch (e) { /* pas de vibration sur iPhone */ }
        surTache(numero);
        return;
      }
      if (texte !== dernierRefus) {
        dernierRefus = texte;
        el.message.textContent = "Ce QR code n'est pas une feuille de colisage.";
        el.message.className = "scan-msg erreur";
      }
    }
    boucle = setTimeout(tour, 150);
  };
  tour();
}
