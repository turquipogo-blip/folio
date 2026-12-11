# PHASE 2 — Audit moteur fiscal (150 VH bis)

## Formule retenue

`PV = P − PTA × (P / V)` avec `P = max(0, brut − frais de cession)`.

Les frais ne sont pas retirés une seconde fois dans le quotient.

## Points validés dans le code (post-correction)

| Sujet | Décision technique | Statut |
|-------|-------------------|--------|
| Formule | `french-tax-rules.ts` | Implémenté |
| Seuil 305 € | Somme des P de l'année | Implémenté + tests |
| Moins-values | Compensation intra-année uniquement | Implémenté |
| Swaps | Cession ; soulte received/paid/none | Implémenté |
| Transferts internes | Pas d'impôt, PTA/lots conservés | Implémenté |
| Withdrawal | Non destructif par défaut + warning requalification | Implémenté |
| PTA manuel | Désactivé par défaut (`ignorePtaCarry`) | Implémenté |
| V | Marks + série historique optionnelle | Partiel (saisie manuelle) |

## Points restant à valider juridiquement (sources BOFiP / CGI)

1. Traitement exact des frais déjà nets dans les exports exchange.
2. Qualification fine staking / airdrop / mining (IR vs 150 VH bis).
3. Cas DeFi / NFT / liquidations — volontairement non automatisés (warning).
4. Évolution éventuelle du seuil ou du PFU par millésime.

Ces points produisent des alertes `dataQuality: review|incomplete`, jamais un résultat « certifié » silencieux.
