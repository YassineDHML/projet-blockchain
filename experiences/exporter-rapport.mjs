// Prépare rapport/donnees/ à partir de resultats/ : données des graphiques et lignes des tableaux.
// Les chiffres du rapport viennent ainsi directement des mesures. À relancer après chaque série.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const source = new URL("../resultats/", import.meta.url);
const cible = new URL("../rapport/donnees/", import.meta.url);
mkdirSync(cible, { recursive: true });
const lire = (nom) => JSON.parse(readFileSync(new URL(`${nom}.json`, source), "utf8"));
const nombre = (v, decimales) => v.toFixed(decimales).replace(".", "{,}").replace(/\B(?=(\d{3})+(?!\d))/g, "\\,");
const entier = (v) => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, "\\,");
const ms = (s, d = 2) => `$${nombre(s.moyenne, d)} \\pm ${nombre(s.ecartType, d)}$`;
const ecrire = (nom, lignes) => writeFileSync(new URL(nom, cible), lignes.join("\n") + "\n");
// \bottomrule fait partie du fichier : LaTeX la refuse juste après un \input.
const tableau = (nom, lignes) => ecrire(nom, [...lignes, "\\bottomrule"]);

const pow = lire("consensus-pow"), poa = lire("consensus-poa");
const ligne = (titre, choisir, d) => `${titre} & ${ms(choisir(pow), d)} & ${choisir(pow).n} & ${ms(choisir(poa), d)} & ${choisir(poa).n} \\\\`;
const etendue = (titre, choisir) => `${titre} & ${nombre(choisir(pow).min, 1)} -- ${nombre(choisir(pow).max, 1)} & & ${nombre(choisir(poa).min, 1)} -- ${nombre(choisir(poa).max, 1)} & \\\\`;
tableau("tableau-consensus.tex", [
  ligne("Temps de bloc (s)", (r) => r.tempsDeBloc),
  etendue("\\quad minimum -- maximum", (r) => r.tempsDeBloc),
  ligne("Confirmation, nœud Université (s)", (r) => r.delaiConfirmation.universite),
  etendue("\\quad minimum -- maximum", (r) => r.delaiConfirmation.universite),
  ligne("Confirmation, nœud Vérificateur (s)", (r) => r.delaiConfirmation.verificateur),
  "\\addlinespace",
  ligne("CPU Université (\\%)", (r) => r.cpu.universite, 1),
  ligne("CPU Ministère (\\%)", (r) => r.cpu.ministere, 1),
  ligne("CPU Vérificateur (\\%)", (r) => r.cpu.verificateur, 1),
]);

const gas = { pow: lire("gas-pow"), poa: lire("gas-poa") };
tableau("tableau-gas.tex", gas.poa.mesures.map((m, i) => {
  const p = gas.pow.mesures[i];
  return `${m.n} & ${entier(m.individuel.gas)} & ${entier(m.lot.gas)} & ${nombre(m.individuel.gas / m.lot.gas, 1)} & ${nombre(p.individuel.duree, 1)} / ${nombre(m.individuel.duree, 1)} & ${nombre(p.lot.duree, 1)} / ${nombre(m.lot.duree, 1)} & ${m.lot.hashsParPreuve} \\\\`;
}));
// Le coût doit être le même sur les deux réseaux, aux octets nuls des empreintes près.
for (const [i, m] of gas.poa.mesures.entries()) {
  const ecart = Math.abs(m.individuel.gas / gas.pow.mesures[i].individuel.gas - 1);
  if (ecart > 0.001) throw new Error(`Gas différent entre PoW et PoA pour N=${m.n}`);
}
for (const f of ["consensus-pow-intervalles", "consensus-poa-intervalles", "gas-poa"]) {
  const [entete, ...lignes] = readFileSync(new URL(`${f}.dat`, source), "utf8").trim().split("\n");
  // Rang dans la série plutôt que numéro de bloc, pour superposer les deux réseaux.
  ecrire(`${f}.dat`, f.startsWith("gas") ? [entete, ...lignes] : ["rang intervalle", ...lignes.map((l, i) => `${i + 1} ${l.split(" ")[1]}`)]);
}
console.log("rapport/donnees/ mis à jour");
