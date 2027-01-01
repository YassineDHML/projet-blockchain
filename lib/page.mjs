// Petites fonctions d'interface communes aux deux pages.
import { JsonRpcProvider } from "ethers";
import { ouvrirRegistre } from "./registre.mjs";

export const $ = (id) => document.getElementById(id);
export function element(balise, attributs = {}, ...enfants) {
  const e = document.createElement(balise);
  for (const [cle, valeur] of Object.entries(attributs)) cle in e ? (e[cle] = valeur) : e.setAttribute(cle, valeur);
  e.append(...enfants.filter(Boolean)); // un enfant conditionnel absent vaut false ou undefined
  return e;
}
export const dateHeure = (date) => date.toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });

/** Connexion au nœud de l'acteur et au contrat officiel de son réseau. */
export async function connecter() {
  const fournisseur = new JsonRpcProvider(document.body.dataset.rpc, undefined, { pollingInterval: 1000, cacheTimeout: -1 });
  const reponse = await fetch(document.body.dataset.rpc, { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' })
    .catch(() => { throw new Error(`Nœud injoignable (${document.body.dataset.rpc}). Le réseau est-il démarré ?`); });
  const chainId = Number((await reponse.json()).result);
  const json = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`Aucun contrat déployé sur le réseau ${chainId}.`); return r.json(); };
  const [deploiement, abi] = await Promise.all([json(`/deploiements/${chainId}.json`), json("/deploiements/abi.json")]);
  return { fournisseur, deploiement, abi, registre: ouvrirRegistre(deploiement, abi, fournisseur) };
}

const RESEAUX = { 42: "PoW (Ethash)", 43: "PoA (Clique)" };
const AGE_MAX = 60;
/** Affiche l'état du nœud et signale son isolement : il peut alors ignorer une révocation récente.
 *  Deux indices se complètent. En PoA, la chaîne d'un nœud isolé se fige aussitôt. En PoW, il continue de miner seul :
 *  seul le nombre de pairs le trahit, et Geth met une vingtaine de secondes ou plus à constater leur perte. */
export async function suivreNoeud({ fournisseur, deploiement }, cible) {
  const actualiser = async () => {
    try {
      const [bloc, pairs] = await Promise.all([fournisseur.getBlock("latest"), fournisseur.send("net_peerCount", []).then(Number)]);
      const age = Math.floor(Date.now() / 1000) - bloc.timestamp;
      cible.textContent = `Réseau ${RESEAUX[deploiement.chainId] ?? deploiement.chainId}, bloc ${bloc.number}`;
      const alerte = pairs === 0 ? "Ce nœud n'est relié à aucun autre" : age > AGE_MAX && `Dernier bloc reçu il y a ${age} s, ce nœud est peut-être isolé`;
      cible.className = alerte ? "etat retard" : "etat connecte";
      if (alerte) cible.textContent += `. ${alerte} : ses réponses peuvent être périmées.`;
    } catch { cible.textContent = "Nœud injoignable"; cible.className = "etat erreur"; }
  };
  await actualiser();
  setInterval(actualiser, 3000);
}
