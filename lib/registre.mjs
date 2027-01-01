// Logique métier commune aux scripts Node.js et aux deux pages web.
import { Contract, Interface, decodeBytes32String, encodeBytes32String, isAddress } from "ethers";

export const ouvrirRegistre = (deploiement, abi, executeur) => new Contract(deploiement.adresse, abi, executeur);

/** Empreinte SHA-256 d'un fichier, calculée localement (WebCrypto, navigateur et Node.js). */
export async function empreinteSha256(octets) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", octets));
  return "0x" + Array.from(hash, (o) => o.toString(16).padStart(2, "0")).join("");
}
export const estPdf = (octets) => new TextDecoder("latin1").decode(octets.slice(0, 5)) === "%PDF-";

/** Identifiant de lot lisible (31 caractères au plus) vers bytes32. */
export const idLot = (nom) => encodeBytes32String(nom);

/** Fichier de preuve remis au diplômé. Il ne contient aucune donnée personnelle, pas même le nom du fichier PDF. */
export const creerPreuve = ({ lot, empreinte, arbre, deploiement }) => ({
  format: "preuve-diplome/1",
  lot,
  batchId: idLot(lot),
  empreinte,
  preuve: arbre.preuve(empreinte),
  racine: arbre.racine,
  contrat: deploiement.adresse,
  chainId: deploiement.chainId,
});

const estHash = (v) => typeof v === "string" && /^0x[0-9a-f]{64}$/i.test(v);
/** Lit un fichier de preuve fourni par un tiers : toute structure inattendue est refusée. */
export function lirePreuve(texte) {
  let p;
  try { p = JSON.parse(texte); } catch { throw new Error("Le fichier de preuve n'est pas un JSON valide"); }
  const correct = p && estHash(p.batchId) && estHash(p.empreinte) && estHash(p.racine) && isAddress(p.contrat)
    && Number.isInteger(p.chainId) && Array.isArray(p.preuve) && p.preuve.length <= 64 && p.preuve.every(estHash);
  if (!correct) throw new Error("Le fichier de preuve est incomplet ou mal formé");
  return p;
}

const STATUTS = ["inconnu", "valide", "revoque"];

/**
 * Vérifie un diplôme par appels en lecture (eth_call), tous évalués sur le même bloc.
 * L'adresse du contrat vient de la configuration du vérificateur, jamais du fichier de preuve :
 * un faussaire pourrait sinon désigner son propre contrat.
 */
export async function verifierDiplome({ registre, deploiement, empreinte, preuve, blockTag = "latest" }) {
  const options = { blockTag };
  let mode = "individuel";
  let r = await registre.verifyCertificate(empreinte, options);
  let raison;

  if (r.status === 0n && preuve) {
    mode = "lot";
    if (preuve.chainId !== deploiement.chainId) raison = `La preuve concerne un autre réseau (chainId ${preuve.chainId}).`;
    else if (preuve.contrat.toLowerCase() !== deploiement.adresse.toLowerCase()) raison = "La preuve désigne un autre contrat que le registre officiel.";
    else {
      r = await registre.verifyBatchCertificate(empreinte, preuve.batchId, preuve.preuve, options);
      if (r.status === 0n) raison = preuve.empreinte.toLowerCase() !== empreinte
        ? "Le PDF ne correspond pas à ce fichier de preuve : il a été modifié, ou la preuve est celle d'un autre diplôme."
        : "La preuve de Merkle ne mène pas à la racine enregistrée pour ce lot.";
    }
  } else if (r.status === 0n) {
    raison = "Aucun diplôme émis individuellement ne porte cette empreinte. Si le diplôme a été émis avec une promotion, joignez son fichier de preuve.";
  }

  const resultat = { statut: STATUTS[Number(r.status)], mode, empreinte, raison };
  if (r.status === 0n) return resultat;

  Object.assign(resultat, { emetteur: r.issuer, emisLe: new Date(Number(r.issuedAt) * 1000), promotion: Number(r.promotion) });
  if (mode === "lot") resultat.lot = nomLot(preuve.batchId);
  resultat.emetteurActif = await registre.hasRole(await registre.ISSUER_ROLE(options), r.issuer, options);
  if (resultat.statut === "revoque") {
    const v = await registre.getRevocation(empreinte, options);
    resultat.revocation = { motif: v.reason, le: new Date(Number(v.revokedAt) * 1000), par: v.revokedBy };
  }
  return resultat;
}
export function nomLot(batchId) { try { return decodeBytes32String(batchId); } catch { return batchId; } }

const ERREURS = {
  "AccessControlUnauthorizedAccount(address,bytes32)": "ce compte n'a pas le rôle requis",
  "AlreadyIssued(bytes32)": "ce diplôme a déjà été émis",
  "BatchAlreadyIssued(bytes32)": "cet identifiant de lot est déjà utilisé",
  "UnknownCertificate(bytes32)": "ce diplôme ne figure pas dans le registre",
  "AlreadyRevoked(bytes32)": "ce diplôme est déjà révoqué",
  "EmptyReason()": "le motif de révocation est obligatoire",
};
const interfaceErreurs = new Interface(Object.keys(ERREURS).map((signature) => `error ${signature}`));
/** Message lisible pour une erreur du contrat ou du nœud. */
export function expliquerErreur(erreur) {
  const decodee = erreur?.data && interfaceErreurs.parseError(erreur.data);
  if (decodee) return `Rejeté par le contrat (${decodee.name}) : ${ERREURS[decodee.signature]}.`;
  if (erreur?.code === "INSUFFICIENT_FUNDS") return "Ce compte n'a pas de quoi payer le gas.";
  if (erreur?.code === "INVALID_ARGUMENT" && /password/i.test(erreur.message)) return "Mot de passe incorrect.";
  return erreur?.shortMessage ?? erreur?.message ?? String(erreur);
}
