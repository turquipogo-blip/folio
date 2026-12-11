# PHASE 1 — Audit complet et cartographie Folio

**Date :** 2026-12-11  
**Périmètre :** dépôt `folio/` (archive fournie)  
**Objectif :** cartographier l’architecture, les dépendances, les formats de stockage, les risques fiscaux et techniques, sans reconstruire le projet.

---

## 1. Vue d’ensemble

Folio est une SPA React 19 + Vite + TypeScript, 100 % client :

| Couche | Technologie | Rôle |
|--------|-------------|------|
| UI | React 19, CSS natif | Auth, dashboard, formulaires, PDF |
| Stockage | IndexedDB (`idb`) + session mémoire | Coffre chiffré multi-années |
| Crypto | Web Crypto AES-GCM + PBKDF2 310k | Protection du coffre local |
| Fiscal | `src/lib/tax/engine.ts` | Art. 150 VH bis (portefeuille global) + FIFO indicatif |
| Import | PapaParse + parseurs Binance/Kraken/générique | CSV navigateur |
| API | Fetch + HMAC, proxy Vite dev | Binance, Kraken, Coinbase (lecture) |
| PDF | pdf-lib | Aide 2086 + 3916-bis |

**Pas de backend applicatif.** Les clés API et les dossiers restent dans le navigateur (sauf appels sortants vers les exchanges via proxy).

---

## 2. Arborescence et responsabilités

```
folio/
├── package.json              # React 19, idb, papaparse, pdf-lib, vitest
├── vite.config.ts            # Proxy /proxy/{binance,kraken,coinbase}
├── vitest.config.ts
├── scripts/smoke-engine.mjs
└── src/
    ├── App.tsx               # AuthGate ↔ FolioApp
    ├── components/
    │   ├── AuthGate.tsx      # Login / register coffre / anonyme
    │   ├── FolioApp.tsx      # Dashboard principal (année, import, calcul, simu)
    │   ├── ExchangeConnect.tsx
    │   └── Form3916Bis.tsx
    ├── lib/
    │   ├── auth/
    │   │   ├── crypto.ts     # PBKDF2 + AES-GCM
    │   │   └── store.ts      # Vault IndexedDB + session + dossiers
    │   ├── exchanges/
    │   │   ├── binance.ts | coinbase.ts | kraken.ts | hmac.ts | index.ts | types.ts
    │   ├── forms/form-3916bis.ts
    │   └── tax/
    │       ├── engine.ts     # Cœur fiscal
    │       ├── types.ts
    │       ├── parse-csv.ts
    │       ├── format.ts
    │       ├── pdf-2086.ts
    │       └── sample.ts
    └── tests/engine.test.ts  # 4 describes / ~5 tests
```

**Modules absents (cible vision produit) :**  
`transaction-normalizer`, `transaction-validator`, `portfolio-state`, `historical-prices`, `french-tax-rules`, `tax-report` séparés, modèle wallets multi-comptes, historique global unique hors dossiers annuels.

---

## 3. Graphe de dépendances (modules)

```
App
 ├─ AuthGate → auth/store → auth/crypto, tax/types, exchanges/types, forms
 └─ FolioApp
      ├─ auth/store
      ├─ tax/engine ← tax/format, tax/types
      ├─ tax/parse-csv ← papaparse, tax/format, tax/types
      ├─ tax/pdf-2086 ← pdf-lib, tax/format, tax/types
      ├─ tax/sample
      ├─ ExchangeConnect → auth/store, exchanges/* → tax/types
      └─ Form3916Bis → auth/store, forms/form-3916bis → exchanges/types
```

**Point critique UI → moteur :**  
`FolioApp.calculate()` appelle `computeYearReport({ txs, year, ptaCarryEur, marks, taxRate })` puis `upsertDossier(year, …)`.  
Les transactions sont **scopées au dossier de l’année affichée**, pas à un historique global unique.

---

## 4. Modèle de données (compatibilité)

### 4.1 Vault (`VaultData` version 1)

