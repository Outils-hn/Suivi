// Check-up automatique de Suivi dans un vrai navigateur (donnees du navigateur vierges).
// La base Supabase est simulee ici (memes regles que supabase/suivi.sql).
// Resultat : checkup.txt (OK / ECHEC) + captures d'ecran.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { VERSION } from "../js/core.js";

const BASE = process.env.APP_URL ?? "http://127.0.0.1:8090/";
const OUT = process.argv[2] ?? "captures";
mkdirSync(OUT, { recursive: true });
const lignes = [];
const verif = (nom, ok, detail = "") => lignes.push(`${ok ? "OK    " : "ECHEC "} ${nom}${detail ? ` (${detail})` : ""}`);
const step = async (nom, fn) => { try { await fn(); } catch (e) { verif(nom, false, e.message.split("\n")[0].slice(0, 180)); } };
let AxeBuilder = null;
try { AxeBuilder = (await import("@axe-core/playwright")).default; } catch (e) { /* pas installe en local */ }

// ---------- Fausse base (memes regles que le script SQL) ----------
const db = { pinRequis: false, pin: "482913", personnes: ["Hugo", "Marco"], zones: ["Pyramide", "Quai A", "Quai B"], taches: new Map(), evts: [], photos: new Map(), id: 0 };
const PRETS = ["pret", "deplace", "parti", "recu"];
function recalculer(t) {
  const ev = db.evts.filter((e) => e.tache === t.cle).sort((a, b) => b.id - a.id);
  const der = ev.find((e) => e.etape !== "deplace")?.etape, prevus = ev.find((e) => e.etape === "pret")?.nb_colis ?? null, recus = ev.find((e) => e.etape === "recu")?.nb_colis ?? null;
  t.statut = !der ? "nouveau" : der === "pret" ? "pret" : der === "parti" ? "parti" : recus != null && prevus != null && recus < prevus ? "incomplet" : "recu";
  t.nb_colis_prevus = prevus; t.nb_colis_recus = der === "recu" ? recus : null; t.maj = new Date().toISOString();
  t.zones = t.statut === "pret" ? (ev.find((e) => e.etape === "pret" || e.etape === "deplace")?.zones ?? null) : null;
}
const cle = (a) => `${(a.p_affaire ?? "").trim()}|${a.p_numero.trim()}`;
const tacheJson = ({ cle: k, ...t }) => ({ ...t, evenements: db.evts.filter((e) => e.tache === k).sort((a, b) => b.id - a.id).map(({ tache, ...e }) => e) });
const actifs = () => [...db.personnes].sort();
function repondre(nom, a) {
  if (db.pinRequis && a.p_pin !== db.pin) return { ok: false, error: "Code PIN incorrect." };
  switch (nom) {
    case "suivi_verifier": return { ok: true, pin_requis: db.pinRequis, personnes: actifs() };
    case "suivi_tache": { const t = db.taches.get(cle(a)); return { ok: true, zones_dispo: db.zones, tache: t ? tacheJson(t) : { numero: a.p_numero.trim(), affaire: (a.p_affaire ?? "").trim(), statut: "nouveau", evenements: [] } }; }
    case "suivi_enregistrer": {
      if (!PRETS.includes(a.p_etape)) return { ok: false, error: "Étape inconnue." };
      if (!db.personnes.includes(a.p_prenom)) return { ok: false, error: "Prénom inconnu : choisis-le à nouveau." };
      const zones = [...new Set((a.p_zones ?? []).filter((z) => z.trim()))].sort();
      if (["pret", "deplace"].includes(a.p_etape)) {
        if (!zones.length) return { ok: false, error: "Choisis la zone de stockage." };
        if (zones.some((z) => !db.zones.includes(z))) return { ok: false, error: "Zone de stockage inconnue : recharge la page." };
      }
      if (a.p_etape === "deplace" && db.taches.get(cle(a))?.statut !== "pret") return { ok: false, error: "Seule une tâche stockée (pas encore partie) peut changer de zone." };
      if (!["parti", "deplace"].includes(a.p_etape) && (a.p_nb == null || a.p_nb < 0 || a.p_nb > 999)) return { ok: false, error: "Nombre de colis invalide." };
      if (a.p_photo && !a.p_photo.startsWith("data:image/jpeg;base64,")) return { ok: false, error: "Photo refusée (trop lourde ou format inconnu)." };
      const num = cle(a);
      if (!db.taches.has(num)) db.taches.set(num, { cle: num, numero: a.p_numero.trim(), affaire: (a.p_affaire ?? "").trim(), statut: "nouveau", nb_colis_prevus: null, nb_colis_recus: null, maj: null });
      const id = ++db.id;
      db.evts.push({ id, tache: num, etape: a.p_etape, prenom: a.p_prenom, nb_colis: ["parti", "deplace"].includes(a.p_etape) ? null : a.p_nb, zones: ["pret", "deplace"].includes(a.p_etape) ? zones : null, remarque: a.p_remarque, a_photo: !!a.p_photo, vignette: a.p_photo ? a.p_vignette : null, cree: new Date().toISOString() });
      if (a.p_photo) db.photos.set(id, a.p_photo);
      const t = db.taches.get(num); recalculer(t);
      return { ok: true, id, tache: tacheJson(t) };
    }
    case "suivi_annuler": {
      const i = db.evts.findIndex((e) => e.id === a.p_id);
      if (i < 0) return { ok: false, error: "Trop tard : on ne peut annuler que dans les 5 minutes." };
      const t = db.taches.get(db.evts[i].tache); db.evts.splice(i, 1); recalculer(t);
      return { ok: true, tache: tacheJson(t) };
    }
    case "suivi_photo": return db.photos.has(a.p_id) ? { ok: true, data: db.photos.get(a.p_id) } : { ok: false, error: "Photo introuvable." };
    case "suivi_liste": return { ok: true, zones_dispo: db.zones, taches: [...db.taches.values()].sort((x, y) => (y.maj ?? "").localeCompare(x.maj ?? "")).map((t) => {
      const d = db.evts.filter((e) => e.tache === t.cle).sort((x, y) => y.id - x.id)[0];
      const { cle: _k, ...u } = t;
      return { ...u, derniere_etape: d?.etape ?? null, dernier_prenom: d?.prenom ?? null, dernier_passage: d?.cree ?? null };
    }) };
    case "suivi_personne": {
      const p = a.p_prenom.trim();
      if (a.p_action === "ajouter" && !db.personnes.includes(p)) db.personnes.push(p);
      if (a.p_action === "retirer") db.personnes = db.personnes.filter((x) => x !== p);
      return { ok: true, personnes: actifs() };
    }
  }
  return { ok: false, error: "Fonction inconnue" };
}
const appels = [];
async function brancherBase(c) {
  await c.route("https://dtxgvwaqjmmffiiohika.supabase.co/**", async (route) => {
    const req = route.request();
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const nom = req.url().split("/rpc/")[1];
    appels.push({ nom, auth: req.headers().authorization ?? null });
    return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(repondre(nom, JSON.parse(req.postData() ?? "{}"))) });
  });
}

