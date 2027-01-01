# Semaine 2 : smart contract

## Livrables

- Contrat commenté : `contracts/CertificateRegistry.sol`
- Tests : `test/CertificateRegistry.test.js`, 19 tests dont les huit cas de l'énoncé (numérotés 1 à 8)
- Script de déploiement : `scripts/deployer.js`
- Rapport d'exécution : `rapport/captures/tests-hardhat.png`, gas dans `resultats/gas-reporter.txt`

## Adresses déployées

| Réseau | chainId | Adresse |
|---|---|---|
| PoW | 42 | `0xB5fc96357bB83599c2eaf18b165DFA1BFE6d7A3f` |
| PoA Clique | 43 | `0x188C17BABEE3139DB78d09873a02bd825A76447f` |

Déploiement : 1 212 006 gas sur chaque réseau.

## Premières mesures de gas (hardhat-gas-reporter)

| Fonction | Gas moyen |
|---|---|
| `issueCertificate` | 49 037 |
| `issueBatch` (quelle que soit la taille du lot) | 94 613 |
| `revokeCertificate` | 75 592 |
| `revokeBatchCertificate` (lot de 10) | 79 107 |

## Choix de conception

- **Feuille = keccak256(keccak256(SHA-256))**, paires triées. Le code de l'application (`lib/merkle.mjs`) est testé
  contre la bibliothèque `@openzeppelin/merkle-tree` pour des lots de 1 à 33 diplômes.
- **L'identifiant du lot est choisi par l'émetteur**, pas attribué par un compteur : un fichier de preuve reste valable
  même si une réorganisation change l'ordre des transactions.
- **Révoquer un diplôme d'un lot exige sa preuve de Merkle** : on ne peut pas révoquer une empreinte étrangère au registre.
- **ADMIN et ISSUER sont séparés** : l'administrateur ne peut pas émettre, l'émetteur ne peut pas accorder de rôle.

## Contrainte PUSH0

Un appel contenant `PUSH0` est refusé par les deux réseaux (`invalid opcode: PUSH0`). Un test vérifie que
le bytecode compilé pour `paris` n'en contient pas.
