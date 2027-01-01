// Accès au registre depuis la ligne de commande, sur le réseau actif.
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { Wallet } from "ethers";
import { MOT_DE_PASSE, NOEUDS, RESEAUX, consensusActif, fournisseur, keystore, pause } from "../network/reseau.mjs";
import { empreinteSha256, ouvrirRegistre } from "../lib/registre.mjs";

export const [universite, ministere, verificateur] = NOEUDS;
export const consensus = consensusActif();
if (!consensus) throw new Error("Aucun réseau actif : lancez npm run net:pow ou npm run net:poa");
const lire = (chemin) => JSON.parse(readFileSync(new URL(chemin, import.meta.url), "utf8"));
export const deploiement = lire(`../deploiements/${RESEAUX[consensus].chainId}.json`);
export const abi = lire("../deploiements/abi.json");

/** Registre signé par un compte de test, connecté au nœud Université. */
export async function registreSigne(compte = "issuer", noeud = universite) {
  const wallet = await Wallet.fromEncryptedJson(keystore(compte), MOT_DE_PASSE);
  return ouvrirRegistre(deploiement, abi, wallet.connect(fournisseur(noeud)));
}
/** Registre en lecture seule, sans compte, sur le nœud Vérificateur. */
export const registreLecture = (noeud = verificateur) => ouvrirRegistre(deploiement, abi, fournisseur(noeud));
export const empreinteFichier = async (chemin) => empreinteSha256(await readFile(chemin));

/** Attend qu'une transaction soit incluse, puis visible depuis un autre nœud. */
export async function confirmer(transaction, noeud = verificateur) {
  const recu = await transaction.wait();
  while (!(await fournisseur(noeud).getTransactionReceipt(recu.hash))) await pause(200);
  return recu;
}
export const terminer = () => NOEUDS.forEach((n) => fournisseur(n).destroy());