const browser = await chromium.launch();
// Fausse camera : un canvas qui filme une image de QR code (changeable avec window.__qr), ou un refus.
// Le lecteur du telephone est retire pour tester jsQR, celui qu'utilisent les iPhone.
function fausseCamera(d) {
  try { delete window.BarcodeDetector; } catch (e) { /* absent */ }
  navigator.mediaDevices.getUserMedia = async () => {
    if (d.refus) throw new DOMException("Permission refusee", "NotAllowedError");
    // Par defaut une image Full HD avec un petit QR (vu de loin) : verifie la lecture du centre en pleine definition
    const L = d.l || 1920, H = d.h || 1080, T = d.taille || 190;
    const cv = document.createElement("canvas"); cv.width = L; cv.height = H;
    const ctx = cv.getContext("2d"); const img = new Image(); img.src = d.src;
    window.__qr = (s) => { img.src = s; };
    const dessiner = () => { ctx.filter = "none"; ctx.fillStyle = "#d9d6cf"; ctx.fillRect(0, 0, L, H); ctx.filter = d.flou ? `blur(${d.flou}px)` : "none"; if (img.complete && img.naturalWidth) ctx.drawImage(img, (L - T) / 2, (H - T) / 2, T, T); requestAnimationFrame(dessiner); };
    dessiner();
    window.__flux = cv.captureStream(15);
    return window.__flux;
  };
}
const imageQR = (f) => `data:image/png;base64,${readFileSync(new URL(f, import.meta.url)).toString("base64")}`;

