// Preuve de synchronisation : interroge au même instant la console Geth de chaque nœud.
// Un bloc peut arriver pendant la lecture : on recommence tant que les trois têtes n'ont pas le même numéro.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NOEUDS, RESEAUX, consensusActif } from "./reseau.mjs";

const expressions = [
  "admin.peers.map(function(p){return p.network.remoteAddress+' '+p.caps.join(',')})",
  "eth.blockNumber",
  "eth.getBlock('latest').hash",
];
const script = expressions.map((e) => `console.log(JSON.stringify(${e}))`).join(";");
const lire = async (noeud) => {
  const { stdout } = await promisify(execFile)("docker", ["exec", noeud.conteneur, "geth", "attach", "--datadir", "/data", "--exec", script]);
  return stdout.trim().split("\n").slice(0, expressions.length);
};

let lectures;
do lectures = await Promise.all(NOEUDS.map(lire)); while (new Set(lectures.map((l) => l[1])).size > 1);

const consensus = consensusActif();
console.log(`\n  Réseau ${RESEAUX[consensus].libelle}, chainId ${RESEAUX[consensus].chainId}`);
NOEUDS.forEach((noeud, i) => {
  console.log(`\n=== ${noeud.nom} (${noeud.rpc}) ===`);
  expressions.forEach((e, j) => console.log(`> ${e}\n${lectures[i][j]}`));
});
const identique = new Set(lectures.map((l) => l[2])).size === 1;
console.log(`\nBloc ${lectures[0][1]} : hash ${identique ? "identique" : "DIFFÉRENT"} sur les trois nœuds`);
process.exitCode = identique ? 0 : 1;
