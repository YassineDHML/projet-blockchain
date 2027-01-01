# Registre de diplômes sur blockchain privée

Projet TP du module Blockchain (GL5, INSAT, 2026-2027). Un diplôme PDF reste hors de la blockchain ;
seule son empreinte SHA-256, ou la racine de Merkle de sa promotion, est inscrite dans le contrat
`CertificateRegistry`, déployé sur un réseau Ethereum privé à trois nœuds.

## Prérequis et versions

| Outil | Version utilisée | Remarque |
|---|---|---|
| **Geth** | **1.11.6-stable** | image `ethereum/client-go:v1.11.6`, téléchargée automatiquement ; dernière série compatible à la fois avec Ethash et Clique |
| Docker | 29.6 (Docker Desktop) | 4 Go de mémoire disponibles, 2,2 Go de disque pour le DAG Ethash |
| Node.js | 24 (≥ 22) | |

```
npm install
```

## Réseau blockchain

Trois nœuds, un par acteur, à partir d'un genesis commun :

| Nœud | RPC HTTP (hôte) | P2P | Rôle PoW | Rôle PoA |
|---|---|---|---|---|
| Université | `127.0.0.1:8042` | 30303 | mineur, émetteur | signataire, émetteur |
| Ministère | `127.0.0.1:8043` | 30304 | mineur, administrateur du contrat | signataire, administrateur |
| Vérificateur | `127.0.0.1:8044` | 30305 | mineur, lecture | signataire, lecture |

| | PoW (Ethash) | PoA (Clique) |
|---|---|---|
| chainId / networkid | 42 | 43 |
| Genesis | `network/pow/genesis.json` | `network/poa/genesis.json` |
| Paramètre | difficulté initiale `0x200000`, 1 thread par nœud | période 5 s, epoch 30 000 |

Une seule configuration tourne à la fois : elles partagent les mêmes ports, et les mesures CPU ne se perturbent pas.

```
npm run net:pow        # démarre le réseau PoW (premier lancement : génération du DAG, 2 à 3 min)
npm run net:poa        # démarre le réseau PoA
npm run net:status     # tête de chaîne, pairs et transactions en attente de chaque nœud
npm run net:preuve     # admin.peers, eth.blockNumber et hash lus au même instant sur les trois nœuds
npm run net:down       # arrête le réseau actif en conservant la chaîne
node network/net.mjs reset pow   # efface la chaîne PoW
```

`net.mjs up` enchaîne : initialisation avec le genesis, démarrage (`network/start-node.sh`), puis connexion des
nœuds deux à deux avec `admin.addPeer`. Le fichier `static-nodes.json` n'est **pas** utilisable : Geth 1.11.6 le signale
comme obsolète et l'ignore.

Console Geth d'un nœud :

```
docker exec -it diplomes-universite geth attach --datadir /data
```

### Comptes de test

`network/comptes/` contient les keystores et clés P2P du réseau de démonstration, avec un mot de passe public.
**Ils ne protègent rien et ne doivent servir nulle part ailleurs.** Ils sont versionnés pour que l'environnement soit reproductible à l'identique.
Le compte émetteur (`issuer`) est volontairement distinct du compte qui produit les blocs (`mineur-universite`) :
Clique impose de déverrouiller ce dernier sur le nœud, et il ne doit donc détenir aucun droit dans le contrat.

## Smart contract

```
npm run compile        # Solidity 0.8.28, evmVersion "paris" (pas de PUSH0), OpenZeppelin 5.6.1
npm test               # tests sur le réseau local de Hardhat
npm run deploy:pow     # déploiement, réseau PoW démarré
npm run deploy:poa     # déploiement, réseau PoA démarré
```

Le déploiement est signé par le compte `admin` et envoyé au nœud Ministère. L'adresse est écrite dans
`deploiements/<chainId>.json`, relue ensuite par les scripts et l'application. Pour le rapport de gas :
`GAS=1 npx hardhat test` (bash) ou `$env:GAS=1; npx hardhat test` (PowerShell).

## Application

Un réseau doit être démarré et le contrat déployé. Dans deux terminaux :

```
npm run app:delivrance      # http://localhost:3001, nœud Université
npm run app:verification    # http://localhost:3002, nœud Vérificateur
```

