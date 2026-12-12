// Suivi - la page : identification (prenom, + PIN si la base l'exige), page d'une tache (scan), liste de toutes les taches.
// Tout passe par les fonctions suivi_* de Supabase (voir supabase/suivi.sql), qui verifient le PIN.
import {
  ETAPES, etape, statut, etapeSuivante, numeroDepuisUrl, colisParDefaut, bornerColis, texteIncomplet,
  texteColis, dateCourte, secondesPourAnnuler, minSec, tailleReduite, filtrerTaches, cibleDepuisScan, affaireDepuisUrl,
  texteZones, basculerZone,
} from "./core.js?v=0.10.0";
import { lancerScan, arreterScan } from "./scan.js?v=0.10.0";

const SB = "https://dtxgvwaqjmmffiiohika.supabase.co";
const CLE_PUBLIQUE = "sb_publishable_yEWGxFFSLTE1lJRXnFUmpg_dMwa6LxW";
const K_PIN = "suivi-pin", K_PRENOM = "suivi-prenom";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const lire = (k) => { try { return localStorage.getItem(k) ?? ""; } catch (e) { return ""; } };
const ecrire = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* ignore */ } };

let pin = lire(K_PIN), prenom = lire(K_PRENOM);
let numero = numeroDepuisUrl(location.search);
// Chantier (Num_Affaire) : une tache = chantier + numero (un meme numero peut revenir sur un autre chantier)
let affaire = affaireDepuisUrl(location.search);
const adresse = (n, a) => `?${a ? `a=${encodeURIComponent(a)}&` : ""}t=${encodeURIComponent(n)}`;
let tache = null;          // tache affichee (page scan)
let etapeChoisie = null;   // etape dont le formulaire est ouvert
let photo = null;          // { data, vignette } de la photo jointe
let dernier = null;        // { id, cree, texte } du dernier passage enregistre (pour l'annuler)
let minuteur = null;
let taches = [], groupe = "tout", zoneFiltre = "";
let zonesDispo = [];       // zones de stockage proposees (liste de la base)
let zonesChoisies = [];    // zones touchees dans le formulaire

// ---------- Theme clair / sombre (reglage commun aux applis) ----------
const ICONES = {
  light: '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  dark: '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
};
function themeActuel() {
  const t = lire("outils-theme");
  if (t === "light" || t === "dark") return t;
  return matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
function appliquerTheme(k) {
  document.documentElement.dataset.theme = k;
  ecrire("outils-theme", k);
  const nom = k === "dark" ? "Thème sombre" : "Thème clair";
  $("themeBtn").innerHTML = ICONES[k]; $("themeBtn").title = nom; $("themeBtn").setAttribute("aria-label", `${nom} (cliquer pour changer)`);
}
$("themeBtn").addEventListener("click", () => appliquerTheme(themeActuel() === "dark" ? "light" : "dark"));
appliquerTheme(themeActuel());

let toastT;
function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2800); }

// ---------- Base de donnees ----------
class ErreurPin extends Error {}

