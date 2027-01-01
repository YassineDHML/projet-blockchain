// Tests de résilience sur le réseau actif : arrêt et redémarrage, déconnexion, partition, arrêt de signataires (Clique).
//   node experiences/resilience.mjs [--tests 1,2,3,4] [--captures rapport/captures]
// Chaque test dure une à deux minutes et s'enregistre dès qu'il se termine. Ils partagent le réseau : ne pas les lancer en parallèle.
// Les coupures sont réelles : docker stop pour un arrêt, docker network disconnect pour une perte de liaison P2P.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { NOEUDS, RESEAUX, attendreRpc, blocCommun, docker, fournisseur, pause, reorganisations, rpc, tete } from "../network/reseau.mjs";
import { verifierDiplome } from "../lib/registre.mjs";
import { consensus, deploiement, registreLecture, registreSigne, terminer } from "../scripts/commun.mjs";
import { conditions, enregistrer } from "./outils.mjs";

const { values } = parseArgs({ options: { captures: { type: "string" }, tests: { type: "string", default: "1,2,3,4" } } });
const choisis = values.tests.split(",").map(Number);
const [universite, ministere, verificateur] = NOEUDS;
let courant;
const t0 = Date.now();
const instant = () => `${String(Math.round((Date.now() - t0) / 1000)).padStart(4)} s`;
const empreinte = () => "0x" + randomBytes(32).toString("hex");
const statut = async (noeud, e) => (await verifierDiplome({ registre: registreLecture(noeud), deploiement, empreinte: e })).statut;
const hauteur = async (noeud) => Number(await rpc(noeud, "eth_blockNumber"));

function test(numero, nom) { courant = { numero, nom, debut: new Date(), etapes: [] }; console.log(`\n=== Test ${numero} : ${nom} ===`); }
/** Ajoute le test terminé au fichier de résultats, en remplaçant son exécution précédente. */
function clore() {
  const fichier = new URL(`../resultats/resilience-${consensus}.json`, import.meta.url);
  const autres = existsSync(fichier) ? JSON.parse(readFileSync(fichier, "utf8")).tests.filter((t) => t.numero !== courant.numero) : [];
  enregistrer(`resilience-${consensus}`, { consensus: RESEAUX[consensus].libelle, conditions: conditions(), tests: [...autres, courant].sort((a, b) => a.numero - b.numero) });
}
function commande(...args) { const c = `docker ${args.join(" ")}`; courant.etapes.push({ t: instant(), commande: c }); console.log(`[${instant()}] $ ${c}`); docker(...args); }
function note(texte, donnees) { courant.etapes.push({ t: instant(), note: texte, ...donnees }); console.log(`[${instant()}] ${texte}`); }
async function observer(libelle) {
  const noeuds = await Promise.all(NOEUDS.map(tete));
  courant.etapes.push({ t: instant(), observation: libelle, noeuds });
  console.log(`[${instant()}] ${libelle}`);
  for (const n of noeuds) console.log(n.arrete ? `         ${n.noeud.padEnd(13)} arrêté` : `         ${n.noeud.padEnd(13)} bloc ${String(n.numero).padEnd(5)} ${n.hash.slice(0, 14)}  pairs ${n.pairs}  en attente ${n.txEnAttente}  difficulté totale ${n.difficulteTotale}`);
  return noeuds;
}
/** Capture une vraie console affichant l'état du réseau à cet instant (Windows). */
function capturer(nom, cmd = "node network/net.mjs status", lignes = 14) {
  if (!values.captures) return;
  execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "outils/capture-console.ps1", "-Commande", cmd, "-Sortie", join(values.captures, `${consensus}-${nom}.png`), "-Colonnes", "116", "-Lignes", String(lignes)]);
}
async function jusqua(condition, maxSecondes, libelle) {
  const debut = Date.now();
  while (!(await condition().catch(() => false))) {
    if (Date.now() - debut > maxSecondes * 1000) { note(`Délai de ${maxSecondes} s dépassé : ${libelle}`); return undefined; }
    await pause(400);
  }
  return Math.round((Date.now() - debut) / 100) / 10;
}
const avancer = async (noeud, n, max = 120) => { const h = await hauteur(noeud); return jusqua(async () => (await hauteur(noeud)) >= h + n, max, `${n} blocs de plus sur ${noeud.nom}`); };
/** Convergence : même hash à la même hauteur, avec au moins `minimum` blocs. */
const converger = (minimum, max = 180) => jusqua(async () => { const b = await blocCommun(); return b.identique && b.numero >= minimum; }, max, "convergence des trois nœuds");
const inclus = (noeud, hash, max = 150) => jusqua(async () => (await rpc(noeud, "eth_getTransactionReceipt", [hash])) !== null, max, `inclusion sur ${noeud.nom}`);
const relierP2p = (noeud) => commande("network", "connect", "--ip", noeud.ip, "diplomes-p2p", noeud.conteneur);
const couperP2p = (noeud) => commande("network", "disconnect", "diplomes-p2p", noeud.conteneur);
const reorgs = () => NOEUDS.flatMap((n) => { try { return reorganisations(n, courant.debut); } catch { return []; } });
/** Lignes « Chain reorg detected » du journal d'un nœud, s'il y en a. */
const capturerReorg = () => { const r = reorgs(); if (r.length) capturer("reorg", `cmd /c "docker logs --since ${courant.debut.toISOString()} ${NOEUDS.find((n) => n.nom === r[0].noeud).conteneur} 2>&1" | Select-String reorg`, 12); };
const conclureReorgs = () => { const r = reorgs(); note(r.length ? `Réorganisations : ${r.map((x) => `${x.noeud} abandonne ${x.abandonnes} bloc(s), en adopte ${x.adoptes} (ancêtre ${x.ancetre})`).join(" ; ")}` : "Aucune réorganisation", { reorganisations: r }); };