```ts
{
  version: 1,
  email: string,
  dossiers: Record<number, TaxYearDossier>,
  exchangeCredentials?: ExchangeCredentials[],
  foreignAccounts?: ForeignAccount[],
  createdAt, updatedAt
}
```

### 4.2 Dossier annuel (`TaxYearDossier`)

```ts
{
  year: number,
  txs: RawTx[],           // transactions de CE dossier (pas forcément l’historique complet)
  ptaCarryInEur: number,  // PTA reporté MANUEL / suggéré depuis N-1
  marks: Record<string, number>,
  report?: YearReport,
  updatedAt: string
}
```

### 4.3 Transaction (`RawTx`)

```ts
{
  id, date, kind: TxKind,
  asset, quantity, cashEur, feesEur,
  assetOut?, quantityOut?, note?, source?
}
```

**Kinds :** `buy | sell | deposit | withdrawal | transfer_in | transfer_out | swap | fee | reward | unknown`

### 4.4 Stockage physique

- IndexedDB DB `folio-vault` v1 : stores `vault` (blob chiffré JSON) + `meta` (`hasVault`, `email`)
- Session anonyme : mémoire seule, pas de persist
- Mot de passe : **uniquement en mémoire de session** (jamais disque)

**Implication migration :** toute évolution vers historique global doit préserver `VaultData.version` et offrir une migration réversible `v1 → v2` (ex. fusion des `dossiers[*].txs` en ledger unique + snapshots annuels dérivés).

---

## 5. Moteur fiscal — comportement réel

### 5.1 Formule implémentée

Commentaire et code :

```
proceeds = max(0, cashEur - feesEur)   // P net de frais
V = portfolioMarkValue(lots, marks) || max(pta, proceeds)
ptaShare = ptaBefore * min(1, proceeds / V)
pnlLegal = proceeds - ptaShare
pta := max(0, ptaBefore - ptaShare)
```

**Écarts par rapport à la cible produit (PV = P − F − PTA × (P/V)) :**

| Point | État actuel | Risque |
|-------|-------------|--------|
| Frais dans P | `P = cashEur - feesEur` déjà net | Double soustraction si `cashEur` est déjà net chez l’exchange |
| Frais hors quotient | Frais retirés du numérateur de P, donc du ratio P/V | À valider vs BOFiP (P net vs brut) |
| V | Marks utilisateur **statiques** (souvent cours actuels) | V incorrect à la date de cession → PV fausse |
| Fallback V | Si marks absents : `unitCost` des lots, puis `max(pta, proceeds)` | Sous/sur-évaluation silencieuse |
| Swaps | Traités comme cession taxable ; actif reçu reprend `ptaShare` comme coût | Pas de distinction soulte / sans soulte |
| Transferts | `transfer_in/out` **ignorés** (continue) | Lots et quantités ne suivent pas les wallets |
| Withdrawal | Retire lots FIFO, PTA inchangé | Peut désynchroniser quantités / PTA |
| Deposit | Augmente lots + PTA (cashEur+fees) | Dépôt externe sans coût → PTA sous-évalué (warning une seule fois) |
| Reward | Traité comme acquisition (cashEur = valeur) | Qualification fiscale non distinguée (IR vs 150 VH bis) |
| Seuil 305 € | Sur **somme des P nets de l’année** ; si ≤ 305 → taxable = 0 | Aligné sur l’esprit de l’exonération occasionnelle ; à confirmer BOFiP |
| Moins-values | Compensation **intra-année** uniquement ; pas de report N→N+1 | Cohérent avec l’absence de report crypto classique |
| PFU | 31,4 % par défaut | Paramétrable |

### 5.2 PTA multi-années — double comptage structurel

Mécanisme actuel :

1. UI : champ **PTA reporté (N-1)** + bouton « Reprendre PTA fin N-1 »
2. `suggestPtaCarry(y-1)` lit `dossiers[y-1].report.ptaEndEur`
3. `computeYearReport` initialise `pta = ptaCarryEur`
4. **et** rejoue les txs avec `date.getFullYear() <= year` (donc aussi les années antérieures présentes dans `txs`)

