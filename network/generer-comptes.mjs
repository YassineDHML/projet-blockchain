// Génère les comptes de test, les clés P2P et les deux fichiers genesis.
// À ne relancer que pour repartir de zéro : les adresses changent et les réseaux doivent être réinitialisés.
import { existsSync, writeFileSync } from "node:fs";
import { Wallet, encryptKeystoreJson, parseEther, toBeHex } from "ethers";

const dossier = new URL("./comptes/", import.meta.url);
const MOT_DE_PASSE = "diplomes-test";
const NOEUDS = ["universite", "ministere", "verificateur"];
const PERIODE_CLIQUE = 5;
const DIFFICULTE_POW = Number(process.env.DIFFICULTE_POW ?? 0x200000);

const fichier = (nom) => new URL(nom, dossier);
if (existsSync(fichier("comptes.json")) && !process.argv.includes("--force")) {
  console.error("Des comptes existent déjà (--force pour les remplacer).");
  process.exit(1);
}

const comptes = {};
for (const nom of ["admin", "issuer", "intrus", ...NOEUDS.map((n) => `mineur-${n}`)]) {
  const wallet = Wallet.createRandom();
  const keystore = await encryptKeystoreJson({ address: wallet.address, privateKey: wallet.privateKey }, MOT_DE_PASSE, { scrypt: { N: 4096, r: 8, p: 6 } });
  writeFileSync(fichier(`${nom}.json`), keystore);
  writeFileSync(fichier(`${nom}.adresse`), wallet.address.toLowerCase());
  comptes[nom] = wallet.address;
}
for (const noeud of NOEUDS) writeFileSync(fichier(`noeud-${noeud}.key`), Wallet.createRandom().privateKey.slice(2));
writeFileSync(fichier("mot-de-passe.txt"), MOT_DE_PASSE);
writeFileSync(fichier("comptes.json"), JSON.stringify(comptes, null, 2) + "\n");

const forks = Object.fromEntries(
  ["homestead", "eip150", "eip155", "eip158", "byzantium", "constantinople", "petersburg", "istanbul", "berlin", "london"]
    .map((f) => [`${f}Block`, 0]),
);
const alloc = Object.fromEntries(["admin", "issuer", "intrus"].map((n) => [comptes[n].slice(2), { balance: toBeHex(parseEther("1000")) }]));
const genesis = (consensus, contenu) =>
  writeFileSync(new URL(`./${consensus}/genesis.json`, import.meta.url), JSON.stringify({ ...contenu, gasLimit: toBeHex(30_000_000), alloc }, null, 2) + "\n");

genesis("pow", { config: { chainId: 42, ...forks, ethash: {} }, difficulty: toBeHex(DIFFICULTE_POW) });

const signataires = NOEUDS.map((n) => comptes[`mineur-${n}`].slice(2).toLowerCase()).sort();
genesis("poa", {
  config: { chainId: 43, ...forks, clique: { period: PERIODE_CLIQUE, epoch: 30000 } },
  difficulty: "0x1",
  // extradata Clique : 32 octets de vanité, adresses des signataires, 65 octets de signature vide
  extradata: "0x" + "00".repeat(32) + signataires.join("") + "00".repeat(65),
});
console.log(comptes);
