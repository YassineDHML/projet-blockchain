// Vérifie que la page du recruteur signale un nœud isolé, sur le réseau actif et avec un vrai navigateur.
// Un diplôme est émis, le nœud Vérificateur est coupé de ses pairs, puis le diplôme est révoqué ailleurs.
//   node outils/isolement-app.mjs [dossier de captures]
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { empreinteSha256 } from "../lib/registre.mjs";
import { NOEUDS, attendrePairs, docker, pause, rpc } from "../network/reseau.mjs";
import { consensus, registreSigne, terminer } from "../scripts/commun.mjs";

const racine = fileURLToPath(new URL("..", import.meta.url));
const verificateur = NOEUDS[2];
const travail = mkdtempSync(join(tmpdir(), "diplomes-"));
execFileSync(process.execPath, [join(racine, "scripts/generer-diplomes.mjs"), "1", travail]);
const pdf = join(travail, "diplome-001.pdf");
const empreinte = await empreinteSha256(readFileSync(pdf));

const registre = await registreSigne("issuer");
const emission = await (await registre.issueCertificate(empreinte, 2026)).wait();
while (!(await rpc(verificateur, "eth_getTransactionReceipt", [emission.hash]))) await pause(500);

const serveur = spawn(process.execPath, [join(racine, "app/server.mjs"), "verification"], { stdio: "inherit" });
const navigateur = await chromium.launch({ channel: process.env.NAVIGATEUR ?? "chrome", args: ["--lang=fr-FR"], env: { ...process.env, LANGUAGE: "fr" } });
let coupe = false;
try {
  await pause(700);
  const page = await (await navigateur.newContext({ viewport: { width: 980, height: 700 }, deviceScaleFactor: 2, locale: "fr-FR" })).newPage();
  await page.goto("http://localhost:3002/");
  await page.locator("#etat.connecte").waitFor({ timeout: 30_000 });
  console.log("Nœud relié : aucune alerte");

  docker("network", "disconnect", "diplomes-p2p", verificateur.conteneur);
  coupe = true;
  const debut = Date.now();
  await (await registre.revokeCertificate(empreinte, "Fraude constatée")).wait();
  await page.locator("#etat.retard").waitFor({ timeout: 120_000 });
  console.log(`Alerte affichée ${Math.round((Date.now() - debut) / 1000)} s après la coupure : ${await page.locator("#etat").textContent()}`);

  await page.setInputFiles("#pdf", pdf);
  await page.click("#verifier");
  await page.locator(".verdict").waitFor();
  assert.ok(await page.locator(".verdict.valide").count(), "le nœud isolé ignore la révocation");
  console.log("Verdict du nœud isolé : valide, avec l'alerte");
  if (process.argv[2]) await page.screenshot({ path: join(process.argv[2], `app-noeud-isole-${consensus}.png`), fullPage: true });

  docker("network", "connect", "--ip", verificateur.ip, "diplomes-p2p", verificateur.conteneur);
  coupe = false;
  await attendrePairs(1, [verificateur]);
  await page.locator("#etat.connecte").waitFor({ timeout: 60_000 });
  for (const fin = Date.now() + 60_000; Date.now() < fin; await pause(1000)) {
    await page.click("#verifier");
    await page.locator(".verdict").waitFor();
    if (await page.locator(".verdict.revoque").count()) break;
  }
  assert.ok(await page.locator(".verdict.revoque").count(), "la révocation est visible après la reconnexion");
  console.log("Après la reconnexion : plus d'alerte, diplôme révoqué");
} finally {
  if (coupe) docker("network", "connect", "--ip", verificateur.ip, "diplomes-p2p", verificateur.conteneur);
  await navigateur.close();
  serveur.kill();
}
terminer();