/** Appelle une fonction suivi_* ; leve ErreurPin si le PIN n'est plus bon (il a change). */
async function rpc(nom, args) {
  let r;
  try {
    r = await fetch(`${SB}/rest/v1/rpc/${nom}`, {
      method: "POST",
      headers: { apikey: CLE_PUBLIQUE, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
  } catch (e) {
    throw new Error("Pas de réseau : réessaie dans un instant.");
  }
  if (!r.ok) throw new Error(`Le serveur ne répond pas correctement (${r.status}).`);
  const res = await r.json();
  if (res && res.ok === false) {
    if (/PIN incorrect|pas encore défini/.test(res.error ?? "")) throw new ErreurPin(res.error);
    throw new Error(res.error ?? "Erreur inconnue.");
  }
  return res;
}

/** Erreur pendant une action : PIN change -> retour a l'identification, sinon message. */
function gererErreur(e, cible) {
  if (e instanceof ErreurPin) {
    const avait = !!pin;
    ecrire(K_PIN, ""); pin = "";
    montrerIdent(avait ? "Le code PIN a changé : entre le nouveau." : "");
    return;
  }
  if (cible) cible.textContent = e.message; else toast(e.message);
}

// ---------- Vues ----------
function montrer(id) {
  for (const v of ["vueChargement", "vueIdent", "vueTache", "vueListe"]) $(v).classList.toggle("hidden", v !== id);
  const pb = $("personneBtn");
  pb.classList.toggle("hidden", !prenom || id === "vueIdent");
  pb.textContent = prenom;
  pb.setAttribute("aria-label", `${prenom} : changer de personne`);
  $("scanBtn").classList.toggle("hidden", !prenom || id === "vueIdent");
}

// ---------- Navigation dans l'appli (sans recharger la page) ----------
/** Ouvre une tache dans l'appli (apres un scan ou une saisie) ; le bouton Retour du telephone revient. */
function allerTache(n, a = "") {
  history.pushState(null, "", adresse(n, a));
  numero = n; affaire = a;
  remettreAZero();
  ouvrirTache();
}
/** Oublie l'etat de la tache precedente (formulaire ouvert, confirmation, minuteur). */
function remettreAZero() {
  etapeChoisie = null; dernier = null; tache = null;
  clearInterval(minuteur);
  $("formEtape").classList.add("hidden");
  $("confirme").classList.add("hidden");
  window.scrollTo(0, 0);
}
addEventListener("popstate", () => {
  numero = numeroDepuisUrl(location.search);
  affaire = affaireDepuisUrl(location.search);
  remettreAZero();
  document.title = "Suivi";
  demarrer();
});

// ---------- Lecteur de QR code ----------
const origineApp = location.origin + location.pathname;
function ouvrirScanner() {
  $("dScan").showModal();
  $("scanNum").value = ""; $("scanAff").value = "";
  lancerScan({
    interpreter: (texte) => cibleDepuisScan(texte, origineApp),
    surTache: (c) => { $("dScan").close(); allerTache(c.numero, c.affaire); },
    el: { video: $("scanVideo"), canvas: $("scanCanvas"), message: $("scanMsg"), secours: $("scanSecours") },
  });
}
$("scanBtn").addEventListener("click", ouvrirScanner);
$("scanGrand").addEventListener("click", ouvrirScanner);
$("scanFermer").addEventListener("click", () => $("dScan").close());
// Fermeture par n'importe quel moyen (bouton, touche Echap, retour) : la camera s'eteint
$("dScan").addEventListener("close", arreterScan);
$("scanSecours").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const v = $("scanNum").value.trim();
  if (!v) return;
  $("dScan").close();
  allerTache(v, $("scanAff").value.trim());
});

function demarrer() {
  // Le PIN n'est demande que si la base l'exige (reglage pin_requis) : sinon le prenom suffit
  if (!prenom) { montrerIdent(); return; }
  if (numero) ouvrirTache(); else ouvrirListe();
}

// ---------- Identification ----------
function montrerIdent(message = "") {
  montrer("vueIdent");
  $("pinErreur").textContent = message;
  if (message) { montrerFormPin(); return; }
  chargerPrenoms();
}
function montrerFormPin() {
  $("formPin").classList.remove("hidden");
  $("choixPrenom").classList.add("hidden");
  $("pin").value = "";
  setTimeout(() => $("pin").focus(), 50);
}

async function chargerPrenoms() {
  try {
    const res = await rpc("suivi_verifier", { p_pin: pin });
    personnesConnues = res.personnes;
    $("formPin").classList.add("hidden");
    $("choixPrenom").classList.remove("hidden");
    $("prenomErreur").textContent = "";
    $("prenomSaisi").value = "";
    $("dejaLbl").classList.toggle("hidden", !res.personnes.length);
    $("listePrenoms").innerHTML = res.personnes.map((p) => `<button type="button" data-p="${esc(p)}">${esc(p)}</button>`).join("");
  } catch (e) {
    // PIN demande par la base (et absent ou faux) : on affiche le champ du code
    if (e instanceof ErreurPin) { montrerFormPin(); if (pin) $("pinErreur").textContent = e.message; return; }
    montrerFormPin();
    $("pinErreur").textContent = e.message;
  }
}

$("formPin").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const v = $("pin").value.trim();
  if (!v) { $("pinErreur").textContent = "Entre le code PIN."; return; }
  $("pinOk").disabled = true;
  try {
    await rpc("suivi_verifier", { p_pin: v });
    pin = v; ecrire(K_PIN, v);
    $("pinErreur").textContent = "";
    await chargerPrenoms();
  } catch (e) {
    $("pinErreur").textContent = e.message;
  } finally {
    $("pinOk").disabled = false;
  }
});