async function ouvrir(chemin = "", { largeur = 1280, hauteur = 860, sombre = false, etat = null, camera = null } = {}) {
  const c = await browser.newContext({ viewport: { width: largeur, height: hauteur }, hasTouch: largeur < 700, ...(etat ? { storageState: etat } : {}) });
  await c.addInitScript((d) => { if (d) localStorage.setItem("outils-theme", "dark"); }, sombre);
  if (camera) await c.addInitScript(fausseCamera, camera);
  await brancherBase(c);
  const page = await c.newPage();
  page.on("pageerror", (e) => verif("Aucune erreur JavaScript", false, e.message.slice(0, 150)));
  await page.goto(BASE + chemin, { waitUntil: "load" });
  await page.waitForTimeout(250);
  return { c, page };
}
const txt = (page, sel) => page.locator(sel).innerText().then((t) => t.replace(/\s+/g, " ").trim());
const visible = (page, sel) => page.locator(sel).isVisible();
const pasDebordement = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
async function a11y(page, nom) {
  if (!AxeBuilder) return;
  const r = await new AxeBuilder({ page }).analyze();
  const graves = r.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
  verif(`Accessibilite ${nom}`, graves.length === 0, graves.map((v) => `${v.id}: ${v.nodes[0]?.target}`).join(" ; ").slice(0, 160));
}

let etatConnecte = null;

await step("Premier scan sur telephone : prenom seul (pas de PIN)", async () => {
  // Prenom tape a la main : nouveau prenom ajoute a la liste
  const n = await ouvrir("?t=T1234", { largeur: 390, hauteur: 844 });
  await n.page.locator("#choixPrenom:not(.hidden)").waitFor();
  verif("Pas de champ PIN", !(await visible(n.page, "#formPin")));
  await n.page.click("#prenomOk");
  verif("Prenom vide refuse", (await txt(n.page, "#prenomErreur")).includes("prénom"));
  await n.page.fill("#prenomSaisi", "  luca ");
  await n.page.screenshot({ path: `${OUT}/01-prenom-saisi-telephone.png` });
  await n.page.click("#prenomOk");
  await n.page.locator("#vueTache:not(.hidden)").waitFor();
  verif("Prenom tape : majuscule et ajout a la liste", db.personnes.includes("Luca") && (await n.page.evaluate(() => localStorage.getItem("suivi-prenom"))) === "Luca");
  await n.page.click("#personneBtn");
  await n.page.locator("#choixPrenom:not(.hidden)").waitFor();
  await n.page.fill("#prenomSaisi", "hugo"); await n.page.click("#prenomOk");
  await n.page.locator("#vueTache:not(.hidden)").waitFor();
  verif("Prenom deja connu reconnu (pas de doublon)", db.personnes.filter((p) => p.toLowerCase() === "hugo").length === 1 && (await n.page.evaluate(() => localStorage.getItem("suivi-prenom"))) === "Hugo");
  await n.c.close();
  db.personnes = db.personnes.filter((p) => p !== "Luca");

  const { c, page } = await ouvrir("?t=T1234", { largeur: 390, hauteur: 844 });
  verif("Titre Suivi", (await page.title()).includes("Suivi"));
  verif("Identification affichee sans compte", await visible(page, "#vueIdent"));
  verif("Pas de garde de compte (garde.js absent)", !(await page.content()).includes("garde.js"));
  await page.locator("#listePrenoms button").first().waitFor();
  verif("Raccourcis des prenoms connus", (await page.locator("#listePrenoms button").count()) === 2);
  await page.screenshot({ path: `${OUT}/02-prenom-telephone.png` });
  await page.click('#listePrenoms button[data-p="Hugo"]');
  await page.locator("#vueTache:not(.hidden)").waitFor();
  verif("Numero de tache en grand", (await txt(page, "#tNumero")) === "T1234" && (await page.locator("#tNumero").evaluate((n) => parseFloat(getComputedStyle(n).fontSize))) >= 30);
  verif("Statut Jamais scannee", (await txt(page, "#tBadge")) === "Jamais scannée");
  verif("3 etapes", (await page.locator("#etapes .etape").count()) === 3);
  verif("Premiere etape mise en avant", await page.locator('#etapes .etape[data-k="pret"]').evaluate((b) => b.classList.contains("suivante")));
  verif("Tache vierge : etape 1 en contour (pas de bleu plein)", await page.locator('#etapes .etape[data-k="pret"]').evaluate((b) => b.classList.contains("vierge") && getComputedStyle(b).backgroundColor !== getComputedStyle(document.documentElement).getPropertyValue("--accent")));
  verif("Progression : 3 segments", (await page.locator("#progres li").count()) === 3);
  verif("Prenom dans le bandeau", (await txt(page, "#personneBtn")) === "Hugo");
  const h = await page.locator('#etapes .etape.suivante').boundingBox();
  verif("Bouton principal en bas, assez grand", h.height >= 52 && h.y + h.height > 700, `${Math.round(h.height)} px`);
  verif("Pas de debordement sur telephone (scan)", await pasDebordement(page));
  verif("Rendu appli : pas d'effet elastique", await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY === "none"));
  verif("Rendu appli : page de tache sans defilement", await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1),
    await page.evaluate(() => `${document.documentElement.scrollHeight} > ${window.innerHeight}`));
  const man = await page.evaluate(() => fetch("manifest.webmanifest").then((r) => r.json()));
  verif("Manifeste : plein ecran, portrait, portee", man.display === "standalone" && man.orientation === "portrait" && man.scope === "./");
  await page.screenshot({ path: `${OUT}/03-tache-vierge-telephone.png`, fullPage: true });
  await a11y(page, "page tache");
  etatConnecte = await c.storageState();
  await c.close();
});

