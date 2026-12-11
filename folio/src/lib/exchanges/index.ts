import { fetchBinanceTrades } from "./binance";
import { fetchCoinbaseFills } from "./coinbase";
import { fetchKrakenHistory } from "./kraken";
import type { ExchangeCredentials, ExchangeId, FetchResult } from "./types";

export type { ExchangeCredentials, ExchangeId, FetchResult } from "./types";

export async function fetchExchangeHistory(creds: ExchangeCredentials): Promise<FetchResult> {
  switch (creds.exchange) {
    case "binance":
      return fetchBinanceTrades(creds);
    case "kraken":
      return fetchKrakenHistory(creds);
    case "coinbase":
      return fetchCoinbaseFills(creds);
    default:
      return {
        exchange: creds.exchange,
        txs: [],
        errors: [`Exchange non supporté: ${creds.exchange}`],
        fetchedAt: new Date().toISOString(),
      };
  }
}

export const EXCHANGE_META: Record<
  ExchangeId,
  { name: string; perms: string; countryDefault: string }
> = {
  binance: {
    name: "Binance",
    perms: "Clé API en lecture seule (Enable Reading). Pas de withdrawal.",
    countryDefault: "MT", // Binance Europe souvent Malte
  },
  kraken: {
    name: "Kraken",
    perms: "Permission Query / Query Funds / Query Open Orders & Trades.",
    countryDefault: "GB",
  },
  coinbase: {
    name: "Coinbase",
    perms: "Clé Advanced Trade ou Exchange en lecture seule (+ passphrase si demandée).",
    countryDefault: "IE",
  },
};
