// Émission et révocation depuis le nœud Université.
//   node scripts/emettre.mjs individuel <fichier.pdf...> [--promotion 2026]
//   node scripts/emettre.mjs lot <dossier> --lot GL-2026 [--promotion 2026] [--preuves dossier]
//   node scripts/emettre.mjs revoquer <fichier.pdf> --motif "..." [--preuve fichier.json]
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { construireArbre } from "../lib/merkle.mjs";
import { creerPreuve, expliquerErreur, idLot, lirePreuve } from "../lib/registre.mjs";
import { confirmer, deploiement, empreinteFichier, registreSigne, terminer } from "./commun.mjs";

const { values, positionals: [commande, ...cibles] } = parseArgs({
  allowPositionals: true,
  options: {
    promotion: { type: "string", default: "2026" }, lot: { type: "string" }, preuves: { type: "string", default: `exemples/preuves/${deploiement.chainId}` },
    preuve: { type: "string" }, motif: { type: "string" }, compte: { type: "string", default: "issuer" },
  },
});
const afficher = (libelle, recu) => console.log(`${libelle} : bloc ${recu.blockNumber}, gas ${recu.gasUsed}, ${recu.hash}`);

try {
  const registre = await registreSigne(values.compte);
  if (commande === "individuel" && cibles.length) {
    for (const fichier of cibles) {
      const empreinte = await empreinteFichier(fichier);
      afficher(`${basename(fichier)} (${empreinte})`, await confirmer(await registre.issueCertificate(empreinte, values.promotion)));
    }
  } else if (commande === "lot" && cibles.length === 1 && values.lot) {
    const fichiers = readdirSync(cibles[0]).filter((f) => f.endsWith(".pdf")).sort();
    const empreintes = await Promise.all(fichiers.map((f) => empreinteFichier(join(cibles[0], f))));
    const arbre = construireArbre(empreintes);
    console.log(`${fichiers.length} diplômes, racine ${arbre.racine}`);
    afficher(`Lot ${values.lot}`, await confirmer(await registre.issueBatch(idLot(values.lot), arbre.racine, values.promotion, arbre.taille)));
    mkdirSync(values.preuves, { recursive: true });
    fichiers.forEach((f, i) => writeFileSync(
      join(values.preuves, f.replace(/\.pdf$/, ".preuve.json")),
      JSON.stringify(creerPreuve({ lot: values.lot, empreinte: empreintes[i], arbre, deploiement }), null, 2) + "\n",
    ));
    console.log(`${fichiers.length} fichiers de preuve dans ${values.preuves}`);
  } else if (commande === "revoquer" && cibles.length === 1 && values.motif) {
    const empreinte = await empreinteFichier(cibles[0]);
    const preuve = values.preuve && lirePreuve(readFileSync(values.preuve, "utf8"));
    const tx = preuve ? registre.revokeBatchCertificate(empreinte, preuve.batchId, preuve.preuve, values.motif) : registre.revokeCertificate(empreinte, values.motif);
    afficher("Révocation", await confirmer(await tx));
  } else {
    console.error(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(0, 4).join("\n"));
    process.exitCode = 2;
  }
} catch (e) {
  console.error(expliquerErreur(e));
  process.exitCode = 1;
}
terminer();
