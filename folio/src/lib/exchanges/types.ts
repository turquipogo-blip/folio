/** Connexions API exchanges (lecture seule) */

export type ExchangeId = "binance" | "kraken" | "coinbase";

export interface ExchangeCredentials {
  exchange: ExchangeId;
  apiKey: string;
  apiSecret: string;
  /** Coinbase Exchange / Pro */
  passphrase?: string;
  /** Label affiché (ex. "Binance principal") */
  label: string;
  /** Pour 3916-bis */
  countryCode?: string;
  accountRef?: string;
  createdAt: string;
}

export interface FetchResult {
  exchange: ExchangeId;
  txs: import("../tax/types").RawTx[];
  errors: string[];
  fetchedAt: string;
}