let personnesConnues = [];
$("prenomSaisi").addEventListener("input", () => { $("prenomErreur").textContent = ""; });
/** Prenom tape a la main : majuscule au debut ; s'il est nouveau, il rejoint la liste. */
$("formPrenom").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  let v = $("prenomSaisi").value.trim().replace(/\s+/g, " ");
  if (!v) { $("prenomErreur").textContent = "Écris ton prénom."; return; }
  v = v.charAt(0).toLocaleUpperCase("fr-CH") + v.slice(1);
  const deja = personnesConnues.find((p) => p.toLocaleLowerCase("fr-CH") === v.toLocaleLowerCase("fr-CH"));
  $("prenomOk").disabled = true;
  try {
    if (!deja) await rpc("suivi_personne", { p_pin: pin, p_action: "ajouter", p_prenom: v });
    prenom = deja ?? v; ecrire(K_PRENOM, prenom);
    toast(`Bonjour ${prenom} !`);
    demarrer();
  } catch (e) {
    gererErreur(e, $("prenomErreur"));
  } finally {
    $("prenomOk").disabled = false;
  }
});

$("listePrenoms").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-p]");
  if (!b) return;
  prenom = b.dataset.p; ecrire(K_PRENOM, prenom);
  toast(`Bonjour ${prenom} !`);
  demarrer();
});

$("personneBtn").addEventListener("click", () => {
  prenom = ""; ecrire(K_PRENOM, "");
  montrerIdent();
});

// ---------- Page d'une tache ----------
async function ouvrirTache() {
  montrer("vueChargement");
  document.title = `${affaire ? `${affaire} · ` : ""}${numero} · Suivi`;
  $("tChantier").textContent = affaire ? `Chantier ${affaire} · Tâche` : "Tâche";
  $("tChantier").classList.toggle("fort", !!affaire);
  try {
    const res = await rpc("suivi_tache", { p_pin: pin, p_affaire: affaire, p_numero: numero });
    tache = res.tache;
    zonesDispo = res.zones_dispo ?? [];
    montrer("vueTache");
    afficherTache();
  } catch (e) {
    if (e instanceof ErreurPin) { gererErreur(e); return; }
    montrer("vueTache");
    $("tNumero").textContent = numero;
    $("tDernier").textContent = e.message;
  }
}

