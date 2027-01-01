#!/bin/sh
# Démarre un nœud Geth. Variables : CONSENSUS (pow|poa), NOEUD, CHAIN_ID, P2P_IP, P2P_PORT, CORS
set -e

DATADIR=/data
SEALER=$(cat "/config/comptes/mineur-$NOEUD.adresse")

if [ ! -d "$DATADIR/geth/chaindata" ]; then
  geth --datadir "$DATADIR" init "/config/$CONSENSUS/genesis.json"
  mkdir -p "$DATADIR/keystore"
  cp "/config/comptes/mineur-$NOEUD.json" "$DATADIR/keystore/"
fi

case "$CONSENSUS" in
  pow) MINAGE="--mine --miner.threads ${MINER_THREADS:-1} --ethash.dagdir /dag" ;;
  # Clique signe chaque bloc : le compte signataire doit être déverrouillé. Il ne détient
  # ni rôle dans le contrat ni fonds, contrairement au compte ISSUER qui n'est jamais sur le nœud.
  poa) MINAGE="--mine --unlock $SEALER --password /config/comptes/mot-de-passe.txt --allow-insecure-unlock" ;;
  *) echo "CONSENSUS doit valoir pow ou poa" >&2; exit 1 ;;
esac

exec geth --datadir "$DATADIR" \
  --networkid "$CHAIN_ID" --syncmode full --nodiscover \
  --nodekey "/config/comptes/noeud-$NOEUD.key" \
  --port "$P2P_PORT" --nat "extip:$P2P_IP" --netrestrict 172.42.0.0/24 \
  --http --http.addr 0.0.0.0 --http.port 8545 --http.api eth,net,web3 \
  --http.vhosts localhost,127.0.0.1 --http.corsdomain "$CORS" \
  --miner.etherbase "$SEALER" $MINAGE
