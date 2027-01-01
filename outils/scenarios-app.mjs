// Déroule les scénarios de validation 1 à 6 dans les deux applications, avec un vrai navigateur et le réseau actif.
// Navigateur : Chrome installé sur la machine, profil temporaire vierge (NAVIGATEUR=msedge pour Edge).
//   node outils/scenarios-app.mjs [dossier de captures]
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { chromium } from "playwright-core";
import { MOT_DE_PASSE, pause } from "../network/reseau.mjs";

const racine = fileURLToPath(new URL("..", import.meta.url));
const captures = process.argv[2];
if (captures) mkdirSync(captures, { recursive: true });
const travail = mkdtempSync(join(tmpdir(), "diplomes-"));
const compte = (nom) => join(racine, "network/comptes", `${nom}.json`);
const LOT = `GL5-2026-${Date.now().toString(36).slice(-4).toUpperCase()}`;

// 13 diplômes neufs : 12 pour la promotion, 1 émis individuellement.
execFileSync(process.execPath, [join(racine, "scripts/generer-diplomes.mjs"), "13", travail]);
const pdf = (n) => join(travail, `diplome-${String(n).padStart(3, "0")}.pdf`);
async function falsifier(source, cible) {
  const document = await PDFDocument.load(readFileSync(source));
  document.getPage(0).drawText("Mention Très Bien", { x: 350, y: 215, size: 18, font: await document.embedFont(StandardFonts.TimesRomanBold) });
  writeFileSync(cible, await document.save());
}

const navigateur = await chromium.launch({ channel: process.env.NAVIGATEUR ?? "chrome", args: ["--lang=fr-FR"], env: { ...process.env, LANGUAGE: "fr" } });
const serveurs = ["delivrance", "verification"].map((app) => spawn(process.execPath, [join(racine, "app/server.mjs"), app], { stdio: "inherit" }));
let echecs = 0;
async function scenario(titre, action) {
  try { await action(); console.log(`  OK      ${titre}`); } catch (e) { echecs++; console.log(`  ÉCHEC   ${titre}\n          ${e.message.split("\n").slice(0, 6).join("\n          ")}`); }
}