await step("Etape 1 : pret a la logistique avec 3 colis et photo, puis annulation", async () => {
  const { c, page } = await ouvrir("?t=T1234", { largeur: 390, hauteur: 844, etat: etatConnecte });
  verif("Prenom et PIN retenus (pas de nouvelle identification)", await visible(page, "#vueTache"));
  await page.click('#etapes .etape[data-k="pret"]');
  verif("Formulaire ouvert", await visible(page, "#formEtape"));
  verif("Colis par defaut : 1", (await page.inputValue("#feColis")) === "1");
  await page.click("#fePlus"); await page.click("#fePlus");
  verif("Bouton + : 3 colis", (await page.inputValue("#feColis")) === "3");
  await page.setInputFiles("#fePhoto", { name: "photo.jpg", mimeType: "image/jpeg", buffer: readFileSync(new URL("./photo-test.jpg", import.meta.url)) });
  await page.locator("#feApercu:not(.hidden)").waitFor({ timeout: 4000 });
  verif("Apercu de la photo", await visible(page, "#feApercuImg"));
  await page.fill("#feRemarque", "palette 2 bâchée");
  verif("Zones de stockage proposees (3 gros boutons)", (await page.locator("#feZones button").count()) === 3);
  await page.click("#feValider");
  verif("Zone obligatoire", (await txt(page, "#feErreur")).includes("zone de stockage"));
  await page.click('#feZones button[data-z="Quai A"]');
  verif("Zone touchee = selectionnee", (await page.getAttribute('#feZones button[data-z="Quai A"]', "aria-pressed")) === "true");
  await page.screenshot({ path: `${OUT}/04-formulaire-pret-telephone.png`, fullPage: true });
  await page.click("#feValider");
  await page.locator("#confirme:not(.hidden)").waitFor();
  verif("Confirmation affichee", (await txt(page, "#confirme")).includes("Enregistré · 3 colis") && (await txt(page, "#confirmeDetail")) === "Colisé · stocké · Quai A");
  verif("Bandeau « Stockée : Quai A »", await visible(page, "#tZone") && (await txt(page, "#tZoneNom")) === "Quai A" && (await txt(page, "#tZoneQui")).includes("Hugo"));
  verif("Bouton Annuler avec compte a rebours", (await txt(page, "#annulerBtn")) === "Annuler" && /Annulable encore (4:5\d|5:00)/.test(await txt(page, "#confirmeDelai")), await txt(page, "#confirmeDelai"));
  verif("Statut Stockee", (await txt(page, "#tBadge")) === "Stockée");
  verif("Etape suivante : Parti", await page.locator('#etapes .etape[data-k="parti"]').evaluate((b) => b.classList.contains("suivante")));
  verif("Historique replie par defaut", !(await visible(page, "#histo")));
  await page.click("#histoBloc summary");
  verif("Historique : 1 passage avec vignette et remarque", (await page.locator("#histo li").count()) === 1 && (await page.locator("#histo .h-img img").count()) === 1 && (await txt(page, "#histo")).includes("palette 2 bâchée"));
  const env = db.photos.get(db.id) ?? "";
  verif("Photo reduite avant l'envoi", env.startsWith("data:image/jpeg;base64,") && env.length < 1500000, `${Math.round(env.length / 1024)} ko`);
  await page.screenshot({ path: `${OUT}/05-confirmation-telephone.png`, fullPage: true });
  await page.click("#histo .h-img");
  await page.waitForFunction(() => document.getElementById("dPhotoImg").getAttribute("src")?.startsWith("data:image/jpeg"));
  verif("Photo en grand", true);
  await page.screenshot({ path: `${OUT}/06-photo-grand-telephone.png` });
  await page.click("#dPhotoFermer");
  // La tache change de zone (« Elle a bougé ») : pas de colis ni de photo a refaire, etat inchange
  const idPret = db.id;
  await page.click("#tZoneBouge");
  verif("Elle a bouge : seulement la zone", await visible(page, "#feZonesBloc") && !(await visible(page, "#feColisBloc")) && !(await visible(page, "#fePhotoBloc")));
  await page.click('#feZones button[data-z="Pyramide"]'); await page.click("#feValider");
  await page.waitForFunction(() => document.getElementById("tZoneNom").textContent === "Pyramide");
  verif("Deplacement : nouvelle zone, toujours Stockee", (await txt(page, "#tBadge")) === "Stockée" && (await txt(page, "#confirmeDetail")) === "Déplacée en Pyramide");
  verif("Historique : deplacement visible", (await txt(page, "#histo")).includes("→ Pyramide") && (await page.locator("#histo li").count()) === 2);
  await page.screenshot({ path: `${OUT}/05b-deplacement-telephone.png`, fullPage: true });
  await page.click("#annulerBtn");
  await page.waitForFunction(() => document.getElementById("tZoneNom").textContent === "Quai A");
  verif("Annuler le deplacement : retour en Quai A", true);
  // Puis on annule aussi le passage « Colisé » (encore dans les 5 minutes) pour repartir d'une tache vierge
  repondre("suivi_annuler", { p_pin: db.pin, p_id: idPret });
  await page.reload(); await page.locator("#vueTache:not(.hidden)").waitFor();
  await page.waitForFunction(() => document.getElementById("tBadge").textContent === "Jamais scannée");
  verif("Annulation : historique vide", (await page.locator("#histo li").count()) === 0);
  verif("Annulation : retour a Jamais scannee", (await txt(page, "#tBadge")) === "Jamais scannée");
  verif("Aucune cle envoyee comme jeton (Authorization)", appels.every((a) => a.auth === null));
  await c.close();
});