const registre = await registreSigne("issuer", universite);
console.log(`Réseau ${RESEAUX[consensus].libelle}`);

// --- 1. Arrêt puis redémarrage ------------------------------------------------------------------
if (choisis.includes(1)) {
  test(1, "Arrêt puis redémarrage du nœud Vérificateur");
  await observer("État initial");
  commande("stop", verificateur.conteneur);
  const pendantArret = empreinte();
  const tx1 = await registre.issueCertificate(pendantArret, 2026);
  await tx1.wait();
  note("Diplôme émis pendant l'arrêt du Vérificateur");
  await avancer(universite, 3);
  await observer("Vérificateur arrêté, le réseau continue");
  capturer("arret");
  const cible = await hauteur(universite);
  commande("start", verificateur.conteneur);
  const debut = Date.now();
  await attendreRpc(verificateur);
  await converger(cible);
  note(`Resynchronisé en ${((Date.now() - debut) / 1000).toFixed(1)} s après le redémarrage`, { duree: (Date.now() - debut) / 1000 });
  await observer("Vérificateur redémarré et resynchronisé");
  note(`Diplôme émis pendant l'arrêt, vu du Vérificateur : ${await statut(verificateur, pendantArret)}`);
  capturer("redemarrage");
  conclureReorgs();
  clore();
}

// --- 2. Déconnexion temporaire ------------------------------------------------------------------
if (choisis.includes(2)) {
  test(2, "Déconnexion temporaire du nœud Vérificateur");
  const diplome = empreinte();
  await (await registre.issueCertificate(diplome, 2026)).wait();
  await jusqua(async () => (await statut(verificateur, diplome)) === "valide", 60, "diplôme visible du Vérificateur");
  note("Diplôme émis, vu valide par le Vérificateur");
  couperP2p(verificateur);
  const avant = await hauteur(verificateur);
  await (await registre.revokeCertificate(diplome, "Erreur administrative")).wait();
  note("Diplôme révoqué sur le nœud Université pendant la déconnexion");
  await avancer(universite, 3);
  await observer("Vérificateur isolé");
  note(`Blocs produits seul par le Vérificateur : ${(await hauteur(verificateur)) - avant}`);
  note(`Statut du diplôme révoqué : ${await statut(universite, diplome)} sur Université, ${await statut(verificateur, diplome)} sur Vérificateur`);
  relierP2p(verificateur);
  const debut = Date.now();
  await converger(await hauteur(universite));
  note(`Convergence ${((Date.now() - debut) / 1000).toFixed(1)} s après la reconnexion`, { duree: (Date.now() - debut) / 1000 });
  await observer("Vérificateur reconnecté");
  note(`Statut du diplôme révoqué sur Vérificateur : ${await statut(verificateur, diplome)}`);
  conclureReorgs();
  clore();
}