function afficherTache() {
  const st = statut(tache.statut);
  $("tNumero").textContent = tache.numero;
  const badge = $("tBadge");
  badge.textContent = st.nom; badge.className = `badge ${st.ton}`;
  const ev = tache.evenements[0];
  // Tache stockee : le bandeau de zone dit deja qui l'a posee et quand
  $("tDernier").textContent = tache.statut === "pret" ? "" : ev ? `${etape(ev.etape)?.nom ?? ""} · ${dateCourte(ev.cree)} · ${ev.prenom}` : "Pas encore de passage";
  const inc = texteIncomplet(tache);
  $("tIncomplet").textContent = inc;
  $("tIncomplet").classList.toggle("hidden", !inc);

  // Ou est la tache : visible tant qu'elle est stockee (pas encore partie)
  const stockee = tache.statut === "pret";
  $("tZone").classList.toggle("hidden", !stockee);
  if (stockee) {
    const pose = tache.evenements.find((x) => x.etape === "pret" || x.etape === "deplace");
    $("tZoneNom").textContent = texteZones(tache.zones) || "Zone non indiquée";
    $("tZoneQui").textContent = pose ? `${pose.etape === "deplace" ? "Déplacée" : "Posée"} ${dateCourte(pose.cree)} · ${pose.prenom}` : "";
    $("tZoneBouge").textContent = tache.zones?.length ? "Elle a bougé" : "Indiquer la zone";
  }

  // Progression + une seule action mise en avant (la suivante), les autres en liens discrets
  const suivante = etapeSuivante(tache.statut);
  const fait = (k) => tache.evenements.find((x) => x.etape === k);
  const manque = (k) => k === "recu" && fait(k) && tache.statut === "incomplet";
  $("progres").innerHTML = ETAPES.map((e) => `<li class="${manque(e.k) ? "manque" : fait(e.k) ? "fait" : e.k === suivante ? "suivant" : ""}">${esc(e.court)}</li>`).join("");
  const bouton = (e) => {
    const f = fait(e.k);
    const vierge = e.k === suivante && tache.statut === "nouveau";
    const cls = ["etape", e.k === suivante ? "suivante" : "", vierge ? "vierge" : "", f ? (manque(e.k) ? "manque" : "fait") : "", e.k === etapeChoisie ? "choisie" : ""].join(" ").trim();
    if (e.k === suivante) return `<button type="button" class="${cls}" data-k="${e.k}"><span>${esc(e.nom)}</span><small>${esc(e.aide)}</small></button>`;
    return `<button type="button" class="${cls}" data-k="${e.k}">${f ? `<span class="num">${manque(e.k) ? "!" : "✓"}</span>` : ""}${esc(e.court)}</button>`;
  };
  $("etapes").innerHTML = ETAPES.filter((e) => e.k === suivante).map(bouton).join("") + `<div class="autres">${ETAPES.filter((e) => e.k !== suivante).map(bouton).join("")}</div>`;
  $("vueTache").classList.toggle("saisie", etapeChoisie !== null);

  // Historique
  $("histoVide").classList.toggle("hidden", tache.evenements.length > 0);
  $("histoNb").textContent = tache.evenements.length ? `· ${tache.evenements.length} passage${tache.evenements.length > 1 ? "s" : ""}` : "";
  $("histo").innerHTML = tache.evenements.map((x) => {
    const meta = [dateCourte(x.cree), esc(x.prenom), texteColis(x.nb_colis)].filter(Boolean).join(" · ");
    const zone = texteZones(x.zones) ? `<span class="h-zone">${x.etape === "deplace" ? "→ " : "Zone : "}${esc(texteZones(x.zones))}</span>` : "";
    const img = x.a_photo && x.vignette
      ? `<button type="button" class="h-img" data-photo="${x.id}" aria-label="Voir la photo"><img src="${esc(x.vignette)}" alt=""></button>` : "";
    return `<li><span class="h-et">${esc(etape(x.etape)?.nom ?? x.etape)}</span>${img}<span class="h-meta">${meta}</span>${zone}${x.remarque ? `<span class="h-rem">${esc(x.remarque)}</span>` : ""}</li>`;
  }).join("");
}

$("etapes").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-k]");
  if (b) ouvrirFormulaire(b.dataset.k);
});

function ouvrirFormulaire(k) {
  etapeChoisie = k;
  const e = etape(k);
  $("feTitre").textContent = k === "deplace" ? "Où est-elle maintenant ?" : e.nom;
  $("feColisBloc").classList.toggle("hidden", !e.colis);
  // Zones : aucune pre-selectionnee, on touche celle ou on pose les colis
  zonesChoisies = [];
  $("feZonesBloc").classList.toggle("hidden", !e.zone);
  $("feZonesLbl").textContent = k === "deplace" ? "Nouvelle zone de stockage" : "Zone de stockage";
  afficherZonesForm();
  $("fePhotoBloc").classList.toggle("hidden", k === "deplace");
  $("feColisLbl").textContent = k === "recu" ? "Colis ou palettes arrivés" : "Nombre de colis ou palettes";
  $("feColis").value = colisParDefaut(k, tache) ?? "";
  $("feRemarque").value = "";
  $("feErreur").textContent = "";
  retirerPhoto();
  $("formEtape").classList.remove("hidden");
  afficherTache();
  $("formEtape").scrollIntoView({ behavior: "smooth", block: "start" });
}