await step("Parcours complet : 3 prets, parti, 2 recus = incomplet", async () => {
  const { c, page } = await ouvrir("?t=T1234", { largeur: 390, hauteur: 844, etat: etatConnecte });
  await page.click('#etapes .etape[data-k="pret"]');
  await page.fill("#feColis", "3"); await page.click('#feZones button[data-z="Quai B"]'); await page.click("#feValider");
  await page.locator("#confirme:not(.hidden)").waitFor();
  await page.click('#etapes .etape[data-k="parti"]');
  verif("Pas de zone a choisir au depart", !(await visible(page, "#feZonesBloc")));
  verif("Pas de nombre de colis au depart", !(await visible(page, "#feColisBloc")));
  await page.click("#feValider");
  await page.waitForFunction(() => document.getElementById("tBadge").textContent === "En route");
  verif("Partie : plus de zone affichee", !(await visible(page, "#tZone")));
  await page.click('#etapes .etape[data-k="recu"]');
  verif("Recu : pre-rempli avec le nombre prevu", (await page.inputValue("#feColis")) === "3");
  await page.click("#feMoins"); await page.click("#feValider");
  await page.waitForFunction(() => document.getElementById("tBadge").textContent === "Incomplet");
  verif("Bandeau rouge incomplet", (await txt(page, "#tIncomplet")) === "Incomplet : 2/3 colis reçus");
  verif("Etapes faites cochees, reception en rouge", (await page.locator("#etapes .etape.fait").count()) === 2 && (await page.locator('#etapes .etape.manque[data-k="recu"]').count()) === 1);
  verif("Historique : 3 passages", (await page.locator("#histo li").count()) === 3);
  verif("Pas de debordement (tache complete)", await pasDebordement(page));
  await page.screenshot({ path: `${OUT}/07-incomplet-telephone.png`, fullPage: true });
  await c.close();
  // Une deuxieme tache, recue au complet
  for (const [et, nb] of [["pret", 2], ["parti", null], ["recu", 2]]) repondre("suivi_enregistrer", { p_pin: db.pin, p_numero: "T1250", p_etape: et, p_prenom: "Marco", p_nb: nb, p_zones: ["Quai A"] });
  repondre("suivi_enregistrer", { p_pin: db.pin, p_numero: "T1301", p_etape: "pret", p_prenom: "Marco", p_nb: 5, p_zones: ["Quai B"] });
  // Meme numero de tache sur deux chantiers : deux taches distinctes
  repondre("suivi_enregistrer", { p_pin: db.pin, p_affaire: "4521", p_numero: "T12", p_etape: "pret", p_prenom: "Marco", p_nb: 3, p_zones: ["Pyramide"] });
  repondre("suivi_enregistrer", { p_pin: db.pin, p_affaire: "3990", p_numero: "T12", p_etape: "pret", p_prenom: "Hugo", p_nb: 7, p_zones: ["Quai B", "Pyramide"] });
});

