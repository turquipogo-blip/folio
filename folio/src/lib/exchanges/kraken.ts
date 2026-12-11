/**
 * Kraken REST — Ledgers + Trades.
 * Proxy : /proxy/kraken → https://api.kraken.com
 */

import { krakenSign } from "./hmac";
import type { ExchangeCredentials, FetchResult } from "./types";
import type { RawTx, TxKind } from "../tax/types";

const BASE = "/proxy/kraken";

function uid(): string {
  return `kr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function cleanAsset(a: string): string {
  return a.replace(/^X/, "").replace(/^Z/, "").replace("XBT", "BTC");
}

async function privatePost(
  path: string,
  body: Record<string, string>,
  creds: ExchangeCredentials,
): Promise<unknown> {
  const nonce = String(Date.now() * 1000);
  const params = new URLSearchParams({ ...body, nonce });
  const postData = params.toString();
  const sign = await krakenSign(creds.apiSecret, path, nonce, postData);

  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: {
      "API-Key": creds.apiKey,
      "API-Sign": sign,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: postData,
  });
  if (!res.ok) {
    throw new Error(`Kraken HTTP ${res.status}`);
  }
  const json = (await res.json()) as { error?: string[]; result?: unknown };
  if (json.error && json.error.length) {
    throw new Error(`Kraken: ${json.error.join(", ")}`);
  }
  return json.result;
}

function mapLedgerType(type: string, amount: number): TxKind {
  const t = type.toLowerCase();
  if (t === "trade") return amount >= 0 ? "buy" : "sell";
  if (t === "deposit") return "deposit";
  if (t === "withdrawal") return "withdrawal";
  if (t === "staking" || t === "dividend" || t === "reward") return "reward";
  if (t === "transfer") return amount >= 0 ? "transfer_in" : "transfer_out";
  return "unknown";
}

export async function fetchKrakenHistory(creds: ExchangeCredentials): Promise<FetchResult> {
  const errors: string[] = [];
  const txs: RawTx[] = [];

  try {
    const ledgers = (await privatePost(
      "/0/private/Ledgers",
      { type: "all" },
      creds,
    )) as {
      ledger?: Record<
        string,
        {
          refid: string;
          time: number;
          type: string;
          asset: string;
          amount: string;
          fee: string;
        }
      >;
    };

    const entries = Object.entries(ledgers.ledger ?? {});
    for (const [id, L] of entries) {
      const asset = cleanAsset(L.asset);
      if (asset === "EUR" || asset === "USD") continue;
      const amount = Number(L.amount);
      const fee = Math.abs(Number(L.fee) || 0);
      txs.push({
        id: uid(),
        date: new Date(L.time * 1000),
        kind: mapLedgerType(L.type, amount),
        asset,
        quantity: Math.abs(amount),
        cashEur: 0,
        feesEur: fee,
        note: `Kraken ${L.type} ${L.refid || id}`,
        source: "kraken-api",
      });
    }
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }

  // Enrichir cashEur via TradesHistory si possible
  try {
    const trades = (await privatePost("/0/private/TradesHistory", {}, creds)) as {
      trades?: Record<
        string,
        {
          pair: string;
          time: number;
          type: string;
          vol: string;
          cost: string;
          fee: string;
        }
      >;
    };
    for (const [id, t] of Object.entries(trades.trades ?? {})) {
      const pair = t.pair.replace("XBT", "BTC");
      const base = cleanAsset(pair.slice(0, 3) === "XBT" ? "BTC" : pair.replace(/EUR|USD|USDT|ZUSD|ZEUR/g, ""));
      // Heuristique : extraire base
      const asset = cleanAsset(pair.replace(/(ZEUR|ZUSD|EUR|USD|USDT)$/i, "")).replace(/XBT/g, "BTC");
      txs.push({
        id: uid(),
        date: new Date(t.time * 1000),
        kind: t.type === "buy" ? "buy" : "sell",
        asset: asset || base || "UNKNOWN",
        quantity: Number(t.vol),
        cashEur: Number(t.cost) || 0,
        feesEur: Number(t.fee) || 0,
        note: `Kraken trade ${id}`,
        source: "kraken-api",
      });
    }
  } catch (e) {
    errors.push(`Trades: ${e instanceof Error ? e.message : e}`);
  }

  txs.sort((a, b) => a.date.getTime() - b.date.getTime());
  return {
    exchange: "kraken",
    txs,
    errors,
    fetchedAt: new Date().toISOString(),
  };
}
