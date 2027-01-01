require("@nomicfoundation/hardhat-toolbox");
const { readFileSync } = require("node:fs");
const { Wallet } = require("ethers");

// Pas de question interactive sur la télémétrie : aucun envoi n'a lieu sans consentement explicite.
process.env.HARDHAT_DISABLE_TELEMETRY_PROMPT ??= "true";

/** Clé privée d'un compte de test, déchiffrée à la demande depuis son keystore. */
const cle = (nom) =>
  Wallet.fromEncryptedJsonSync(
    readFileSync(`${__dirname}/network/comptes/${nom}.json`, "utf8"),
    readFileSync(`${__dirname}/network/comptes/mot-de-passe.txt`, "utf8").trim(),
  ).privateKey;
// Les keystores ne sont déchiffrés que pour un réseau privé : les tests locaux n'en ont pas besoin.
const reseauPrive = [process.env.HARDHAT_NETWORK, ...process.argv].some((a) => ["pow", "poa"].includes(a));
const accounts = reseauPrive ? [cle("admin")] : [];

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.28",
    settings: {
      // Les deux réseaux s'arrêtent au fork London : sans ce réglage, le compilateur émettrait PUSH0 (Shanghai).
      evmVersion: "paris",
      optimizer: { enabled: true, runs: 200 },
    },
  },
  networks: {
    // Même port pour les deux réseaux ; Hardhat refuse de déployer si le chainId du nœud ne correspond pas.
    pow: { url: "http://127.0.0.1:8043", chainId: 42, accounts },
    poa: { url: "http://127.0.0.1:8043", chainId: 43, accounts },
  },
  gasReporter: { enabled: process.env.GAS === "1", offline: true, noColors: true, outputFile: process.env.GAS_FICHIER },
};
