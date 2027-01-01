#!/bin/sh
# Série complète sur un réseau : gas, consensus puis résilience. sh experiences/serie.sh pow|poa [dossier de captures]
set -e
cd "$(dirname "$0")/.."
hauteur() { node --input-type=module -e 'import {NOEUDS,rpc} from "./network/reseau.mjs"; console.log(Number(await rpc(NOEUDS[0],"eth_blockNumber")))'; }
H=$(hauteur)
# Trois blocs d'attente : en PoW, chaque nœud charge d'abord le DAG (1 Go) et ne mine pas encore à plein régime.
while [ "$(hauteur)" -lt $((H + 3)) ]; do sleep 2; done
DEPUIS=$(hauteur)
echo "Fenêtre de mesure ouverte au bloc $DEPUIS"
node experiences/gas.mjs
# Les blocs PoW sont irréguliers : des envois plus espacés couvrent assez de blocs pour que les délais soient indépendants.
node experiences/consensus.mjs --depuis "$DEPUIS" --pas "$([ "$1" = pow ] && echo 10000 || echo 2000)"
node experiences/resilience.mjs ${2:+--captures "$2"} > "resultats/resilience-$1.txt" 2>&1
echo "Série $1 terminée"
