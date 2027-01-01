// Arbre de Merkle des diplômes, commun aux scripts Node.js et à l'application web.
// Convention (identique à CertificateRegistry.sol et à MerkleProof d'OpenZeppelin) :
//   feuille = keccak256(keccak256(empreinte SHA-256)) ; nœud = keccak256(min ‖ max), paires triées.
import { concat, keccak256 } from "ethers";

export const feuille = (empreinte) => keccak256(keccak256(empreinte));
// Les hashs sont en hexadécimal minuscule de longueur fixe : l'ordre des chaînes est celui des octets.
export const hacherPaire = (a, b) => keccak256(a < b ? concat([a, b]) : concat([b, a]));

/**
 * Construit l'arbre dans un tableau : la racine est en 0, les enfants de i en 2i+1 et 2i+2.
 * Les feuilles sont triées : la racine ne dépend pas de l'ordre de sélection des fichiers.
 */
export function construireArbre(empreintes) {
  if (empreintes.length === 0) throw new Error("Un lot doit contenir au moins un diplôme");
  const normalisees = empreintes.map((e) => e.toLowerCase());
  if (new Set(normalisees).size !== normalisees.length) throw new Error("Le même diplôme figure deux fois dans le lot");

  const feuilles = normalisees.map(feuille).sort();
  const arbre = new Array(2 * feuilles.length - 1);
  feuilles.forEach((f, i) => { arbre[arbre.length - 1 - i] = f; });
  for (let i = feuilles.length - 2; i >= 0; i--) arbre[i] = hacherPaire(arbre[2 * i + 1], arbre[2 * i + 2]);

  return {
    racine: arbre[0],
    taille: feuilles.length,
    /** Hashs frères, de la feuille vers la racine. */
    preuve(empreinte) {
      let i = arbre.lastIndexOf(feuille(empreinte.toLowerCase()));
      if (i < feuilles.length - 1) throw new Error("Ce diplôme ne fait pas partie du lot");
      const freres = [];
      for (; i > 0; i = (i - 1) >> 1) freres.push(arbre[i % 2 ? i + 1 : i - 1]);
      return freres;
    },
  };
}

/** Recalcule la racine à partir d'une empreinte et de sa preuve. */
export const racineDepuisPreuve = (empreinte, preuve) => preuve.reduce(hacherPaire, feuille(empreinte.toLowerCase()));
export const verifierPreuve = (empreinte, preuve, racine) => racineDepuisPreuve(empreinte, preuve) === racine.toLowerCase();