await step("Chantier + tache dans le QR", async () => {
  const { c, page } = await ouvrir("?a=4521&t=T12", { largeur: 390, hauteur: 844, etat: etatConnecte });
  await page.locator("#vueTache:not(.hidden)").waitFor();
  await page.waitForFunction(() => document.getElementById("tNumero").textContent === "T12");
  verif("Chantier affiche au-dessus de la tache", (await txt(page, "#tChantier")) === "Chantier 4521 · Tâche");
  verif("Bonne tache du chantier 4521 (3 colis)", (await txt(page, "#tZoneQui")).includes("Marco") && (await page.title()).startsWith("4521 · T12"));
  await page.screenshot({ path: `${OUT}/15-chantier-tache.png` });
  await page.goto(BASE + "?a=3990&t=T12"); await page.waitForFunction(() => document.getElementById("tNumero").textContent === "T12");
  await page.waitForTimeout(200);
  verif("Meme numero, autre chantier : autre tache", (await txt(page, "#tZoneQui")).includes("Hugo") && (await txt(page, "#tZoneNom")) === "Pyramide + Quai B" && (await txt(page, "#tChantier")).includes("3990"));
  await page.goto(BASE + "?t=T1301"); await page.waitForFunction(() => document.getElementById("tNumero").textContent === "T1301");
  verif("Ancien QR sans chantier : toujours ouvert", (await txt(page, "#tChantier")) === "Tâche");
  await c.close();
});