function fermerFormulaire() {
  etapeChoisie = null;
  $("formEtape").classList.add("hidden");
  afficherTache();
}
$("feAnnuler").addEventListener("click", fermerFormulaire);

function afficherZonesForm() {
  $("feZones").innerHTML = zonesDispo.length
    ? zonesDispo.map((z) => `<button type="button" data-z="${esc(z)}" aria-pressed="${zonesChoisies.includes(z)}">${esc(z)}</button>`).join("")
    : '<p class="hint" style="margin:0">Aucune zone de stockage définie.</p>';
}
$("feZones").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-z]");
  if (!b) return;
  zonesChoisies = basculerZone(zonesChoisies, b.dataset.z);
  b.setAttribute("aria-pressed", String(zonesChoisies.includes(b.dataset.z)));
  $("feErreur").textContent = "";
});
$("tZoneBouge").addEventListener("click", () => ouvrirFormulaire(tache.zones?.length ? "deplace" : "pret"));
$("feMoins").addEventListener("click", () => { $("feColis").value = bornerColis(Number($("feColis").value || 0) - 1); });
$("fePlus").addEventListener("click", () => { $("feColis").value = bornerColis(Number($("feColis").value || 0) + 1); });

// Photo : reduite sur le telephone avant l'envoi (photo 1280 px + vignette 200 px)
async function reduire(fichier, max, qualite) {
  const url = URL.createObjectURL(fichier);
  try {
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error("Image illisible.")); i.src = url; });
    const { l, h } = tailleReduite(img.naturalWidth, img.naturalHeight, max);
    const c = document.createElement("canvas");
    c.width = l; c.height = h;
    c.getContext("2d").drawImage(img, 0, 0, l, h);
    return c.toDataURL("image/jpeg", qualite);
  } finally {
    URL.revokeObjectURL(url);
  }
}

$("fePhoto").addEventListener("change", async () => {
  const f = $("fePhoto").files?.[0];
  if (!f) return;
  $("feErreur").textContent = "";
  try {
    let data = await reduire(f, 1280, 0.72);
    if (data.length > 1400000) data = await reduire(f, 1024, 0.6);
    const vignette = await reduire(f, 200, 0.6);
    photo = { data, vignette };
    $("feApercuImg").src = vignette;
    $("feApercu").classList.remove("hidden");
    $("fePhotoBtn").classList.add("hidden");
  } catch (e) {
    $("feErreur").textContent = "Impossible de lire cette photo.";
  }
});
function retirerPhoto() {
  photo = null;
  $("fePhoto").value = "";
  $("feApercu").classList.add("hidden");
  $("feApercuImg").removeAttribute("src");
  $("fePhotoBtn").classList.remove("hidden");
}
$("fePhotoRetirer").addEventListener("click", retirerPhoto);

$("formEtape").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const e = etape(etapeChoisie);
  if (!e) return;
  const nb = e.colis ? bornerColis($("feColis").value) : null;
  if (e.zone && !zonesChoisies.length) { $("feErreur").textContent = "Touche la zone de stockage."; return; }
  $("feValider").disabled = true;
  $("feErreur").textContent = "";
  try {
    const res = await rpc("suivi_enregistrer", {
      p_pin: pin, p_affaire: affaire, p_numero: tache.numero, p_etape: e.k, p_prenom: prenom, p_nb: nb,
      p_remarque: $("feRemarque").value.trim() || null, p_photo: photo?.data ?? null, p_vignette: photo?.vignette ?? null,
      p_zones: e.zone ? zonesChoisies : null,
    });
    tache = res.tache;
    const ev0 = tache.evenements.find((x) => x.id === res.id);
    const zTxt = e.zone ? texteZones(zonesChoisies) : "";
    const detail = e.k === "deplace" ? `Déplacée en ${zTxt}` : zTxt ? `${e.nom} · ${zTxt}` : e.nom;
    dernier = { id: res.id, cree: ev0?.cree ?? new Date().toISOString(), etape: detail, colis: texteColis(nb) };
    etapeChoisie = null;
    $("formEtape").classList.add("hidden");
    afficherTache();
    montrerConfirmation();
  } catch (err) {
    if (/Prénom inconnu/.test(err.message)) { prenom = ""; ecrire(K_PRENOM, ""); montrerIdent(); toast(err.message); return; }
    gererErreur(err, $("feErreur"));
  } finally {
    $("feValider").disabled = false;
  }
});

