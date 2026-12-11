/**
 * Binance Spot — historique via API clé lecture seule.
 * Endpoints passent par /proxy/binance (évite le CORS en dev).
 */

import { hmacSha256Hex } from "./hmac";
import type { ExchangeCredentials, FetchResult } from "./types";
import type { RawTx } from "../tax/types";

const BASE = "/proxy/binance";

function uid(): string {
  return `bn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function signedGet(
  path: string,
  params: Record<string, string | number>,
  creds: ExchangeCredentials,
): Promise<unknown> {
  const timestamp = Date.now();
  const qs = new URLSearchParams({
    ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
    timestamp: String(timestamp),
  });
  const signature = await hmacSha256Hex(creds.apiSecret, qs.toString());
  qs.set("signature", signature);

  const res = await fetch(`${BASE}${path}?${qs.toString()}`, {
    headers: { "X-MBX-APIKEY": creds.apiKey },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Binance ${res.status}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

/** MyTrades par symbole — on récupère d'abord les balances pour lister les paires actives */
async function fetchSymbolsWithBalance(creds: ExchangeCredentials): Promise<string[]> {
  try {
    const acc = (await signedGet("/api/v3/account", {}, creds)) as {
      balances?: { asset: string; free: string; locked: string }[];
    };
    const assets = (acc.balances ?? [])
      .filter((b) => Number(b.free) + Number(b.locked) > 0)
      .map((b) => b.asset);
    // Paires USDT / EUR courantes
    const quotes = ["USDT", "EUR", "BTC", "ETH"];
    const symbols: string[] = [];
    for (const a of assets) {
      for (const q of quotes) {
        if (a !== q) symbols.push(`${a}${q}`);
      }
    }
    return [...new Set(symbols)].slice(0, 40);
  } catch {
    return ["BTCUSDT", "ETHUSDT", "BTCEUR", "ETHEUR", "SOLUSDT"];
  }
}

export async function fetchBinanceTrades(creds: ExchangeCredentials): Promise<FetchResult> {
  const errors: string[] = [];
  const txs: RawTx[] = [];
  const symbols = await fetchSymbolsWithBalance(creds);

  for (const symbol of symbols) {
    try {
      const trades = (await signedGet(
        "/api/v3/myTrades",
        { symbol, limit: 1000 },
        creds,
      )) as {
        id: number;
        symbol: string;
        qty: string;
        quoteQty: string;
        commission: string;
        commissionAsset: string;
        time: number;
        isBuyer: boolean;
      }[];

      if (!Array.isArray(trades)) continue;

      for (const t of trades) {
        const base = symbol.replace(/(USDT|EUR|BTC|ETH|BUSD|FDUSD)$/i, "") || symbol;
        const qty = Number(t.qty);
        const quote = Number(t.quoteQty);
        const fee = Number(t.commission) || 0;
        // Approximation EUR : si quote USDT, on laisse en valeur nominale (utilisateur peut corriger)
        txs.push({
          id: uid(),
          date: new Date(t.time),
          kind: t.isBuyer ? "buy" : "sell",
          asset: base,
          quantity: qty,
          cashEur: quote,
          feesEur: t.commissionAsset === "EUR" ? fee : 0,
          externalId: `bn-trade-${symbol}-${t.id}`,
          note: `Binance ${symbol} #${t.id}`,
          source: "binance-api",
        });
      }
    } catch (e) {
      // symbole inexistant → ignorer silencieusement
      const msg = e instanceof Error ? e.message : String(e);
      if (!/Invalid symbol/i.test(msg)) {
        errors.push(`${symbol}: ${msg}`);
      }
    }
  }

  // Dépôts / retraits fiat & crypto
  try {
    const deposits = (await signedGet(
      "/sapi/v1/capital/deposit/hisrec",
      { limit: 100 },
      creds,
    )) as { amount: string; coin: string; insertTime: number; status: number }[];
    if (Array.isArray(deposits)) {
      for (const d of deposits) {
        if (d.status !== 1) continue;
        txs.push({
          id: uid(),
          date: new Date(d.insertTime),
          kind: "deposit",
          asset: d.coin,
          quantity: Number(d.amount),
          cashEur: 0,
          feesEur: 0,
          source: "binance-api",
        });
      }
    }
  } catch (e) {
    errors.push(`Dépôts: ${e instanceof Error ? e.message : e}`);
  }

  try {
    const withdraws = (await signedGet(
      "/sapi/v1/capital/withdraw/history",
      { limit: 100 },
      creds,
    )) as { amount: string; coin: string; applyTime: string; status: number; transactionFee: string }[];
    if (Array.isArray(withdraws)) {
      for (const w of withdraws) {
        txs.push({
          id: uid(),
          date: new Date(w.applyTime),
          kind: "withdrawal",
          asset: w.coin,
          quantity: Number(w.amount),
          cashEur: 0,
          feesEur: Number(w.transactionFee) || 0,
          source: "binance-api",
        });
      }
    }
  } catch (e) {
    errors.push(`Retraits: ${e instanceof Error ? e.message : e}`);
  }

  txs.sort((a, b) => a.date.getTime() - b.date.getTime());
  return {
    exchange: "binance",
    txs,
    errors,
    fetchedAt: new Date().toISOString(),
  };
}
