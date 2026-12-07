// Suivi - fonctions pures (sans page), testees par tests/core.test.js

export const VERSION = "0.2";

// Les 3 etapes du parcours d'une tache
export const ETAPES = [
  { k: "pret", nom: "Prêt à la logistique", court: "Prêt", aide: "Contrôlé, nombre de colis", colis: true },
  { k: "parti", nom: "Parti au chantier", court: "Parti", aide: "Chargé dans le camion", colis: false },
  { k: "recu", nom: "Reçu au chantier", court: "Reçu", aide: "Colis comptés à l'arrivée", colis: true },
];

export const STATUTS = {
  nouveau: { nom: "Jamais scannée", ton: "neutre" },
  pret: { nom: "Prêt", ton: "accent" },
  parti: { nom: "En route", ton: "accent" },
  recu: { nom: "Reçu", ton: "ok" },
  incomplet: { nom: "Incomplet", ton: "danger" },
};

export const etape = (k) => ETAPES.find((e) => e.k === k) ?? null;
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

/** Filtre de la liste des taches : texte cherche (numero) + groupe de statut. */
export function filtrerTaches(taches, texte, groupe) {
  const q = (texte ?? "").trim().toLowerCase();
  return taches.filter((t) => {
    if (q && !t.numero.toLowerCase().includes(q)) return false;
    if (groupe === "route") return t.statut === "pret" || t.statut === "parti";
    if (groupe === "incomplet") return t.statut === "incomplet";
    if (groupe === "recu") return t.statut === "recu";
    return true;
  });
}

/** Adresse de la page d'une tache (celle que porte le QR code). */
export const lienTache = (base, numero) => `${base}?t=${encodeURIComponent(numero)}`;
