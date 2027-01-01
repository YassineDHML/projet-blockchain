// Pilotage du réseau : node network/net.mjs <up|connecter|status|down|reset> [pow|poa]
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { NOEUDS, RESEAUX, attendrePairs, attendreRpc, blocCommun, connecter, consensusActif, docker, tete } from "./reseau.mjs";

const [commande, argument] = process.argv.slice(2);
const consensus = argument ?? consensusActif();
const IMAGE = "ethereum/client-go:v1.11.6";

function compose(...args) {
  const r = spawnSync("docker", ["compose", "-p", `diplomes-${consensus}`, "-f", fileURLToPath(new URL("./docker-compose.yml", import.meta.url)), ...args], {
    stdio: "inherit",
    env: { ...process.env, CONSENSUS: consensus, CHAIN_ID: String(RESEAUX[consensus].chainId) },
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

/** Les DAG Ethash (1 Go chacun) sont générés une seule fois, dans un volume partagé entre les trois nœuds.
 *  Geth précalcule toujours l'époque suivante : la préparer ici évite qu'elle ne fausse les mesures CPU. */
function preparerDag() {
  docker("volume", "create", "diplomes-dag");
  const presents = docker("run", "--rm", "--entrypoint", "ls", "-v", "diplomes-dag:/dag", IMAGE, "/dag").split("\n").filter((f) => f.startsWith("full-")).length;
  for (let epoque = presents; epoque < 2; epoque++) {
    console.log(`Génération du DAG Ethash, époque ${epoque} (une à deux minutes)…`);
    docker("run", "--rm", "-v", "diplomes-dag:/dag", IMAGE, "makedag", String(epoque * 30000), "/dag");
  }
}

async function status() {
  console.log(`Réseau ${RESEAUX[consensus].libelle}, chainId ${RESEAUX[consensus].chainId}`);
  const tetes = await Promise.all(NOEUDS.map(tete));
  console.table(tetes.map(({ hash, arrete, ...t }) => (arrete ? { noeud: t.noeud, hash: "nœud arrêté" } : { ...t, hash: hash.slice(0, 18) })));
  const actifs = NOEUDS.filter((_, i) => !tetes[i].arrete);
  const { numero, hashs, identique } = await blocCommun(actifs);
  console.log(identique ? `Bloc ${numero} identique sur ${actifs.length} nœuds : ${hashs[0]}` : `Bloc ${numero} DIFFÉRENT selon les nœuds :\n  ${hashs.map((h, i) => `${actifs[i].nom} ${h}`).join("\n  ")}`);
}

if (!consensus || !RESEAUX[consensus]) {
  console.error("Usage : node network/net.mjs <up|connecter|status|down|reset> <pow|poa>");
  process.exit(1);
}
switch (commande) {
  case "up": {
    const actif = consensusActif();
    if (actif && actif !== consensus) throw new Error(`Le réseau ${actif} est actif : arrêtez-le d'abord (node network/net.mjs down ${actif}).`);
    if (consensus === "pow") preparerDag(); else docker("volume", "create", "diplomes-dag");
    compose("up", "-d");
    await Promise.all(NOEUDS.map((n) => attendreRpc(n)));
    for (const [nom, enode] of connecter()) console.log(`${nom} : ${enode}`);
    await attendrePairs();
    await status();
    break;
  }
  case "connecter": connecter(); await attendrePairs(); await status(); break;
  case "status": await status(); break;
  case "down": compose("down"); break;
  case "reset": compose("down", "-v"); break; // supprime les chaînes de ce réseau, pas le DAG (volume externe)
  default: console.error(`Commande inconnue : ${commande}`); process.exit(1);
}
