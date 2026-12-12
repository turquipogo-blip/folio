# Folio

> **Le calculateur d'impôt crypto qui ne voit jamais vos données.**
> Gratuit · Open-source · 100 % local (aucun serveur, aucun upload).

Folio calcule votre impôt sur les plus-values crypto selon l'article **150 VH bis du CGI** (formulaire 2086), sans jamais envoyer vos fichiers CSV sur un serveur. Tout est traité dans votre navigateur, et vos dossiers fiscaux sont chiffrés (AES-GCM) dans IndexedDB.

👉 **Démo :** [folio-umber-iota.vercel.app](https://folio-umber-iota.vercel.app/)

---

## Pourquoi Folio ?

La fiscalité crypto française est mal outillée :

- Les outils existants (Waltio, Koinly, CoinTracker…) sont **payants** et **cloud** : vos CSV, vos soldes et vos historiques sont envoyés sur leurs serveurs.
- La formule légale du 150 VH bis est **piégeuse** : une erreur sur la valeur globale du portefeuille (V) et toute votre plus-value est fausse.
- Les cas limites (swaps, stablecoins, seuil de 305 €, frais, wallets froids) sont rarement bien gérés.

Folio est né de ce constat : un outil **gratuit**, **open-source**, **local-first**, qui applique la formule légale correctement et documente ses hypothèses.

---

## Fonctionnalités

- ✅ **Calcul 150 VH bis** : `PV = P − PTA × (P / V)` avec PTA reconstruit depuis l'historique complet.
- ✅ **Valeur globale V** : inclut les **détentions externes** (wallets froids, plateformes non importées) via des snapshots datés — sinon la PV est inexacte.
- ✅ **Décrément du PTA** à chaque cession imposable (vente ou swap).
- ✅ **Swaps crypto↔crypto** traités comme cessions imposables (stablecoins compris), conformément à la doctrine 150 VH bis.
- ✅ **Seuil d'exonération de 305 €** appliqué sur la somme annuelle des cessions.
- ✅ **Frais de cession** déduits du prix de cession P.
- ✅ **Vue FIFO indicative** en parallèle (économique, non fiscale).
- ✅ **Multi-années** : rejoue l'historique global pour reconstruire le PTA sans report manuel.
- ✅ **Coffre local chiffré** (AES-GCM, IndexedDB) — le mot de passe ne quitte jamais l'appareil.
- ✅ **Import CSV** multi-formats (Binance, Kraken, Coinbase, etc.) + connexion exchange.
- ✅ **Rapport PDF type 2086** téléchargeable.
- ✅ **Simulateur** « et si je vendais… » avec impact fiscal estimé.
- ✅ **Open-source** (MIT) — auditez le code, contribuez, forkez.

---

## Démo

> _Ajoute ici une capture d'écran ou un GIF de l'écran principal._
> Exemple : `![Aperçu de Folio](./docs/screenshot.png)`

---

## Démarrage rapide

```bash
# Cloner le dépôt
git clone https://github.com/turquipogo-blip/folio.git
cd folio

# Installer les dépendances
npm install

# Lancer en développement
npm run dev