**Bug architectural majeur :**  
Si l’utilisateur importe un CSV multi-années dans le dossier 2025 **et** saisit un PTA reporté issu de 2024 calculé sur les mêmes acquisitions, le PTA de départ **intègre déjà** ces acquisitions puis le moteur les **rejoue** → double comptage.

Le test « report PTA multi-années » force explicitement `ptaCarryEur: y2024.ptaEndEur` **avec le même tableau `txs` multi-années** : le test valide le double chemin, pas l’absence de double comptage.

**Vision cible :** un ledger global unique ; le PTA d’une année se dérive uniquement du rejeu chronologique jusqu’au 31/12 ; **suppression du report manuel** comme source de vérité.

### 5.3 Couverture tests actuelle

Fichier : `src/tests/engine.test.ts`

| Scénario | Présent |
|----------|---------|
| Exemple type PTA/V/P → PV 2000 | Oui |
| Seuil 305 exact / juste au-dessus | Oui |
| Propagation PTA N→N+1 (avec carry manuel) | Oui (mais masque le double comptage) |
| Divergence FIFO vs légal | Oui |
| Swaps, soultes, transferts, frais crypto, multi-wallets, cours manquant, vente > solde, etc. | **Non** |

Objectif mission : ≥ 30 scénarios — **non atteint**.

---

## 6. Imports CSV

Fichier : `parse-csv.ts`

- Détection : Kraken (refid+asset), Binance (pair/side/date), sinon générique
- IDs générés à la volée (`Date.now() + random`) → **pas d’idempotence** à la réimportation
- Kraken : `cashEur` souvent 0 hors leg EUR ; heuristique fragile
- Binance : `cashEur` = quote (USDT souvent traité comme EUR)
- Pas de déduplication, pas de validation de quantités négatives, pas de statut « à vérifier »
- `unknown` kinds : **ignorés par le moteur** (aucune branche)

---

## 7. Connecteurs exchanges

| Exchange | Endpoints | Limites identifiées |
|----------|-----------|---------------------|
| Binance | `myTrades` (≤1000/symbole, ≤40 symboles), deposit/withdraw hisrec limit 100 | Pas de pagination complète ; symboles dérivés des **soldes actuels** → historique incomplet si actif liquidé ; USDT≈EUR ; fees non EUR ignorés ; IDs non stables |
| Kraken | Ledgers type=all + TradesHistory | Pas de pagination explicite ; ledgers sans cashEur ; doublons possibles ledgers+trades |
| Coinbase | Advanced fills limit 250 + v2 accounts/transactions limit 100 | Pagination absente ; auth Cloud vs Exchange ambiguë ; EUR native approximative |

**Aucun connecteur ne garantit l’historique depuis le premier achat.**  
Pas de signalement structuré des « périodes non couvertes ».

Proxy : **dev only** (`vite.config.ts`). Production : CORS bloquant sans reverse-proxy — documenté dans README, non implémenté.

---

## 8. Sécurité

| Contrôle | État |
|----------|------|
| AES-GCM 256 + PBKDF2 310k SHA-256 | OK pour coffre local |
| Salt 16 / IV 12 aléatoires | OK |
| Clés API dans vault chiffré | OK si coffre protégé |
| Mode anonyme | Secrets API en clair en mémoire session |
| Permissions retrait | Documentées « lecture seule » — **non vérifiables techniquement** |
| Logs | Messages d’erreur API peuvent contenir corps HTTP (tronqués) |
| XSS / injection | SPA classique ; PDF text sanitization partielle (accents) |
| Export vault JSON | `exportVaultJson` existe, **non exposé dans l’UI** |

---

## 9. Interface et flux utilisateur

1. **AuthGate** : login / créer coffre / continuer sans compte / reset coffre  
2. **Sidebar** : années N-1 / N / N+1, PTA reporté, mentions légales, déconnexion  
3. **Main** : import CSV, API, 3916-bis, cours (marks), calcul, métriques, cessions, simulation  

