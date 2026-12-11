# Folio — Impôt crypto France (150 VH bis)

Aide au calcul des plus-values sur actifs numériques + déclaration.

## Fonctionnalités

- **Moteur 150 VH bis** (portefeuille global) + vue FIFO indicative
- **Seuil 305 €**, PFU 31,4 %, multi-années (report PTA)
- **CSV** Binance / Kraken / générique
- **API lecture seule** Binance, Kraken, Coinbase (clés chiffrées localement)
- **PDF 2086** + **PDF 3916-bis** (comptes à l’étranger)
- **Coffre local** AES-GCM / IndexedDB ou session anonyme
- Mentions légales / RGPD dans la sidebar

## Installation

```bash
cd folio
npm install --legacy-peer-deps
npm run dev
```

Ouvrir l’URL Vite. En dev, les appels API passent par le proxy :

- `/proxy/binance` → `api.binance.com`
- `/proxy/kraken` → `api.kraken.com`
- `/proxy/coinbase` → `api.coinbase.com`

## Sécurité API

- Créez des clés **read-only** (jamais de retrait).
- Les secrets restent dans le coffre chiffré du navigateur.
- En production, placez un reverse-proxy équivalent (ou un backend) : les exchanges bloquent souvent le CORS navigateur direct.

## Avertissement

Aide au calcul uniquement. Ne remplace pas un expert-comptable ni le dépôt officiel sur impots.gouv.fr.
