// Gas consommé : N émissions individuelles contre une racine de Merkle, pour plusieurs tailles de promotion.
//   node experiences/gas.mjs [--tailles 1,10,50,100]
// Les empreintes sont aléatoires : le gas ne dépend pas du contenu du PDF.
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { construireArbre } from "../lib/merkle.mjs";
import { idLot } from "../lib/registre.mjs";
import { consensus, registreSigne, terminer } from "../scripts/commun.mjs";
import { conditions, enregistrer, enregistrerDat, stats } from "./outils.mjs";

const { values } = parseArgs({ options: { tailles: { type: "string", default: "1,10,50,100" } } });
const registre = await registreSigne();
let nonce = await registre.runner.getNonce("pending");
const secondes = (debut) => Math.round((performance.now() - debut) / 100) / 10;

const mesures = [];
for (const n of values.tailles.split(",").map(Number)) {
  const empreintes = Array.from({ length: n }, () => "0x" + randomBytes(32).toString("hex"));
  let debut = performance.now();
  const transactions = [];
  for (const e of empreintes) transactions.push(await registre.issueCertificate(e, 2026, { nonce: nonce++, gasLimit: 100_000 }));
  const recus = await Promise.all(transactions.map((t) => t.wait()));
  const individuel = { gas: recus.reduce((s, r) => s + Number(r.gasUsed), 0), parTransaction: stats(recus.map((r) => Number(r.gasUsed))), duree: secondes(debut), blocs: new Set(recus.map((r) => r.blockNumber)).size };

  debut = performance.now();
  const arbre = construireArbre(empreintes);
  const recu = await (await registre.issueBatch(idLot(`GAS-${n}-${randomBytes(4).toString("hex")}`), arbre.racine, 2026, n, { nonce: nonce++ })).wait();
  const lot = { gas: Number(recu.gasUsed), duree: secondes(debut), hashsParPreuve: Math.max(...empreintes.map((e) => arbre.preuve(e).length)) };
  mesures.push({ n, individuel, lot, rapport: Math.round((individuel.gas / lot.gas) * 10) / 10 });
  console.log(`N=${n} : ${individuel.gas} gas en ${n} transactions (${individuel.duree} s), lot ${lot.gas} gas (${lot.duree} s)`);
}
enregistrer(`gas-${consensus}`, { consensus, conditions: conditions(), mesures });
enregistrerDat(`gas-${consensus}`, ["n", "individuel", "lot"], mesures.map((m) => [m.n, m.individuel.gas, m.lot.gas]));
terminer();
