# Semaine 4 : expérimentations, sécurité et rapport

## Livrables

- Mesures du consensus et du gas : `experiences/consensus.mjs`, `experiences/gas.mjs`
- Tests de résilience : `experiences/resilience.mjs`, journaux d'observation `resultats/resilience-{pow,poa}.txt`
- Alerte de nœud isolé dans les deux pages, contrôlée par `outils/isolement-app.mjs` : elle apparaît 32 s après la coupure en PoW, 30 s en PoA
- Rapport de faisabilité, analyse STRIDE comprise : `rapport/rapport.pdf`

## Résultats

| Mesure (moyenne ± écart-type) | PoW | PoA Clique |
|---|---|---|
| Temps entre deux blocs (s) | 9,88 ± 10,92 (n = 60) | 5,00 ± 0,00 (n = 77) |
| Confirmation d'une transaction (s) | 8,61 ± 6,86 (n = 30) | 3,80 ± 1,48 (n = 30) |
| CPU par nœud (%) | 98,2 ± 0,8 | 0,1 ± 0,1 |

Une première série PoW de 60 blocs donnait 9,38 ± 8,01 s (`resultats/consensus-pow-serie-1.json`). Ses 30 transactions, espacées de 2 s,
ne couvraient que 6 blocs : la série retenue les espace de 10 s et en couvre 20.

| Diplômes | Gas individuel | Gas par lot | Rapport |
|---|---|---|---|
| 1 | 49 037 | 94 726 | 0,5 |
| 10 | 490 358 | 94 738 | 5,2 |
| 50 | 2 451 754 | 94 726 | 25,9 |
| 100 | 4 903 592 | 94 750 | 51,8 |

Conditions : AMD Ryzen 5 7535HS, Docker 29.6.1, Geth 1.11.6 ; PoW difficulté `0x200000`, 1 thread par nœud ; Clique période 5 s.

## Ce que les tests de résilience ont montré

- **Partition en PoW.** L'Université isolée a miné deux blocs et y a confirmé un diplôme. À la reconnexion, ces blocs ont été
  abandonnés et le diplôme est devenu inconnu, car son nonce avait servi de l'autre côté.
- **Partition en PoA.** Le côté minoritaire se fige : rien n'y est confirmé à tort.
- **Nœud isolé.** Il déclare valide un diplôme révoqué ailleurs. L'alerte initiale ne regardait que l'âge du dernier bloc,
  ce qui ne suffit pas en PoW où le nœud continue de miner seul ; elle tient maintenant compte du nombre de pairs.
- **Une confirmation ne suffit pas en Clique non plus.** Au redémarrage de signataires, une transaction incluse au bloc 239 est
  revenue en attente, puis a été incluse au bloc 240.

## Correction apportée au réseau

Débrancher un conteneur du réseau P2P coupait aussi son port RPC publié, ce qui empêchait d'observer le nœud isolé.
Le réseau `diplomes-p2p` est désormais interne (sans passerelle) : le RPC ne dépend plus que du réseau `diplomes-rpc`.
