# Changelog Folio

## [0.3.0] — 2026-12-11

### Interface

- Nouveau panneau **Apparence** (⚙ dans la barre latérale) : thème système / clair / sombre, 5 couleurs d'accent, densité, taille du texte, forme des coins, niveau d'animation, affichage des mentions légales. Réglages mémorisés dans `localStorage` (`folio:prefs:v1`).
- Tout le CSS passe par des variables (plus de couleurs en dur) : mode sombre complet.
- Motion : durées 100/150/200/300 ms uniquement, ease-out à l'entrée / ease-in à la sortie, `transform` + `opacity` seulement, aucune boucle décorative. `prefers-reduced-motion` respecté.
- Les résultats et les cartes apparaissent en fondu + léger décalage ; le calcul relance l'animation.
- Focus clavier visible, fermeture du panneau avec Échap.

## [0.2.0] — 2026-12-11

### Moteur fiscal (PHASE 2–5)

- Formule légale isolée dans `french-tax-rules.ts` : `P = brut − frais`, `PV = P − PTA×(P/V)`.
- Historique global unique : le PTA se reconstruit depuis le ledger (`ignorePtaCarry` par défaut).
- Suppression du report manuel de PTA comme source de vérité (UI + store).
- Swaps : sans soulte / soulte reçue / soulte versée.
- Transferts internes : pas d'impôt, base de coût conservée.
- Withdrawals : non destructifs par défaut (patrimoine unique du contribuable).
- Indicateur de qualité des données : Complet / À vérifier / Incomplet.

### Modules ajoutés

- `transaction-normalizer.ts` — fusion / tri du ledger
- `transaction-validator.ts` — contrôles pré-calcul
- `portfolio-state.ts` — état portefeuille
- `historical-prices.ts` — cours datés
- `french-tax-rules.ts` — règles FR isolées

### Stockage

- Vault **v2** : `ledger` global + migration automatique depuis dossiers v1.
- `mergeIntoLedger` avec déduplication (`externalId` / empreinte).

### UI

- Dashboard branché sur le ledger global.
- Qualité des données affichée sur le rapport.
- Simulateur multi-scénarios (comparaison).

### Tests

- Batterie élargie (formule, seuil, swaps, transferts, multi-années, validation, simulateur…).

### Commercial

- `docs/COMMERCIAL.md` — offre découverte / rapport / pro et séparation multi-pays.

## [0.1.0] — audit initial

- PHASE 1 : cartographie complète (`docs/PHASE1_AUDIT.md`).