**Manques UX critiques pour un produit commercialisable :**

- Pas d’indicateur de qualité des données (Complet / À vérifier / Incomplet)
- Pas de vue « transactions à valider »
- Historique non global : changer d’année **charge un autre set de txs** (risque de fragmentation)
- Marks manuels non datés
- Simulation basique (un scénario, pas de comparaison multi-scénarios)

---

## 10. Synthèse des risques (priorisés)

### P0 — Exactitude fiscale / cohérence historique

1. **Absence d’historique global unique** + PTA reporté manuel → double comptage  
2. **V au cours « marks » non historiques** → PV potentiellement fausse  
3. **Swaps tous taxables** sans soulte  
4. **Transferts ignorés** / withdrawals qui cassent la cohérence lots vs PTA  
5. **Imports incomplets** (pagination, IDs instables, USDT≠EUR)

### P1 — Robustesse produit

6. Couverture tests trop faible  
7. Kinds `unknown` silencieux  
8. Pas de score qualité / blocage rapport incomplet  
9. Proxy API production manquant  

### P2 — Évolutivité commerciale

10. Pas de séparation claire « ledger / règles FR / rapports »  
11. Pas de plan tarifaire / feature flags  
12. PDF aide uniquement (OK juridiquement, à clarifier UX)

---

## 11. Plan de migration données (préparation PHASE 4)

Sans casser les coffres v1 :

1. Introduire `VaultData.version: 2` optionnel  
2. Ajouter `ledger: RawTx[]` (ou `GlobalPortfolio`) au vault  
3. Migration à l’ouverture :  
   - fusionner tous les `dossiers[*].txs` par `id` + empreinte (date, kind, asset, qty, cash)  
   - conserver `dossiers[year].report` comme cache  
   - **ne plus utiliser `ptaCarryInEur` comme input moteur** (legacy UI désactivée ou lecture seule)  
4. Export JSON avant migration (bouton + auto-backup meta)  
5. Flag `migration.v1toV2` réversible (restauration blob pré-migration)

---

## 12. Décisions techniques retenues pour la suite

| Décision | Justification |
|----------|----------------|
| Ne pas réécrire React/Vite/IndexedDB | Contrainte produit ; socle viable |
| Prioriser refactor **interne** de `tax/` avant UI | Exactitude > polish |
| Introduire modules ciblés sous `src/lib/tax/` et `src/lib/portfolio/` sans big-bang | Respect « pas de refonte massive » |
| Supprimer le PTA manuel comme source de vérité après ledger global | Éliminer le double comptage |
| Conserver FIFO en vue indicative séparée | Déjà le cas ; utile pédagogiquement |
| Toute règle fiscale incertaine → warning + statut « à vérifier », jamais valeur inventée | Exigence mission |

---

## 13. Prochaine étape obligatoire

**PHASE 2 — Audit détaillé du moteur fiscal** face à l’art. 150 VH bis / BOFiP :

- Formaliser chaque branche du moteur avec exemples chiffrés  
- Lister les écarts formule / swaps / frais / seuil  
- Préparer les corrections de PHASE 3 **sans** encore toucher au schéma vault  

Les tests unitaires n’ont pas été rejoués dans cet environnement au moment de la rédaction (installation npm en cours). Ils seront exécutés et reportés en PHASE 2/3.

---

## 14. Fichiers de référence audit

| Fichier | Lignes approx. | Rôle |
|---------|----------------|------|
| `src/lib/tax/engine.ts` | 363 | Moteur |
| `src/lib/tax/types.ts` | 139 | Contrats |
| `src/lib/auth/store.ts` | 254 | Persistance |
| `src/lib/tax/parse-csv.ts` | 243 | Import CSV |
| `src/lib/exchanges/*.ts` | ~600 | API |
| `src/components/FolioApp.tsx` | 390 | UI calcul |
| `src/tests/engine.test.ts` | 147 | Tests |

---

*Fin du livrable PHASE 1. Aucune modification de code applicatif dans cette phase.*
