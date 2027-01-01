# Semaine 1 : réseau blockchain

## Livrables

- Réseau PoW à trois nœuds : `network/pow/genesis.json`, `npm run net:pow`
- Réseau PoA Clique à trois nœuds : `network/poa/genesis.json`, `npm run net:poa`
- Preuves de synchronisation : `rapport/captures/{pow,poa}-synchro.png` et `{pow,poa}-admin-peers.png`
- Note bibliographique : `docs/note-bibliographique.pdf`

## Premières mesures

Machine : AMD Ryzen 5 7535HS, 12 threads, 31 Go ; Windows 10, Docker 29.6.1 ; Geth 1.11.6.
PoW : difficulté du genesis `0x200000`, 1 thread de minage par nœud. Clique : période 5 s.
CPU : 100 % = un cœur logique. Données brutes : `resultats/semaine-1-*.json`.

| Mesure (moyenne ± écart-type) | PoW | PoA Clique |
|---|---|---|
| Temps entre deux blocs (s) | 9,39 ± 9,87 (n = 23) | 5,00 ± 0,00 (n = 40) |
| Confirmation d'une transaction (s) | 5,35 ± 2,85 (n = 15) | 3,90 ± 1,47 (n = 15) |
| CPU Université (%) | 100,0 ± 1,3 | 2,5 ± 1,1 |
| CPU Ministère (%) | 98,7 ± 1,4 | 0,2 ± 0,2 |
| CPU Vérificateur (%) | 100,1 ± 1,5 | 2,4 ± 1,0 |

- La moyenne PoW est gonflée par les premiers blocs (jusqu'à 39 s), minés pendant le chargement du DAG en mémoire.
  À reprendre en semaine 4 sur une chaîne plus longue.
- En PoA, la charge de l'Université et du Vérificateur vient surtout de nos propres requêtes de mesure ;
  le Ministère, que le script n'interroge pas, reste à 0,2 %.

## Observations

- **`static-nodes.json` est ignoré par Geth 1.11.6** (« deprecated and ignored »). La connexion passe donc par `admin.addPeer`.
- **Fork au démarrage de Clique.** Chaque signataire scelle son propre bloc 1 avant que les pairs ne soient connectés.
  La capture `poa-fork-demarrage.png` montre deux hashs différents au bloc 2 ; les journaux du Ministère signalent
  ensuite deux réorganisations, puis les trois chaînes convergent.
