import { mkdirSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import os from "node:os";
import { NOEUDS, docker, rpc } from "../network/reseau.mjs";

const execFileAsync = promisify(execFile);

/** Moyenne, écart-type d'échantillon (n − 1) et bornes. */
export function stats(valeurs) {
  const n = valeurs.length;
  const moyenne = valeurs.reduce((s, v) => s + v, 0) / n;
  const ecartType = n > 1 ? Math.sqrt(valeurs.reduce((s, v) => s + (v - moyenne) ** 2, 0) / (n - 1)) : 0;
  const arrondi = (v) => Math.round(v * 1000) / 1000;
  return { n, moyenne: arrondi(moyenne), ecartType: arrondi(ecartType), min: arrondi(Math.min(...valeurs)), max: arrondi(Math.max(...valeurs)) };
}

/** Une mesure CPU par nœud (100 % = un cœur logique). */
export async function mesurerCpu() {
  const { stdout } = await execFileAsync("docker", ["stats", "--no-stream", "--format", "{{.Name}} {{.CPUPerc}}", ...NOEUDS.map((n) => n.conteneur)]);
  const parConteneur = Object.fromEntries(stdout.trim().split("\n").map((l) => l.trim().split(" ")));
  return Object.fromEntries(NOEUDS.map((n) => [n.nom, parseFloat(parConteneur[n.conteneur])]));
}

export async function blocs(noeud, debut, fin) {
  return Promise.all(Array.from({ length: fin - debut + 1 }, (_, i) => rpc(noeud, "eth_getBlockByNumber", ["0x" + (debut + i).toString(16), false])));
}

export const conditions = () => ({
  date: new Date().toISOString(),
  machine: os.cpus()[0].model.trim(),
  coeursLogiques: os.cpus().length,
  memoireGo: Math.round(os.totalmem() / 2 ** 30),
  systeme: `${os.type()} ${os.release()}, Docker ${docker("version", "--format", "{{.Server.Version}}")}`,
  geth: "1.11.6-stable",
});

export function enregistrer(nom, donnees) {
  const dossier = new URL("../resultats/", import.meta.url);
  mkdirSync(dossier, { recursive: true });
  writeFileSync(new URL(`${nom}.json`, dossier), JSON.stringify(donnees, null, 2) + "\n");
}
/** Fichier .dat lisible par pgfplots, pour que les graphiques du rapport partent des mesures brutes. */
export function enregistrerDat(nom, colonnes, lignes) {
  writeFileSync(new URL(`../resultats/${nom}.dat`, import.meta.url), [colonnes.join(" "), ...lignes.map((l) => l.join(" "))].join("\n") + "\n");
}