try {
  await pause(700);
  const contexte = await navigateur.newContext({ viewport: { width: 980, height: 700 }, deviceScaleFactor: 2, acceptDownloads: true, locale: "fr-FR" });
  contexte.setDefaultTimeout(90_000);
  const erreursConsole = [];
  const ouvrir = async (port) => {
    const page = await contexte.newPage();
    page.on("pageerror", (e) => erreursConsole.push(e.message));
    page.on("console", (m) => m.type() === "error" && erreursConsole.push(m.text()));
    await page.goto(`http://localhost:${port}/`);
    await page.locator("#etat.connecte, #etat.retard").waitFor();
    return page;
  };
  const photo = (page, nom, cible) => captures && (cible ? page.locator(cible) : page).screenshot({ path: join(captures, `${nom}.png`), ...(cible ? {} : { fullPage: true }) });
  const ouvrirCompte = async (page, nom) => {
    await page.setInputFiles("#keystore", compte(nom));
    await page.fill("#motdepasse", MOT_DE_PASSE);
    await page.click("text=Ouvrir le compte");
    await page.locator("#compte.succes, #compte.erreur").waitFor();
  };

  const scolarite = await ouvrir(3001);
  const recruteur = await ouvrir(3002);
  const methodes = new Set();
  recruteur.on("request", (r) => {
    if (!r.url().startsWith("http://localhost:8044")) return;
    for (const appel of [JSON.parse(r.postData() ?? "[]")].flat()) methodes.add(appel.method);
  });
  const verifier = async (fichier, preuve) => {
    await recruteur.setInputFiles("#pdf", fichier);
    await recruteur.setInputFiles("#preuve", preuve ?? []);
    await recruteur.click("#verifier");
    const verdict = recruteur.locator(".verdict");
    await verdict.waitFor();
    const texte = await verdict.innerText();
    assert.doesNotMatch(texte, /\b(false|true|undefined|null|NaN)\b/, "valeur interne affichée à l'utilisateur");
    return { classe: await verdict.getAttribute("class"), texte };
  };
  /** La transaction est confirmée sur le nœud Université ; le bloc peut mettre un instant à atteindre le Vérificateur. */
  const verifierJusqua = async (attendu, ...args) => {
    for (let i = 0; ; i++) {
      const r = await verifier(...args);
      if (r.classe === `verdict ${attendu}` || i === 20) { assert.equal(r.classe, `verdict ${attendu}`, r.texte); return r; }
      await pause(500);
    }
  };

  console.log(await scolarite.locator("#etat").innerText());
  await ouvrirCompte(scolarite, "issuer");
  assert.match(await scolarite.locator("#compte").innerText(), /a le rôle ISSUER/);

  await scenario("1. diplôme émis par l'université, vérifié depuis le nœud Vérificateur", async () => {
    await scolarite.setInputFiles("#pdfs", [pdf(13)]);
    await scolarite.check("[value=individuel]");
    await scolarite.click("#emettre");
    await scolarite.locator("#suivi-emission.succes").waitFor();
    await photo(scolarite, "app-delivrance-individuel");
    await verifierJusqua("valide", pdf(13));
    await photo(recruteur, "app-verification-valide");
  });
  await scenario("2. PDF modifié rejeté", async () => {
    await falsifier(pdf(13), join(travail, "diplome-013-modifie.pdf"));
    assert.equal((await verifier(join(travail, "diplome-013-modifie.pdf"))).classe, "verdict inconnu");
    await photo(recruteur, "app-verification-modifie");
  });
  await scenario("3. diplôme révoqué identifié comme révoqué", async () => {
    await scolarite.setInputFiles("#pdf-revoque", pdf(13));
    await scolarite.selectOption("#motif", "Fraude constatée");
    await scolarite.click("#revoquer");
    await scolarite.locator("#suivi-revocation.succes").waitFor();
    assert.match((await verifierJusqua("revoque", pdf(13))).texte, /Fraude constatée/);
    await photo(recruteur, "app-verification-revoque");
  });

  const preuves = new Map();
  await scenario("5. diplôme émis par lot, vérifié avec sa preuve de Merkle", async () => {
    await scolarite.reload();
    await scolarite.locator("#etat.connecte, #etat.retard").waitFor();
    await ouvrirCompte(scolarite, "issuer");
    await scolarite.setInputFiles("#pdfs", Array.from({ length: 12 }, (_, i) => pdf(i + 1)));
    await scolarite.fill("#lot", LOT);
    await scolarite.click("#emettre");
    await scolarite.locator("#suivi-emission.succes").waitFor();
    await photo(scolarite, "app-delivrance-lot", "main > section:nth-of-type(2)");
    const liens = scolarite.locator("#liste a[download]");
    assert.equal(await liens.count(), 12);
    for (const i of [0, 1]) {
      const [telechargement] = await Promise.all([scolarite.waitForEvent("download"), liens.nth(i).click()]);
      preuves.set(i + 1, join(travail, telechargement.suggestedFilename()));
      await telechargement.saveAs(preuves.get(i + 1));
    }
    assert.match((await verifierJusqua("valide", pdf(1), preuves.get(1))).texte, new RegExp(LOT));
    await photo(recruteur, "app-verification-lot");
    assert.equal((await verifier(pdf(1))).classe, "verdict inconnu", "sans preuve, un diplôme de lot ne doit pas être reconnu");
  });
  await scenario("6. preuve de Merkle modifiée rejetée", async () => {
    const p = JSON.parse(readFileSync(preuves.get(1), "utf8"));
    p.preuve[0] = p.preuve[0].replace(/.$/, (c) => (c === "0" ? "1" : "0"));
    const alteree = join(travail, "diplome-001.preuve-modifiee.json");
    writeFileSync(alteree, JSON.stringify(p));
    assert.match((await verifier(pdf(1), alteree)).texte, /ne mène pas à la racine/);
    await photo(recruteur, "app-verification-preuve-modifiee");
    // Variante plus retorse : une preuve cohérente, mais qui désigne un contrat contrôlé par le faussaire.
    const detournee = join(travail, "diplome-001.preuve-autre-contrat.json");
    writeFileSync(detournee, JSON.stringify({ ...JSON.parse(readFileSync(preuves.get(1), "utf8")), contrat: "0x" + "11".repeat(20) }));
    assert.match((await verifier(pdf(1), detournee)).texte, /autre contrat/);
  });
  await scenario("3 bis. révocation d'un seul diplôme du lot", async () => {
    await scolarite.setInputFiles("#pdf-revoque", pdf(2));
    await scolarite.setInputFiles("#preuve-revoque", preuves.get(2));
    await scolarite.click("#revoquer");
    await scolarite.locator("#suivi-revocation.succes").waitFor();
    await verifierJusqua("revoque", pdf(2), preuves.get(2));
    assert.equal((await verifier(pdf(1), preuves.get(1))).classe, "verdict valide", "les autres diplômes du lot restent valides");
  });
  await scenario("4. compte non autorisé : émission refusée par le contrat", async () => {
    const intrus = await ouvrir(3001);
    await ouvrirCompte(intrus, "intrus");
    await falsifier(pdf(3), join(travail, "faux-diplome.pdf"));
    await intrus.setInputFiles("#pdfs", join(travail, "faux-diplome.pdf"));
    await intrus.check("[value=individuel]");
    await intrus.click("#emettre");
    await intrus.locator("#suivi-emission.erreur").waitFor();
    assert.match(await intrus.locator("#suivi-emission").innerText(), /AccessControlUnauthorizedAccount/);
    await photo(intrus, "app-compte-non-autorise");
  });
  await scenario(`le recruteur n'envoie que des lectures (${[...methodes].join(", ")})`, () => {
    for (const m of methodes) assert.ok(["eth_call", "eth_getBlockByNumber", "eth_chainId", "eth_blockNumber", "net_peerCount"].includes(m), m);
    assert.ok(methodes.has("eth_call"));
  });
  await scenario("les keystores ne sont pas servis par l'application", async () => {
    for (const chemin of ["/network/comptes/issuer.json", "/lib/..%2fnetwork/comptes/issuer.json", "/lib/%2e%2e/network/comptes/issuer.json", "/lib/..%5cnetwork%5ccomptes%5cissuer.json"])
      assert.equal((await contexte.request.get(`http://localhost:3001${chemin}`)).status(), 404, chemin);
  });
  await scenario("aucune erreur dans la console des navigateurs", () => assert.deepEqual(erreursConsole, []));
} finally {
  await navigateur.close();
  serveurs.forEach((s) => s.kill());
}
console.log(echecs ? `${echecs} échec(s)` : "Tous les scénarios sont validés");
process.exitCode = echecs ? 1 : 0;
