// Tests des fonctions pures de Suivi : npm test
import test from "node:test";
import assert from "node:assert/strict";
import {
  etapeSuivante, numeroDepuisUrl, colisParDefaut, bornerColis, texteIncomplet, texteColis,
  dateCourte, secondesPourAnnuler, minSec, tailleReduite, filtrerTaches, lienTache, statut, etape,
} from "../js/core.js";

test("etape suivante mise en avant", () => {
  assert.equal(etapeSuivante("nouveau"), "pret");
  assert.equal(etapeSuivante("pret"), "parti");
  assert.equal(etapeSuivante("parti"), "recu");
  assert.equal(etapeSuivante("recu"), null);
  assert.equal(etapeSuivante("incomplet"), null);
});

test("numero lu dans l'adresse du QR", () => {
  assert.equal(numeroDepuisUrl("?t=T1234"), "T1234");
  assert.equal(numeroDepuisUrl("?t=%20T%2025-118%20"), "T 25-118");
  assert.equal(numeroDepuisUrl(""), "");
  assert.equal(numeroDepuisUrl("?t=" + "x".repeat(80)).length, 60);
});

test("lien de la tache, aller-retour avec la lecture", () => {
  const l = lienTache("https://outils-hn.github.io/Suivi/", "T 25/118");
  assert.equal(l, "https://outils-hn.github.io/Suivi/?t=T%2025%2F118");
  assert.equal(numeroDepuisUrl(new URL(l).search), "T 25/118");
});

test("nombre de colis par defaut et bornes", () => {
  assert.equal(colisParDefaut("pret", null), 1);
  assert.equal(colisParDefaut("recu", { nb_colis_prevus: 3 }), 3);
  assert.equal(colisParDefaut("parti", { nb_colis_prevus: 3 }), null);
  assert.equal(bornerColis("4"), 4);
  assert.equal(bornerColis("-2"), 0);
  assert.equal(bornerColis("2000"), 999);
  assert.equal(bornerColis("abc"), 0);
  assert.equal(bornerColis("2,6"), 3);
});

test("textes de colis et d'alerte", () => {
  assert.equal(texteColis(1), "1 colis");
  assert.equal(texteColis(null), "");
  assert.equal(texteIncomplet({ statut: "incomplet", nb_colis_recus: 2, nb_colis_prevus: 3 }), "Incomplet : 2/3 colis reçus");
  assert.equal(texteIncomplet({ statut: "recu" }), "");
});