// Confirmation + annulation possible pendant 5 minutes
function montrerConfirmation() {
  $("confirmeTitre").textContent = dernier.colis ? `Enregistré · ${dernier.colis}` : "Enregistré";
  $("confirmeDetail").textContent = dernier.etape;
  $("confirme").classList.remove("hidden");
  $("confirme").scrollIntoView({ behavior: "smooth", block: "center" });
  clearInterval(minuteur);
  const maj = () => {
    const s = secondesPourAnnuler(dernier.cree);
    if (s <= 0) { clearInterval(minuteur); $("annulerBtn").classList.add("hidden"); $("confirmeDelai").textContent = ""; return; }
    $("annulerBtn").classList.remove("hidden");
    $("confirmeDelai").textContent = `Annulable encore ${minSec(s)}`;
  };
  maj();
  minuteur = setInterval(maj, 1000);
}

$("annulerBtn").addEventListener("click", async () => {
  if (!dernier) return;
  $("annulerBtn").disabled = true;
  try {
    const res = await rpc("suivi_annuler", { p_pin: pin, p_id: dernier.id });
    tache = res.tache;
    dernier = null;
    clearInterval(minuteur);
    $("confirme").classList.add("hidden");
    afficherTache();
    toast("Passage annulé");
  } catch (e) {
    gererErreur(e);
  } finally {
    $("annulerBtn").disabled = false;
  }
});

// Photo en grand
$("histo").addEventListener("click", async (ev) => {
  const b = ev.target.closest("button[data-photo]");
  if (!b) return;
  $("dPhotoImg").removeAttribute("src");
  $("dPhotoEtat").textContent = "Chargement de la photo…";
  $("dPhoto").showModal();
  try {
    const res = await rpc("suivi_photo", { p_pin: pin, p_id: Number(b.dataset.photo) });
    $("dPhotoImg").src = res.data;
    $("dPhotoEtat").textContent = "";
  } catch (e) {
    $("dPhotoEtat").textContent = e.message;
  }
});
$("dPhotoFermer").addEventListener("click", () => $("dPhoto").close());
$("dPhoto").addEventListener("click", (ev) => { if (ev.target === $("dPhoto")) $("dPhoto").close(); });

// ---------- Toutes les taches ----------
async function ouvrirListe() {
  montrer("vueChargement");
  try {
    const [liste, verif] = await Promise.all([rpc("suivi_liste", { p_pin: pin }), rpc("suivi_verifier", { p_pin: pin })]);
    taches = liste.taches;
    afficherFiltreZones(liste.zones_dispo ?? []);
    montrer("vueListe");
    afficherListe();
    afficherPersonnes(verif.personnes);
  } catch (e) {
    if (e instanceof ErreurPin) { gererErreur(e); return; }
    montrer("vueListe");
    taches = [];
    afficherListe(e.message);
  }
}

