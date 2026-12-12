// Suivi - fonctions pures (sans page), testees par tests/core.test.js

export const VERSION = "0.10.0";

// Les 3 etapes du parcours d'une tache. « zone » : on indique ou la tache est stockee a la logistique.
export const ETAPES = [
  { k: "pret", nom: "Colisé · stocké", court: "Colisé", aide: "Nombre de colis et zone de stockage", colis: true, zone: true },
  { k: "parti", nom: "Parti au chantier", court: "Parti", aide: "Chargé dans le camion", colis: false },
  { k: "recu", nom: "Reçu au chantier", court: "Reçu", aide: "Colis comptés à l'arrivée", colis: true },
];

// Changement de zone d'une tache stockee : pas une etape du parcours, l'etat ne change pas
export const DEPLACE = { k: "deplace", nom: "Déplacée", court: "Déplacée", aide: "Nouvelle zone de stockage", colis: false, zone: true };

export const STATUTS = {
  nouveau: { nom: "Jamais scannée", ton: "neutre" },
  pret: { nom: "Stockée", ton: "accent" },
  parti: { nom: "En route", ton: "accent" },
  recu: { nom: "Reçu", ton: "ok" },
  incomplet: { nom: "Incomplet", ton: "danger" },
};

export const etape = (k) => (k === "deplace" ? DEPLACE : ETAPES.find((e) => e.k === k) ?? null);

/** « Quai A » ou « Pyramide + Quai B » ; "" si aucune zone. */
export const texteZones = (z) => (Array.isArray(z) && z.length ? z.join(" + ") : "");

/** Ajoute ou retire une zone de la selection (plusieurs zones possibles pour une tache). */
export function basculerZone(liste, z) {
  return liste.includes(z) ? liste.filter((x) => x !== z) : [...liste, z];
}
export const statut = (k) => STATUTS[k] ?? STATUTS.nouveau;

/** Etape logique suivante (celle qu'on met en avant), null si la tache est arrivee. */
export function etapeSuivante(st) {
  return { nouveau: "pret", pret: "parti", parti: "recu" }[st] ?? null;
}

/** Numero de tache lu dans l'adresse (?t=T1234), nettoye ; "" si absent. */
export function numeroDepuisUrl(search) {
  const t = new URLSearchParams(search).get("t") ?? "";
  return t.trim().slice(0, 60);
}

/** Numero de chantier (affaire) lu dans l'adresse (?a=4521&t=T12) ; "" si absent (anciens QR). */
export function affaireDepuisUrl(search) {
  const a = new URLSearchParams(search).get("a") ?? "";
  return a.trim().slice(0, 40);
}

/**
 * Chantier + tache lus dans un QR code scanne depuis l'appli : { affaire, numero }, ou null
 * pour un QR qui n'a rien a voir. Meme regles que numeroDepuisScan.
 */
export function cibleDepuisScan(texte, origineApp = "") {
  const s = String(texte ?? "").trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    let u;
    try { u = new URL(s); } catch (e) { return null; }
    const numero = numeroDepuisScan(s, origineApp);
    return numero ? { affaire: affaireDepuisUrl(u.search), numero } : null;
  }
  const numero = numeroDepuisScan(s, origineApp);
  return numero ? { affaire: "", numero } : null;
}

/**
 * Numero de tache lu dans un QR code scanne depuis l'appli.
 * Accepte le lien de Suivi (outils-hn.github.io/Suivi/?t=...) ou un lien vers l'appli elle-meme
 * (origineApp, ex. location.origin + location.pathname), ou un numero seul.
 * Renvoie "" pour un QR qui n'a rien a voir (pub, autre site) : on ne l'ouvre pas.
 */
