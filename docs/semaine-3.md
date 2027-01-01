# Semaine 3 : application de délivrance et de vérification

## Livrables

- Application de délivrance : `npm run app:delivrance`, http://localhost:3001, connectée au nœud Université
- Application de vérification : `npm run app:verification`, http://localhost:3002, connectée au nœud Vérificateur
- Promotion fictive de 12 diplômes : `exemples/diplomes/`, lot `GL-2026`
- Fichiers de preuve JSON : `exemples/preuves/42/` (PoW) et `exemples/preuves/43/` (PoA)
- Scripts : `scripts/emettre.mjs`, `scripts/merkle.mjs`, `scripts/verifier.mjs`

## Validation des scénarios 1 à 6

`npm run scenarios` pilote un vrai navigateur sur les deux applications et le réseau actif. Résultat identique en PoW et en PoA :

| Scénario | Résultat |
|---|---|
| 1. Diplôme émis, vérifié depuis le nœud Vérificateur | Valide |
| 2. PDF modifié | Inconnu ou invalide |
| 3. Diplôme révoqué (individuel, puis un seul diplôme d'un lot) | Révoqué, les autres diplômes du lot restent valides |
| 4. Compte non autorisé | `AccessControlUnauthorizedAccount` |
| 5. Diplôme émis par lot avec sa preuve | Valide |
| 6. Preuve modifiée, ou désignant un autre contrat | Inconnu ou invalide |

Le test contrôle aussi que la page du recruteur n'envoie que des lectures (`eth_call`, `eth_getBlockByNumber`, `eth_chainId`)
et que les keystores ne sont pas accessibles par HTTP.

## Choix techniques

- **Signature dans le navigateur.** Le keystore est déchiffré localement ; ni le serveur web ni le nœud ne voient la clé.
  La politique CSP interdit à la page de contacter autre chose qu'elle-même et son nœud.
- **Adresse du contrat issue de la configuration du vérificateur**, jamais du fichier de preuve : sinon un faussaire
  désignerait son propre contrat.
- **Alerte de chaîne figée** : au-delà de 60 s sans bloc, la page prévient que le nœud est peut-être isolé et qu'une
  révocation récente peut lui échapper.