await step("Toutes les taches (ordinateur)", async () => {
  const { c, page } = await ouvrir("", { etat: etatConnecte });
  await page.locator("#vueListe:not(.hidden)").waitFor();
  verif("5 taches listees (meme numero sur 2 chantiers = 2 taches)", (await page.locator("#lignesTaches tr").count()) === 5);
  verif("Tache incomplete signalee", (await page.locator("#lignesTaches tr.alerte-ligne").count()) === 1);
  verif("Colis recus / prevus", (await txt(page, "#lignesTaches")).includes("2/3 reçus"));
  await page.screenshot({ path: `${OUT}/08-liste-ordinateur.png`, fullPage: true });
  await page.click('#groupes button[data-g="incomplet"]');
  verif("Filtre Incompletes", (await page.locator("#lignesTaches tr").count()) === 1);
  await page.click('#groupes button[data-g="route"]');
  verif("Filtre En cours", (await page.locator("#lignesTaches tr").count()) === 3);
  await page.click('#groupes button[data-g="tout"]');
  await page.fill("#recherche", "125");
  verif("Recherche par numero", (await page.locator("#lignesTaches tr").count()) === 1);
  await page.fill("#recherche", "4521");
  verif("Recherche par chantier", (await page.locator("#lignesTaches tr").count()) === 1);
  await page.fill("#recherche", "zzz");
  verif("Message si aucune tache", await visible(page, "#listeVide"));
  await page.fill("#recherche", "");
  verif("Filtre par zone propose (Toutes + 3 zones)", (await page.locator("#filtreZones button").count()) === 4);
  await page.click('#filtreZones button[data-zf="Quai B"]');
  verif("Filtre Quai B : les 2 taches stockees la", (await page.locator("#lignesTaches tr").count()) === 2 && (await txt(page, "#lignesTaches")).includes("Quai B"));
  await page.click('#filtreZones button[data-zf="Pyramide"]');
  verif("Filtre Pyramide : 2 taches (dont une sur 2 zones)", (await page.locator("#lignesTaches tr").count()) === 2 && (await txt(page, "#lignesTaches")).includes("Pyramide + Quai B"));
  await page.screenshot({ path: `${OUT}/08b-liste-filtre-zone.png`, fullPage: true });
  await page.click('#filtreZones button[data-zf=""]');
  await page.click("#personnes summary");
  await page.fill("#nouveauPrenom", "Paul"); await page.click('#formPersonne button[type="submit"]');
  await page.waitForFunction(() => document.getElementById("chipsPersonnes").textContent.includes("Paul"));
  verif("Ajout d'un prenom", db.personnes.includes("Paul"));
  await page.click('#chipsPersonnes button[data-retirer="Paul"]');
  await page.waitForFunction(() => !document.getElementById("chipsPersonnes").textContent.includes("Paul"));
  verif("Retrait d'un prenom", !db.personnes.includes("Paul"));
  verif("Pied de page avec version", (await txt(page, "footer")) === `Suivi v${VERSION} · Conçu par Hugo N. · 2026`);
  await a11y(page, "liste");
  await page.fill("#ouvrirNum", "T 25/118"); await page.click('#formOuvrir button[type="submit"]');
  await page.locator("#vueTache:not(.hidden)").waitFor();
  verif("Ouvrir une tache a la main (espace et barre oblique)", (await txt(page, "#tNumero")) === "T 25/118");
  await c.close();
});

await step("Toutes les taches sur telephone et en sombre", async () => {
  const { c, page } = await ouvrir("", { largeur: 390, hauteur: 844, sombre: true, etat: etatConnecte });
  await page.locator("#vueListe:not(.hidden)").waitFor();
  verif("Pas de debordement (liste telephone)", await pasDebordement(page));
  await page.screenshot({ path: `${OUT}/09-liste-telephone-sombre.png`, fullPage: true });
  await page.goto(BASE + "?t=T1234"); await page.locator("#vueTache:not(.hidden)").waitFor();
  await page.screenshot({ path: `${OUT}/10-tache-telephone-sombre.png`, fullPage: true });
  await a11y(page, "tache sombre");
  await c.close();
});

