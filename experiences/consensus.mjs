// Mesure du consensus actif : temps de bloc, délai de confirmation et charge CPU.
// node experiences/consensus.mjs [--tx 30] [--pas 2000] [--cpu 20] [--depuis numéro de bloc] [--blocs 60] [--nom consensus]
// --depuis : premier bloc de la fenêtre de mesure. Le réseau doit avoir tourné sans interruption depuis ce bloc.
// --blocs  : taille minimale de la fenêtre. En PoW les intervalles sont très dispersés, il en faut une soixantaine pour une moyenne fiable.
import { parseArgs } from "node:util";
import { Wallet } from "ethers";
import { MOT_DE_PASSE, NOEUDS, RESEAUX, consensusActif, console_, fournisseur, keystore, pause, rpc } from "../network/reseau.mjs";
import { blocs, conditions, enregistrer, enregistrerDat, mesurerCpu, stats } from "./outils.mjs";

const { values } = parseArgs({ options: { tx: { type: "string", default: "30" }, pas: { type: "string", default: "2000" }, cpu: { type: "string", default: "20" }, depuis: { type: "string" }, blocs: { type: "string", default: "60" }, nom: { type: "string", default: "consensus" } } });
const consensus = consensusActif();
const [universite, , verificateur] = NOEUDS;
const compte = (await Wallet.fromEncryptedJson(keystore("issuer"), MOT_DE_PASSE)).connect(fournisseur(universite));

/** Délai entre l'envoi et la présence du reçu sur un nœud. */
async function attendreRecu(noeud, hash, debut) {
  for (;;) {
    const recu = await rpc(noeud, "eth_getTransactionReceipt", [hash]);
    if (recu) return { delai: (performance.now() - debut) / 1000, bloc: Number(recu.blockNumber) };
    await pause(50);
  }
}

// Les transactions sont envoyées à intervalle fixe, indépendamment des blocs : chaque délai est un tirage du temps d'attente réel.
const debut = Number(values.depuis ?? await rpc(universite, "eth_blockNumber"));

// La charge CPU est relevée d'abord, sans envoyer aucune requête aux nœuds : on mesure le consensus, pas notre sondage.
const echantillonsCpu = [];
while (echantillonsCpu.length < Number(values.cpu)) echantillonsCpu.push(await mesurerCpu());

let nonce = await compte.getNonce("pending");
const envois = [];
for (let i = 0; i < Number(values.tx); i++) {
  envois.push((async () => {
    const brute = await compte.signTransaction(await compte.populateTransaction({ to: compte.address, value: 0, nonce: nonce++, gasLimit: 21000 }));
    const depart = performance.now();
    const hash = await rpc(universite, "eth_sendRawTransaction", [brute]);
    const [emetteur, verif] = await Promise.all([attendreRecu(universite, hash, depart), attendreRecu(verificateur, hash, depart)]);
    return { hash, bloc: emetteur.bloc, delaiUniversite: emetteur.delai, delaiVerificateur: verif.delai };
  })());
  await pause(Number(values.pas));
}
const transactions = await Promise.all(envois);

let fin;
while ((fin = Number(await rpc(universite, "eth_blockNumber"))) < debut + Number(values.blocs)) await pause(2000);
const liste = await blocs(universite, Math.max(1, debut), fin); // l'horodatage du genesis vaut 0
const intervalles = liste.slice(1).map((b, i) => Number(b.timestamp) - Number(liste[i].timestamp));
// En Clique, l'en-tête ne contient pas l'adresse du signataire : clique.status() la retrouve sur les 64 derniers blocs.
const producteurs = {};
if (consensus === "pow") for (const b of liste.slice(1)) producteurs[b.miner] = (producteurs[b.miner] ?? 0) + 1;
else Object.assign(producteurs, JSON.parse(JSON.parse(console_(universite, "JSON.stringify(clique.status().sealerActivity)"))));

const oncles = (await Promise.all(liste.map((b) => rpc(universite, "eth_getUncleCountByBlockHash", [b.hash])))).reduce((s, n) => s + Number(n), 0);

const resultat = {
  consensus: RESEAUX[consensus].libelle,
  conditions: { ...conditions(), difficulteGenesis: consensus === "pow" ? 0x200000 : undefined, threadsMinage: consensus === "pow" ? 1 : undefined, periodeClique: consensus === "poa" ? 5 : undefined },
  tempsDeBloc: stats(intervalles),
  difficulte: stats(liste.map((b) => Number(b.difficulty))),
  delaiConfirmation: { universite: stats(transactions.map((t) => t.delaiUniversite)), verificateur: stats(transactions.map((t) => t.delaiVerificateur)) },
  cpu: Object.fromEntries(NOEUDS.map((n) => [n.nom, stats(echantillonsCpu.map((e) => e[n.nom]))])),
  fenetre: { premierBloc: Number(liste[0].number), dernierBloc: fin },
  producteurs,
  oncles,
  brut: { intervalles, transactions, cpu: echantillonsCpu },
};
enregistrer(`${values.nom}-${consensus}`, resultat);
enregistrerDat(`${values.nom}-${consensus}-intervalles`, ["bloc", "intervalle"], intervalles.map((v, i) => [Number(liste[i + 1].number), v]));
enregistrerDat(`${values.nom}-${consensus}-confirmations`, ["tx", "universite", "verificateur"], transactions.map((t, i) => [i + 1, t.delaiUniversite.toFixed(3), t.delaiVerificateur.toFixed(3)]));
console.log(resultat.consensus);
console.table({ "temps de bloc (s)": resultat.tempsDeBloc, "confirmation, université (s)": resultat.delaiConfirmation.universite, "confirmation, vérificateur (s)": resultat.delaiConfirmation.verificateur, ...Object.fromEntries(NOEUDS.map((n) => [`CPU ${n.nom} (%)`, resultat.cpu[n.nom]])) });
fournisseur(universite).destroy();
