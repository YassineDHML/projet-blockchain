// Fonctions communes de pilotage du réseau : Docker, console Geth et état des nœuds.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { JsonRpcProvider } from "ethers";

export const RESEAUX = {
  pow: { chainId: 42, libelle: "PoW (Ethash)" },
  poa: { chainId: 43, libelle: "PoA (Clique)" },
};
export const NOEUDS = [
  { nom: "universite", conteneur: "diplomes-universite", ip: "172.42.0.11", rpc: "http://127.0.0.1:8042" },
  { nom: "ministere", conteneur: "diplomes-ministere", ip: "172.42.0.12", rpc: "http://127.0.0.1:8043" },
  { nom: "verificateur", conteneur: "diplomes-verificateur", ip: "172.42.0.13", rpc: "http://127.0.0.1:8044" },
];
export const pause = (ms) => new Promise((r) => setTimeout(r, ms));
export const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** Exécute une expression JavaScript dans la console Geth d'un nœud, via son socket IPC. */
export const console_ = (noeud, expression) =>
  docker("exec", noeud.conteneur, "geth", "attach", "--datadir", "/data", "--exec", expression);

const fournisseurs = new Map();
/** Client JSON-RPC d'un nœud, sans cache ni regroupement pour ne pas fausser les mesures. */
export function fournisseur(noeud) {
  if (!fournisseurs.has(noeud.nom))
    fournisseurs.set(noeud.nom, new JsonRpcProvider(noeud.rpc, undefined, { batchMaxCount: 1, cacheTimeout: -1, staticNetwork: false, polling: true, pollingInterval: 100 }));
  return fournisseurs.get(noeud.nom);
}
export async function rpc(noeud, methode, params = []) {
  const reponse = await fetch(noeud.rpc, {
    method: "POST",
    headers: { "content-type": "application/json", connection: "close" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: methode, params }),
    signal: AbortSignal.timeout(4000),
  });
  const { result, error } = await reponse.json();
  if (error) throw new Error(error.message);
  return result;
}

export async function attendreRpc(noeud, delaiMs = 60_000) {
  for (const fin = Date.now() + delaiMs; Date.now() < fin; await pause(300)) {
    try { return Number(await rpc(noeud, "eth_chainId")); } catch { /* nœud en cours de démarrage */ }
  }
  throw new Error(`${noeud.nom} ne répond pas sur ${noeud.rpc}`);
}

/** Relie tous les nœuds deux à deux avec admin.addPeer (maillage complet). */
export function connecter(noeuds = NOEUDS) {
  const enodes = new Map(noeuds.map((n) => [n.nom, JSON.parse(console_(n, "admin.nodeInfo.enode"))]));
  for (const a of noeuds)
    console_(a, noeuds.filter((b) => b !== a).map((b) => `admin.addPeer(${JSON.stringify(enodes.get(b.nom))})`).join(" && "));
  return enodes;
}
export async function attendrePairs(nombre = NOEUDS.length - 1, noeuds = NOEUDS, delaiMs = 90_000) {
  for (const fin = Date.now() + delaiMs; Date.now() < fin; await pause(500)) {
    const pairs = await Promise.all(noeuds.map((n) => rpc(n, "net_peerCount").then(Number).catch(() => -1)));
    if (pairs.every((p) => p >= nombre)) return pairs;
  }
  throw new Error("Connexion des pairs incomplète");
}

/** Tête de chaîne d'un nœud. Les transactions en attente sont lues dans txpool, accessible seulement par IPC. */
export async function tete(noeud) {
  try {
    const [bloc, pairs] = await Promise.all([rpc(noeud, "eth_getBlockByNumber", ["latest", false]), rpc(noeud, "net_peerCount")]);
    return { noeud: noeud.nom, numero: Number(bloc.number), difficulteTotale: Number(bloc.totalDifficulty), pairs: Number(pairs), txEnAttente: Number(console_(noeud, "txpool.status.pending")), hash: bloc.hash };
  } catch (erreur) {
    // Seul un conteneur réellement arrêté est noté comme tel ; un RPC muet reste une erreur.
    if (docker("inspect", "-f", "{{.State.Running}}", noeud.conteneur) === "true") throw erreur;
    return { noeud: noeud.nom, arrete: true };
  }
}
/** Compare le même numéro de bloc sur tous les nœuds : la tête peut différer d'un bloc pendant la propagation. */
export async function blocCommun(noeuds = NOEUDS) {
  const numeros = await Promise.all(noeuds.map((n) => rpc(n, "eth_blockNumber").then(Number)));
  const numero = Math.min(...numeros);
  const hashs = await Promise.all(noeuds.map((n) => rpc(n, "eth_getBlockByNumber", ["0x" + numero.toString(16), false]).then((b) => b.hash)));
  return { numero, hashs, identique: new Set(hashs).size === 1 };
}

/** Journaux d'un nœud depuis une date. Geth écrit sur la sortie d'erreur. */
export function journaux(noeud, depuis) {
  const r = spawnSync("docker", ["logs", "--since", depuis.toISOString(), noeud.conteneur], { encoding: "utf8", maxBuffer: 2 ** 27 });
  return r.stdout + r.stderr;
}
/** Réorganisations signalées par Geth : blocs abandonnés (drop) et blocs adoptés (add). */
export const reorganisations = (noeud, depuis) =>
  [...journaux(noeud, depuis).matchAll(/Chain reorg detected\s+number=(\S+).*?drop=(\d+).*?add=(\d+)/g)]
    .map(([, ancetre, abandonnes, adoptes]) => ({ noeud: noeud.nom, ancetre: Number(ancetre.replaceAll(",", "")), abandonnes: Number(abandonnes), adoptes: Number(adoptes) }));

export function consensusActif() {
  try {
    const env = docker("inspect", "-f", "{{range .Config.Env}}{{println .}}{{end}}", NOEUDS[0].conteneur);
    return env.match(/^CONSENSUS=(\w+)$/m)?.[1];
  } catch { return undefined; }
}

export const comptes = JSON.parse(readFileSync(new URL("./comptes/comptes.json", import.meta.url), "utf8"));
export const MOT_DE_PASSE = readFileSync(new URL("./comptes/mot-de-passe.txt", import.meta.url), "utf8").trim();
export const keystore = (nom) => readFileSync(new URL(`./comptes/${nom}.json`, import.meta.url), "utf8");