test("dates courtes", () => {
  const maintenant = new Date(2026, 11, 5, 15, 0);
  assert.match(dateCourte(new Date(2026, 11, 5, 14, 20).toISOString(), maintenant), /^aujourd'hui 14:20$/);
  assert.match(dateCourte(new Date(2026, 11, 4, 8, 5).toISOString(), maintenant), /^hier 08:05$/);
  assert.match(dateCourte(new Date(2026, 11, 1, 9, 0).toISOString(), maintenant), /2026, 09:00$/);
  assert.equal(dateCourte("pas une date"), "");
});

test("delai d'annulation de 5 minutes", () => {
  const t0 = Date.parse("2026-12-05T10:00:00Z");
  assert.equal(secondesPourAnnuler("2026-12-05T10:00:00Z", t0), 300);
  assert.equal(secondesPourAnnuler("2026-12-05T10:00:00Z", t0 + 61000), 239);
  assert.equal(secondesPourAnnuler("2026-12-05T10:00:00Z", t0 + 400000), 0);
  assert.equal(minSec(239), "3:59");
});

test("reduction des photos", () => {
  assert.deepEqual(tailleReduite(4000, 3000, 1280), { l: 1280, h: 960 });
  assert.deepEqual(tailleReduite(800, 600, 1280), { l: 800, h: 600 });
  assert.deepEqual(tailleReduite(0, 0, 1280), { l: 0, h: 0 });
});

test("filtre de la liste des taches", () => {
  const t = [
    { numero: "T1234", statut: "pret" }, { numero: "T1235", statut: "parti" },
    { numero: "T2000", statut: "incomplet" }, { numero: "T2001", statut: "recu" }, { numero: "T3000", statut: "nouveau" },
  ];
  assert.equal(filtrerTaches(t, "", "tout").length, 5);
  assert.deepEqual(filtrerTaches(t, "", "route").map((x) => x.numero), ["T1234", "T1235"]);
  assert.deepEqual(filtrerTaches(t, "", "incomplet").map((x) => x.numero), ["T2000"]);
  assert.deepEqual(filtrerTaches(t, "t20", "tout").map((x) => x.numero), ["T2000", "T2001"]);
});

test("libelles inconnus sans plantage", () => {
  assert.equal(statut("bidon").nom, "Jamais scannée");
  assert.equal(etape("bidon"), null);
});

test("numero lu dans un QR scanne depuis l'appli", async () => {
  const { numeroDepuisScan } = await import("../js/core.js");
  assert.equal(numeroDepuisScan("https://outils-hn.github.io/Suivi/?t=T1234"), "T1234");
  assert.equal(numeroDepuisScan("https://outils-hn.github.io/suivi/?t=25-118%2F2"), "25-118/2");
  assert.equal(numeroDepuisScan("https://outils-hn.github.io/Suivi/index.html?t=T9"), "T9");
  assert.equal(numeroDepuisScan("http://127.0.0.1:8090/?t=T5", "http://127.0.0.1:8090/"), "T5");
  assert.equal(numeroDepuisScan("T1234"), "T1234");
  assert.equal(numeroDepuisScan("  T1234 "), "T1234");
  // QR etrangers : refuses
  assert.equal(numeroDepuisScan("https://exemple.ch/promo"), "");
  assert.equal(numeroDepuisScan("https://exemple.ch/Suivi/?t=T1"), "");
  assert.equal(numeroDepuisScan("https://outils-hn.github.io/Check/?t=T1"), "");
  assert.equal(numeroDepuisScan("WIFI:S:reseau;T:WPA;P:secret;;"), "");
  assert.equal(numeroDepuisScan("Bonjour tout le monde"), "");
  assert.equal(numeroDepuisScan("https://outils-hn.github.io/Suivi/"), "");
  assert.equal(numeroDepuisScan(""), "");
});

test("chantier + tache dans l'adresse et dans le QR", async () => {
  const { affaireDepuisUrl, cibleDepuisScan, lienTache: lien, filtrerTaches: filtrer } = await import("../js/core.js");
  assert.equal(affaireDepuisUrl("?a=4521&t=T12"), "4521");
  assert.equal(affaireDepuisUrl("?t=T12"), "");
  assert.equal(lien("https://x/Suivi/", "T12", "4521"), "https://x/Suivi/?a=4521&t=T12");
  assert.equal(lien("https://x/Suivi/", "T12"), "https://x/Suivi/?t=T12");
  assert.deepEqual(cibleDepuisScan("https://outils-hn.github.io/Suivi/?a=4521&t=T12"), { affaire: "4521", numero: "T12" });
  assert.deepEqual(cibleDepuisScan("https://outils-hn.github.io/Suivi/?t=T12"), { affaire: "", numero: "T12" });
  assert.deepEqual(cibleDepuisScan("T12"), { affaire: "", numero: "T12" });
  assert.equal(cibleDepuisScan("https://exemple.ch/?a=1&t=2"), null);
  const ts = [{ numero: "T12", affaire: "4521", statut: "pret" }, { numero: "T12", affaire: "3990", statut: "recu" }];
  assert.equal(filtrer(ts, "4521", "toutes").length, 1);
  assert.equal(filtrer(ts, "t12", "toutes").length, 2);
});

test("zones de stockage", async () => {
  const { texteZones, basculerZone, filtrerTaches: filtrer, etape: et, statut: st } = await import("../js/core.js");
  assert.equal(texteZones(["Quai A"]), "Quai A");
  assert.equal(texteZones(["Pyramide", "Quai B"]), "Pyramide + Quai B");
  assert.equal(texteZones(null), "");
  assert.deepEqual(basculerZone([], "Quai A"), ["Quai A"]);
  assert.deepEqual(basculerZone(["Quai A", "Pyramide"], "Quai A"), ["Pyramide"]);
  assert.equal(et("deplace").nom, "Déplacée");
  assert.equal(et("pret").zone, true);
  assert.equal(st("pret").nom, "Stockée");
  const ts = [
    { numero: "T1", statut: "pret", zones: ["Quai A"] },
    { numero: "T2", statut: "pret", zones: ["Pyramide", "Quai A"] },
    { numero: "T3", statut: "parti", zones: null },
  ];
  assert.equal(filtrer(ts, "", "tout", "Quai A").length, 2);
  assert.equal(filtrer(ts, "", "tout", "Pyramide").length, 1);
  assert.equal(filtrer(ts, "", "tout", "").length, 3);
});
