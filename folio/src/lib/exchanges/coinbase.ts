/**
 * Coinbase Advanced Trade (Cloud) — HMAC signature.
 * Proxy : /proxy/coinbase → https://api.coinbase.com
 *
 * Clés : API Key + Secret (et optionnellement passphrase selon le type de clé).
 * Permissions : View / read-only.
 */

import { hmacSha256B64 } from "./hmac";
import type { ExchangeCredentials, FetchResult } from "./types";
import type { RawTx } from "../tax/types";

const BASE = "/proxy/coinbase";

function uid(): string {
  return `cb-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function signedRequest(
  method: string,
  path: string,
  body: string,
  creds: ExchangeCredentials,
): Promise<unknown> {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const prehash = timestamp + method.toUpperCase() + path + body;
  const signature = await hmacSha256B64(creds.apiSecret, prehash);

  const headers: Record<string, string> = {
    "CB-ACCESS-KEY": creds.apiKey,
    "CB-ACCESS-SIGN": signature,
    "CB-ACCESS-TIMESTAMP": timestamp,
    "Content-Type": "application/json",
  };
  if (creds.passphrase) {
    headers["CB-ACCESS-PASSPHRASE"] = creds.passphrase;
  }

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: method === "GET" ? undefined : body,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Coinbase ${res.status}: ${text.slice(0, 220)}`);
  }
  return res.json();
}

export async function fetchCoinbaseFills(creds: ExchangeCredentials): Promise<FetchResult> {
  const errors: string[] = [];
  const txs: RawTx[] = [];

  try {
    // Advanced Trade fills
    const path = "/api/v3/brokerage/orders/historical/fills?limit=250";
    const data = (await signedRequest("GET", path, "", creds)) as {
      fills?: {
        entry_id: string;
        trade_time: string;
        product_id: string;
        side: string;
        size: string;
        price: string;
        commission: string;
      }[];
    };

    for (const f of data.fills ?? []) {
      const [base] = f.product_id.split("-");
      const size = Number(f.size);
      const price = Number(f.price);
      const commission = Number(f.commission) || 0;
      txs.push({
        id: uid(),
        date: new Date(f.trade_time),
        kind: f.side?.toUpperCase() === "BUY" ? "buy" : "sell",
        asset: base || "UNKNOWN",
        quantity: size,
        cashEur: size * price,
        feesEur: commission,
        note: `Coinbase ${f.product_id} ${f.entry_id}`,
        source: "coinbase-api",
      });
    }
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }

  // Transactions compte (dépôts / retraits) — endpoint v2 si accessible
  try {
    const path = "/v2/accounts";
    const accounts = (await signedRequest("GET", path, "", creds)) as {
      data?: { id: string; currency: string }[];
    };
    for (const acc of accounts.data ?? []) {
      try {
        const tPath = `/v2/accounts/${acc.id}/transactions?limit=100`;
        const tr = (await signedRequest("GET", tPath, "", creds)) as {
          data?: {
            id: string;
            type: string;
            amount: { amount: string; currency: string };
            created_at: string;
            native_amount?: { amount: string; currency: string };
          }[];
        };
        for (const t of tr.data ?? []) {
          const qty = Math.abs(Number(t.amount.amount));
          const native = Math.abs(Number(t.native_amount?.amount ?? 0));
          let kind: RawTx["kind"] = "unknown";
          const type = t.type.toLowerCase();
          if (type.includes("buy")) kind = "buy";
          else if (type.includes("sell")) kind = "sell";
          else if (type.includes("send") || type.includes("withdraw")) kind = "withdrawal";
          else if (type.includes("deposit") || type.includes("receive")) kind = "deposit";
          else if (type.includes("reward") || type.includes("interest")) kind = "reward";
          if (kind === "unknown") continue;
          txs.push({
            id: uid(),
            date: new Date(t.created_at),
            kind,
            asset: t.amount.currency,
            quantity: qty,
            cashEur: native,
            feesEur: 0,
            note: `Coinbase ${t.type}`,
            source: "coinbase-api",
          });
        }
      } catch {
        /* compte sans historique */
      }
    }
  } catch (e) {
    errors.push(`Comptes: ${e instanceof Error ? e.message : e}`);
  }

  txs.sort((a, b) => a.date.getTime() - b.date.getTime());
  return {
    exchange: "coinbase",
    txs,
    errors,
    fetchedAt: new Date().toISOString(),
  };
}