export function numeroDepuisScan(texte, origineApp = "") {
  const s = String(texte ?? "").trim();
  if (!s) return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    let u;
    try { u = new URL(s); } catch (e) { return ""; }
    const suivi = u.hostname.toLowerCase() === "outils-hn.github.io" && /^\/suivi\/?(index\.html)?$/i.test(u.pathname);
    const local = origineApp && (u.origin + u.pathname).replace(/index\.html$/, "") === origineApp.replace(/index\.html$/, "");
    return suivi || local ? numeroDepuisUrl(u.search) : "";
  }
  // QR sans lien (reglage QR_URL_BASE vide dans Excel) : le numero seul, sans espace
  return /^[A-Za-z0-9._\/-]{1,40}$/.test(s) ? s : "";
}

/** Nombre de colis propose par defaut quand on ouvre une etape. */
export function colisParDefaut(k, tache) {
  if (k === "recu") return tache?.nb_colis_prevus ?? 1;
  if (k === "pret") return tache?.nb_colis_prevus ?? 1;
  return null;
}

/** Garde un nombre de colis entre 0 et 999. */
export function bornerColis(v) {
  const n = Math.round(Number(String(v).replace(",", ".")));
  if (!Number.isFinite(n)) return 0;
  return Math.min(999, Math.max(0, n));
}

/** « Incomplet : 2/3 colis reçus » (ou "" si rien a signaler). */
export function texteIncomplet(tache) {
  if (!tache || tache.statut !== "incomplet") return "";
  return `Incomplet : ${tache.nb_colis_recus ?? 0}/${tache.nb_colis_prevus ?? "?"} colis reçus`;
}

/** « 3 colis » / « 1 colis » (colis est invariable) ; "" si pas de nombre. */
export const texteColis = (n) => (n == null ? "" : `${n} colis`);

const FMT_DATE = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "short", year: "numeric" });
const FMT_HEURE = new Intl.DateTimeFormat("fr-CH", { hour: "2-digit", minute: "2-digit" });

/** « aujourd'hui 14:20 », « hier 08:05 » ou « 3 déc. 2026, 14:20 ». */
export function dateCourte(iso, maintenant = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const jour = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ecart = Math.round((jour(maintenant) - jour(d)) / 86400000);
  const h = FMT_HEURE.format(d);
  if (ecart === 0) return `aujourd'hui ${h}`;
  if (ecart === 1) return `hier ${h}`;
  return `${FMT_DATE.format(d)}, ${h}`;
}

/** Temps restant pour annuler (5 min apres l'enregistrement), en secondes. */
export function secondesPourAnnuler(creeIso, maintenant = Date.now()) {
  const reste = 300 - Math.floor((maintenant - new Date(creeIso).getTime()) / 1000);
  return Math.max(0, Math.min(300, reste));
}

export const minSec = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Taille de l'image reduite : le plus grand cote ramene a « max » (jamais agrandie). */
export function tailleReduite(l, h, max) {
  if (!l || !h) return { l: 0, h: 0 };
  const r = Math.min(1, max / Math.max(l, h));
  return { l: Math.round(l * r), h: Math.round(h * r) };
}

/** Filtre de la liste des taches : texte cherche (tache ou chantier) + groupe de statut + zone de stockage. */
export function filtrerTaches(taches, texte, groupe, zone = "") {
  const q = (texte ?? "").trim().toLowerCase();
  return taches.filter((t) => {
    if (q && !t.numero.toLowerCase().includes(q) && !(t.affaire ?? "").toLowerCase().includes(q)) return false;
    if (zone && !(t.statut === "pret" && (t.zones ?? []).includes(zone))) return false;
    if (groupe === "route") return t.statut === "pret" || t.statut === "parti";
    if (groupe === "incomplet") return t.statut === "incomplet";
    if (groupe === "recu") return t.statut === "recu";
    return true;
  });
}

/** Adresse de la page d'une tache (celle que porte le QR code). */
export const lienTache = (base, numero, affaire = "") =>
  `${base}?${affaire ? `a=${encodeURIComponent(affaire)}&` : ""}t=${encodeURIComponent(numero)}`;
