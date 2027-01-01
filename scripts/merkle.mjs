// Construction et vérification d'arbres de Merkle, hors ligne.
//   node scripts/merkle.mjs construire <dossier de PDF>
//   node scripts/merkle.mjs verifier <fichier.pdf> <fichier.preuve.json>
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { construireArbre, feuille, hacherPaire } from "../lib/merkle.mjs";
import { empreinteSha256, lirePreuve } from "../lib/registre.mjs";

const [commande, cible, fichierPreuve] = process.argv.slice(2);
if (commande === "construire" && cible) {
  const fichiers = readdirSync(cible).filter((f) => f.endsWith(".pdf")).sort();
  const empreintes = await Promise.all(fichiers.map((f) => empreinteSha256(readFileSync(join(cible, f)))));
  const arbre = construireArbre(empreintes);
  fichiers.forEach((f, i) => console.log(`${f}  ${empreintes[i]}  preuve de ${arbre.preuve(empreintes[i]).length} hashs`));
  console.log(`racine : ${arbre.racine}`);
} else if (commande === "verifier" && cible && fichierPreuve) {
  const empreinte = await empreinteSha256(readFileSync(cible));
  const { preuve, racine } = lirePreuve(readFileSync(fichierPreuve, "utf8"));
  let noeud = feuille(empreinte);
  console.log(`empreinte ${empreinte}\nfeuille   ${noeud}`);
  for (const frere of preuve) console.log(`  + ${frere}\n  = ${(noeud = hacherPaire(noeud, frere))}`);
  const valide = noeud === racine.toLowerCase();
  console.log(`racine    ${racine}\n${valide ? "Preuve cohérente" : "Preuve INCORRECTE"} (contrôle local : seule la racine lue dans le contrat fait foi)`);
  process.exitCode = valide ? 0 : 1;
} else {
  console.error("Usage : node scripts/merkle.mjs construire <dossier> | verifier <pdf> <preuve.json>");
  process.exitCode = 2;
}