function afficherListe(erreur = "") {
  const vis = filtrerTaches(taches, $("recherche").value, groupe, zoneFiltre);
  $("listeCompte").textContent = taches.length ? `${vis.length} / ${taches.length}` : "";
  $("lignesTaches").innerHTML = vis.map((t) => {
    const st = statut(t.statut);
    const colis = t.statut === "incomplet" || t.statut === "recu"
      ? `${t.nb_colis_recus ?? "?"}/${t.nb_colis_prevus ?? "?"} reçus` : texteColis(t.nb_colis_prevus);
    const qui = t.dernier_passage ? `${dateCourte(t.dernier_passage)} · ${esc(t.dernier_prenom)}` : "";
    const lien = adresse(t.numero, t.affaire);
    return `<tr data-lien="${esc(lien)}" class="${t.statut === "incomplet" ? "alerte-ligne" : ""}">
      <td><a href="${esc(lien)}">${esc(t.numero)}</a></td>
      <td class="c-chantier${t.affaire ? "" : " vide"}">${t.affaire ? esc(t.affaire) : '<span class="muted">—</span>'}</td>
      <td class="c-etat"><span class="badge ${st.ton}">${esc(st.nom)}</span></td>
      <td class="c-zone${t.statut === "pret" && t.zones?.length ? "" : " vide"}">${t.statut === "pret" ? esc(texteZones(t.zones) || "—") : '<span class="muted">—</span>'}</td>
      <td class="c-colis num">${esc(colis)}</td>
      <td class="c-qui qui">${qui}</td></tr>`;
  }).join("");
  $("tableTaches").classList.toggle("hidden", vis.length === 0);
  const vide = $("listeVide");
  vide.classList.toggle("hidden", vis.length > 0);
  vide.textContent = erreur || (taches.length ? "Aucune tâche ne correspond." : "Aucune tâche pour l'instant : elles apparaissent au premier scan d'un QR code.");
}

$("lignesTaches").addEventListener("click", (ev) => {
  if (ev.target.closest("a")) return;
  const tr = ev.target.closest("tr[data-lien]");
  if (tr) location.href = tr.dataset.lien;
});
$("recherche").addEventListener("input", () => afficherListe());
$("groupes").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-g]");
  if (!b) return;
  groupe = b.dataset.g;
  for (const x of $("groupes").querySelectorAll("button")) {
    x.classList.toggle("on", x === b);
    x.setAttribute("aria-checked", String(x === b));
  }
  afficherListe();
});
// Filtre par zone de stockage : « Toutes » + une case par zone
function afficherFiltreZones(liste) {
  if (zoneFiltre && !liste.includes(zoneFiltre)) zoneFiltre = "";
  $("filtreZonesBloc").classList.toggle("hidden", !liste.length);
  $("filtreZones").innerHTML = ["", ...liste].map((z) =>
    `<button type="button" data-zf="${esc(z)}" class="${z === zoneFiltre ? "on" : ""}" role="radio" aria-checked="${z === zoneFiltre}">${esc(z || "Toutes")}</button>`).join("");
}
$("filtreZones").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-zf]");
  if (!b) return;
  zoneFiltre = b.dataset.zf;
  for (const x of $("filtreZones").querySelectorAll("button")) {
    x.classList.toggle("on", x === b);
    x.setAttribute("aria-checked", String(x === b));
  }
  afficherListe();
});

$("formOuvrir").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const v = $("ouvrirNum").value.trim();
  if (v) allerTache(v, $("ouvrirAff").value.trim());
});

function afficherPersonnes(liste) {
  $("personnesCompte").textContent = `(${liste.length})`;
  $("chipsPersonnes").innerHTML = liste.map((p) => `<li>${esc(p)}<button type="button" data-retirer="${esc(p)}" aria-label="Retirer ${esc(p)}">×</button></li>`).join("");
}
$("chipsPersonnes").addEventListener("click", async (ev) => {
  const b = ev.target.closest("button[data-retirer]");
  if (!b) return;
  try {
    const res = await rpc("suivi_personne", { p_pin: pin, p_action: "retirer", p_prenom: b.dataset.retirer });
    afficherPersonnes(res.personnes);
    toast(`${b.dataset.retirer} retiré de la liste`);
  } catch (e) { gererErreur(e, $("personneErreur")); }
});
$("formPersonne").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const v = $("nouveauPrenom").value.trim();
  if (!v) return;
  $("personneErreur").textContent = "";
  try {
    const res = await rpc("suivi_personne", { p_pin: pin, p_action: "ajouter", p_prenom: v });
    afficherPersonnes(res.personnes);
    $("nouveauPrenom").value = "";
    toast(`${v} ajouté`);
  } catch (e) { gererErreur(e, $("personneErreur")); }
});

demarrer();