await step("Scanner integre : QR etranger refuse, puis bonne tache ouverte dans l'appli", async () => {
  const { c, page } = await ouvrir("", { largeur: 390, hauteur: 844, etat: etatConnecte, camera: { src: imageQR("./qr-etranger.png") } });
  await page.locator("#vueListe:not(.hidden)").waitFor();
  verif("Gros bouton Scanner sur telephone", await visible(page, "#scanGrand"));
  verif("Icone Scanner dans le bandeau", await visible(page, "#scanBtn"));
  await page.click("#scanGrand");
  verif("Aide « recule un peu » sous le cadre", await visible(page, ".scan-aide"));
  await page.waitForFunction(() => document.getElementById("scanMsg").textContent.includes("pas une feuille"), null, { timeout: 8000 });
  verif("QR etranger refuse", await page.locator("#dScan").evaluate((d) => d.open));
  await page.screenshot({ path: `${OUT}/11-scan-qr-etranger.png` });
  await page.evaluate((s) => window.__qr(s), imageQR("./qr-tache.png"));
  await page.locator("#vueTache:not(.hidden)").waitFor({ timeout: 8000 });
  await page.waitForFunction(() => document.getElementById("tNumero").textContent === "T5678");
  verif("Bon QR : tache ouverte dans l'appli", (await txt(page, "#tNumero")) === "T5678" && page.url().includes("?t=T5678"));
  verif("Fenetre de scan fermee", !(await page.locator("#dScan").evaluate((d) => d.open)));
  verif("Camera coupee apres le scan", await page.evaluate(() => window.__flux.getTracks().every((t) => t.readyState === "ended")));
  await page.screenshot({ path: `${OUT}/12-scan-tache-ouverte.png` });
  await page.goBack();
  await page.locator("#vueListe:not(.hidden)").waitFor();
  verif("Bouton Retour du telephone : retour a la liste", true);
  await c.close();
});

await step("Scanner integre : QR dense (chantier + tache), petit et un peu flou (comme une photo d'ecran)", async () => {
  const { c, page } = await ouvrir("", { largeur: 390, hauteur: 844, etat: etatConnecte, camera: { src: imageQR("./qr-chantier.png"), taille: 230, flou: 1.6 } });
  await page.locator("#vueListe:not(.hidden)").waitFor();
  await page.click("#scanGrand");
  let lu = true;
  try { await page.waitForFunction(() => document.getElementById("tNumero").textContent === "T12", null, { timeout: 12000 }); } catch (e) { lu = false; }
  verif("QR dense et flou lu", lu && (await txt(page, "#tChantier")).includes("4521"));
  await c.close();
});

await step("Scanner integre : camera refusee, saisie a la main", async () => {
  const { c, page } = await ouvrir("?t=T1234", { largeur: 390, hauteur: 844, etat: etatConnecte, camera: { refus: true } });
  await page.locator("#vueTache:not(.hidden)").waitFor();
  await page.click("#scanBtn");
  await page.waitForFunction(() => document.getElementById("scanMsg").textContent.includes("refusé"));
  verif("Message camera refusee + saisie de secours", await visible(page, "#scanSecours"));
  await page.screenshot({ path: `${OUT}/13-scan-camera-refusee.png` });
  await a11y(page, "fenetre de scan");
  await page.fill("#scanNum", "T42"); await page.click('#scanSecours button[type="submit"]');
  await page.waitForFunction(() => document.getElementById("tNumero").textContent === "T42");
  verif("Saisie de secours : tache ouverte", !(await page.locator("#dScan").evaluate((d) => d.open)));
  await c.close();
  const o = await ouvrir("", { etat: etatConnecte });
  await o.page.locator("#vueListe:not(.hidden)").waitFor();
  verif("Pas de gros bouton Scanner sur ordinateur", !(await visible(o.page, "#scanGrand")));
  await o.c.close();
});

await step("PIN remis par la base : le code est demande", async () => {
  db.pinRequis = true; db.pin = "999999";
  const { c, page } = await ouvrir("?t=T1234", { largeur: 390, hauteur: 844, etat: etatConnecte });
  await page.locator("#formPin:not(.hidden)").waitFor();
  verif("Champ PIN affiche quand la base l'exige", await visible(page, "#pin"));
  await page.screenshot({ path: `${OUT}/14-pin-remis.png` });
  await page.fill("#pin", "111111"); await page.click("#pinOk");
  await page.waitForTimeout(200);
  verif("PIN faux refuse", (await txt(page, "#pinErreur")).includes("PIN incorrect"));
  await page.fill("#pin", "999999"); await page.click("#pinOk");
  await page.locator("#listePrenoms button").first().waitFor();
  verif("Nouveau PIN accepte", true);
  await c.close();
});

await browser.close();
writeFileSync(`${OUT}/checkup.txt`, lignes.join("\n") + "\n");
console.log(lignes.join("\n"));
console.log(`\n${lignes.filter((l) => l.startsWith("ECHEC")).length} echec(s) sur ${lignes.length} verifications`);