// --- 3. Partition -------------------------------------------------------------------------------
if (choisis.includes(3)) {
  test(3, "Partition : Université seule, Ministère et Vérificateur ensemble");
  const avantPartition = await observer("Avant la partition");
  couperP2p(universite);
  // Le même compte émetteur signe, avec le même nonce, un diplôme différent de chaque côté : une seule transaction peut survivre.
  const [diplomeA, diplomeB] = [empreinte(), empreinte()];
  const nonce = await fournisseur(universite).getTransactionCount(registre.runner.address, "latest");
  const coteMinistere = await registreSigne("issuer", ministere);
  const admin = (await registreSigne("admin", universite)).runner;
  const txA = await registre.issueCertificate(diplomeA, 2026, { nonce, gasLimit: 100_000 });
  const txB = await coteMinistere.issueCertificate(diplomeB, 2026, { nonce, gasLimit: 100_000 });
  const txC = await admin.sendTransaction({ to: admin.address, value: 0, gasLimit: 21_000 }); // sans conflit, connue de l'Université seule
  note(`Même nonce (${nonce}) : diplôme A envoyé à l'Université, diplôme B au Ministère ; transaction C, sans conflit, à l'Université`);
  await inclus(ministere, txB.hash);
  await inclus(universite, txA.hash, consensus === "pow" ? 150 : 25);
  await inclus(universite, txC.hash, consensus === "pow" ? 60 : 1);
  const difficulte = async (n) => Number((await rpc(n, "eth_getBlockByNumber", ["latest", false])).totalDifficulty);
  await jusqua(async () => (await hauteur(ministere)) >= avantPartition[1].numero + 6 && (await difficulte(ministere)) > (await difficulte(universite)), 240, "chaîne majoritaire plus lourde");
  await observer("Pendant la partition");
  const recuA = await rpc(universite, "eth_getTransactionReceipt", [txA.hash]);
  const recuC = await rpc(universite, "eth_getTransactionReceipt", [txC.hash]);
  note(`Côté Université : A ${recuA ? `inclus au bloc ${Number(recuA.blockNumber)}` : "en attente"}, C ${recuC ? `inclus au bloc ${Number(recuC.blockNumber)}` : "en attente"}`);
  note(`Diplôme A : ${await statut(universite, diplomeA)} sur Université, ${await statut(verificateur, diplomeA)} sur Vérificateur ; diplôme B : ${await statut(universite, diplomeB)} sur Université, ${await statut(verificateur, diplomeB)} sur Vérificateur`);
  capturer("partition", undefined, 17);
  relierP2p(universite);
  const debut = Date.now();
  await converger(await hauteur(ministere));
  note(`Convergence ${((Date.now() - debut) / 1000).toFixed(1)} s après la reconnexion`, { duree: (Date.now() - debut) / 1000 });
  await observer("Après la reconnexion");
  await inclus(verificateur, txC.hash, 90);
  const recuC2 = await rpc(verificateur, "eth_getTransactionReceipt", [txC.hash]);
  note(`Diplôme A : ${await statut(universite, diplomeA)} ; diplôme B : ${await statut(universite, diplomeB)} (sur les deux côtés : ${await statut(verificateur, diplomeA)}, ${await statut(verificateur, diplomeB)})`);
  note(`Transaction C : ${recuC2 ? `incluse au bloc ${Number(recuC2.blockNumber)} de la chaîne commune` : "absente de la chaîne commune"}${recuC ? `, elle était au bloc ${Number(recuC.blockNumber)} de la branche abandonnée` : ""}`);
  conclureReorgs();
  capturer("apres-partition");
  capturerReorg();
  clore();
}

// --- 4. Arrêt de signataires (Clique) -----------------------------------------------------------
if (consensus === "poa" && choisis.includes(4)) {
  test(4, "Arrêt de signataires Clique");
  const intervalles = async (depuis, jusque) => {
    const horodatages = await Promise.all(Array.from({ length: jusque - depuis + 1 }, (_, i) => rpc(universite, "eth_getBlockByNumber", ["0x" + (depuis + i).toString(16), false]).then((b) => Number(b.timestamp))));
    return horodatages.slice(1).map((h, i) => h - horodatages[i]);
  };
  commande("stop", ministere.conteneur);
  const h1 = await hauteur(universite);
  await avancer(universite, 6);
  const deux = await intervalles(h1, await hauteur(universite));
  note(`Deux signataires sur trois : intervalles de ${deux.join(", ")} s`, { intervalles: deux });
  await observer("Ministère arrêté");
  commande("stop", verificateur.conteneur);
  await pause(12_000); // laisse à l'Université le temps de signer son dernier bloc autorisé
  const fige = await hauteur(universite);
  const txD = await registre.issueCertificate(empreinte(), 2026);
  await pause(20_000);
  await observer("Un seul signataire sur trois");
  note(`Blocs produits en 20 s avec un seul signataire : ${(await hauteur(universite)) - fige}`);
  capturer("un-signataire");
  commande("start", ministere.conteneur);
  const debut = Date.now();
  await attendreRpc(ministere);
  await inclus(universite, txD.hash, 120);
  note(`Production rétablie avec deux signataires : transaction en attente incluse ${((Date.now() - debut) / 1000).toFixed(1)} s après le redémarrage du Ministère`, { duree: (Date.now() - debut) / 1000 });
  commande("start", verificateur.conteneur);
  await attendreRpc(verificateur);
  await converger(await hauteur(universite));
  await observer("Trois signataires");
  conclureReorgs();
  capturerReorg();
  clore();
}
terminer();
