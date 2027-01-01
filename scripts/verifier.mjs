// Vérification depuis le nœud Vérificateur, sans compte ni transaction : node scripts/verifier.mjs <pdf> [preuve.json]
import { readFileSync } from "node:fs";
import { lirePreuve, verifierDiplome } from "../lib/registre.mjs";
import { deploiement, empreinteFichier, registreLecture, terminer } from "./commun.mjs";

const [pdf, fichierPreuve] = process.argv.slice(2);
const preuve = fichierPreuve && lirePreuve(readFileSync(fichierPreuve, "utf8"));
const r = await verifierDiplome({ registre: registreLecture(), deploiement, empreinte: await empreinteFichier(pdf), preuve });
console.log(r.statut.toUpperCase());
console.log(r);
process.exitCode = r.statut === "valide" ? 0 : 1;
terminer();
