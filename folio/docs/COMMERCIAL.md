# Préparation commerciale Folio (PHASE 10)

## Positionnement

Logiciel de **fiscalité crypto intelligente** pour particuliers français (art. 150 VH bis), pas un simple calculateur de plus-values.

## Offre proposée

| Niveau | Contenu | Monétisation |
|--------|---------|--------------|
| Découverte | Import CSV, estimation fiscale, 1 année | Gratuit |
| Rapport | Rapport PDF 2086 + qualité des données + historique global | Payant (one-shot / année) |
| Pro | Simulations multi-scénarios, multi-wallets, API exchanges, 3916-bis | Abonnement annuel |

## Architecture pour futurs pays

Séparation déjà amorcée :

- **Ledger / portfolio** (`transaction-*`, `portfolio-state`, `historical-prices`) — données communes
- **Règles FR** (`french-tax-rules.ts`) — régime 150 VH bis isolé
- **Rapports** (`pdf-2086`, `form-3916bis`, `YearReport`) — sortie déclarative

Ajouter un pays = nouveau module de règles + adaptateur de rapport, sans réécrire le moteur historique.

## Non-objectifs immédiats

- Multi-pays
- Backend obligatoire
- Permissions de retrait sur les clés API