Utiliser `localhost` et non `127.0.0.1` : chaque nœud n'accepte que l'origine de sa propre application (CORS).
Pour la délivrance, ouvrir `network/comptes/issuer.json` avec le mot de passe de `network/comptes/mot-de-passe.txt`.
Le compte `intrus.json` permet de montrer le refus d'un compte non autorisé.

Les mêmes opérations en ligne de commande :

```
node scripts/generer-diplomes.mjs 12 exemples/diplomes
node scripts/emettre.mjs individuel exemples/diplomes/diplome-001.pdf
node scripts/emettre.mjs lot exemples/diplomes --lot GL-2026-B
node scripts/emettre.mjs revoquer exemples/diplomes/diplome-002.pdf --motif "Erreur administrative" --preuve exemples/preuves/42/diplome-002.preuve.json
node scripts/verifier.mjs exemples/diplomes/diplome-003.pdf exemples/preuves/42/diplome-003.preuve.json
node scripts/merkle.mjs construire exemples/diplomes
node scripts/merkle.mjs verifier exemples/diplomes/diplome-003.pdf exemples/preuves/42/diplome-003.preuve.json
```

`exemples/preuves/42` et `43` correspondent aux contrats de `deploiements/`. Sur un réseau neuf, redéployer puis réémettre le lot
pour régénérer des preuves à la bonne adresse.

Test de bout en bout (Chrome installé, profil temporaire) : `npm run scenarios` déroule les scénarios 1 à 6 de l'énoncé.

## Mesures et tests de résilience

Le réseau à mesurer doit être démarré et le contrat déployé.

```
node experiences/consensus.mjs      # temps de bloc, délai de confirmation, CPU (en PoW : --pas 10000)
node experiences/gas.mjs            # 1, 10, 50 et 100 diplômes : individuel contre racine de Merkle
node experiences/resilience.mjs     # arrêt, déconnexion, partition, arrêt de signataires (Clique)
node experiences/resilience.mjs --tests 3   # un seul test
sh experiences/serie.sh pow         # les trois à la suite (pow ou poa)
node experiences/exporter-rapport.mjs       # met à jour les tableaux et graphiques du rapport
```

Les scripts de résilience coupent réellement les nœuds (`docker stop`, `docker network disconnect`) et les remettent en service.
S'ils sont interrompus en cours de route, `node network/net.mjs down pow` puis `up pow` rétablit le réseau.
Les données brutes sont dans `resultats/`, dont les journaux d'observation `resilience-pow.txt` et `resilience-poa.txt`.

| Scénario de l'énoncé | Commande |
|---|---|
| 1 à 6 | `npm run scenarios` |
| 7. Arrêt, redémarrage, resynchronisation | `node experiences/resilience.mjs --tests 1` |
| 8. Partition, reconnexion, réorganisation | `node experiences/resilience.mjs --tests 3` |
| Alerte de nœud isolé | `node outils/isolement-app.mjs` |

## Organisation du dépôt

| Dossier | Contenu |
|---|---|
| `network/` | genesis, comptes de test, docker-compose, scripts de démarrage et de connexion |
| `contracts/`, `test/`, `scripts/` | contrat Solidity, tests Hardhat, déploiement |
| `lib/` | empreintes, arbre de Merkle et vérification, partagés entre les scripts et l'application |
| `app/` | serveur statique et pages de délivrance et de vérification |
| `exemples/` | promotion fictive et fichiers de preuve |
| `deploiements/` | adresses des contrats et ABI |
| `experiences/`, `resultats/` | scripts de mesure et données brutes |
| `docs/` | note bibliographique et comptes rendus hebdomadaires |
| `rapport/` | rapport LaTeX, bibliographie et captures |
| `outils/` | scénarios dans le navigateur, capture de console (Windows) |

## Rapport

```
sh rapport/compiler.sh                                  # rapport/rapport.pdf
sh rapport/compiler.sh docs/note-bibliographique.tex    # note bibliographique
```

La compilation se fait dans un conteneur, sans installation de LaTeX. Le dossier `rapport/` se suffit à lui-même et s'importe aussi dans Overleaf.
Les noms des membres du groupe sont à compléter en tête de `rapport/rapport.tex`.
