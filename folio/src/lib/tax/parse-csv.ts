/**
 * Parseurs CSV multi-exchanges (Binance, Kraken, générique).
 * Traitement 100 % navigateur — aucun envoi réseau.
 */

import Papa from "papaparse";
import { parseLooseNumber } from "./format";
import type { RawTx, TxKind } from "./types";

function uid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function detectDelimiter(text: string): string {
  const first = text.split(/\r?\n/)[0] ?? "";
  const commas = (first.match(/,/g) ?? []).length;
  const semis = (first.match(/;/g) ?? []).length;
  return semis > commas ? ";" : ",";
}

function normHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_");
}

function mapKind(raw: string): TxKind {
  const s = raw.toLowerCase();
  if (/buy|achat|purchase|deposit fiat/.test(s)) return "buy";
  if (/sell|vente|sale/.test(s)) return "sell";
  if (/deposit|depot|dépôt|receive|credit/.test(s)) return "deposit";
  if (/withdraw|retrait|send|debit/.test(s)) return "withdrawal";
  if (/transfer|internal/.test(s)) return /in|incomming|received/.test(s) ? "transfer_in" : "transfer_out";
  if (/swap|trade|conversion|convert/.test(s)) return "swap";
  if (/fee|frais|commission/.test(s)) return "fee";
  if (/reward|staking|airdrop|interest|earn/.test(s)) return "reward";
  return "unknown";
}

function pick(row: Record<string, string>, keys: string[]): string {
  for (const k of keys) {
    if (row[k] != null && String(row[k]).trim() !== "") return String(row[k]).trim();
  }
  return "";
}

function parseDate(raw: string): Date {
  if (!raw) return new Date(NaN);
  // Unix ms / s
  if (/^\d{10,13}$/.test(raw)) {
    const n = Number(raw);
    return new Date(n < 1e12 ? n * 1000 : n);
  }
  // DD/MM/YYYY or YYYY-MM-DD
  const fr = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (fr) {
    return new Date(
      Number(fr[3]),
      Number(fr[2]) - 1,
      Number(fr[1]),
      Number(fr[4] ?? 0),
      Number(fr[5] ?? 0),
      Number(fr[6] ?? 0),
    );
  }
  const d = new Date(raw);
  return d;
}

/** Détection format Kraken */
function isKraken(headers: string[]): boolean {
  const h = new Set(headers);
  return h.has("refid") && h.has("asset") && (h.has("amount") || h.has("amount"));
}

/** Détection format Binance */
function isBinance(headers: string[]): boolean {
  const h = new Set(headers);
  return (
    (h.has("executed") || h.has("amount")) &&
    (h.has("pair") || h.has("market") || h.has("side")) &&
    (h.has("date_utc_") || h.has("date_utc") || h.has("time") || h.has("date"))
  );
}

function parseGeneric(rows: Record<string, string>[]): RawTx[] {
  const out: RawTx[] = [];
  for (const row of rows) {
    const dateRaw = pick(row, ["date", "time", "datetime", "timestamp", "date_utc", "date_utc_"]);
    const date = parseDate(dateRaw);
    if (Number.isNaN(date.getTime())) continue;

    const kind = mapKind(pick(row, ["operation", "type", "side", "kind", "transaction_type", "op"]));
    
    // CORRECTION 1 : On vérifie que l'actif est valide
    const assetRaw = pick(row, ["asset", "coin", "currency", "symbol", "pair"]).toUpperCase().split("/")[0];
    const asset = assetRaw || "UNKNOWN";
    if (asset === "UNKNOWN" || asset.trim() === "") continue;

    const quantity = Math.abs(
      parseLooseNumber(pick(row, ["quantity", "qty", "amount", "executed", "volume", "size"])),
    );
    const cashEur = Math.abs(
      parseLooseNumber(pick(row, ["total_eur", "total", "quote_amount", "price_eur", "value", "eur", "cash"])),
    );
    const price = parseLooseNumber(pick(row, ["price", "cours", "unit_price"]));
    const feesEur = Math.abs(parseLooseNumber(pick(row, ["fee", "fees", "frais", "fee_eur", "commission"])));
    const resolvedCash = cashEur || (price && quantity ? price * quantity : 0);

    if (quantity === 0 && resolvedCash === 0) continue;

    out.push({
      id: uid(),
      date,
      kind,
      asset,
      quantity,
      cashEur: resolvedCash,
      feesEur,
      source: "generic",
    });
  }
  return out;
}

function parseKraken(rows: Record<string, string>[]): RawTx[] {
  const byRef = new Map<string, Record<string, string>[]>();
  for (const row of rows) {
    const ref = pick(row, ["refid"]) || uid();
    if (!byRef.has(ref)) byRef.set(ref, []);
    byRef.get(ref)!.push(row);
  }
  const out: RawTx[] = [];
  for (const [, group] of byRef) {
    for (const row of group) {
      const date = parseDate(pick(row, ["time", "date"]));
      if (Number.isNaN(date.getTime())) continue;
      const asset = pick(row, ["asset"]).toUpperCase().replace(/^X/, "").replace(/^Z/, "");
      if (!asset || asset === "UNKNOWN" || asset === "EUR" || asset === "ZEUR") continue; // On ignore les legs fiat
      
      const amount = parseLooseNumber(pick(row, ["amount"]));
      const fee = Math.abs(parseLooseNumber(pick(row, ["fee"])));
      const type = pick(row, ["type", "txid"]);
      let kind = mapKind(type);
      if (type.toLowerCase().includes("trade")) kind = amount >= 0 ? "buy" : "sell";
      
      out.push({
        id: uid(),
        date,
        kind,
        asset,
        quantity: Math.abs(amount),
        cashEur: 0, 
        feesEur: fee,
        source: "kraken",
      });
    }
    // Si une leg EUR existe, rattacher le cash aux legs crypto
    const eurLeg = group.find((r) => /eur/i.test(pick(r, ["asset"])));
    const eurAmount = eurLeg ? Math.abs(parseLooseNumber(pick(eurLeg, ["amount"]))) : 0;
    if (eurAmount > 0) {
      const cryptoLegs = out.filter((t) => t.source === "kraken" && t.cashEur === 0);
      const pending = cryptoLegs.slice(-group.length);
      for (const t of pending) {
        if (t.cashEur === 0) t.cashEur = eurAmount;
      }
    }
  }
  return out;
}

function parseBinance(rows: Record<string, string>[]): RawTx[] {
  const out: RawTx[] = [];
  for (const row of rows) {
    const date = parseDate(pick(row, ["date_utc_", "date_utc", "time", "date"]));
    if (Number.isNaN(date.getTime())) continue;
    const side = pick(row, ["side", "type", "operation"]);
    const kind = mapKind(side);
    const pair = pick(row, ["pair", "market", "symbol"]).toUpperCase();
    
    // CORRECTION 2 : On vérifie que l'actif (base) est valide
    const baseRaw = pair.split(/[/_-]/)[0] || pick(row, ["coin", "asset"]).toUpperCase();
    const base = baseRaw || "UNKNOWN";
    if (base === "UNKNOWN" || base.trim() === "") continue;

    const executed = Math.abs(parseLooseNumber(pick(row, ["executed", "amount", "quantity"])));
    const amount = Math.abs(parseLooseNumber(pick(row, ["amount", "total", "quote"])));
    const fee = Math.abs(parseLooseNumber(pick(row, ["fee", "fees"])));
    
    out.push({
      id: uid(),
      date,
      kind: kind === "unknown" ? (side.toLowerCase().includes("buy") ? "buy" : "sell") : kind,
      asset: base,
      quantity: executed || amount,
      cashEur: amount,
      feesEur: fee,
      source: "binance",
    });
  }
  return out;
}

export function parseCsvText(text: string): { txs: RawTx[]; format: string; errors: string[] } {
  const errors: string[] = [];
  const delimiter = detectDelimiter(text);
  const parsed = Papa.parse(text, {
    header: true,
    skipEmptyLines: true,
    delimiter,
    transformHeader: normHeader,
  });

  if (parsed.errors?.length) {
    for (const e of parsed.errors.slice(0, 5)) {
      errors.push(`CSV: ${e.message}`);
    }
  }

  const rows = (parsed.data ?? []).filter((r) => Object.keys(r).some((k) => r[k]));
  if (rows.length === 0) {
    return { txs: [], format: "empty", errors: ["Aucune ligne exploitable dans le CSV."] };
  }

  const headers = Object.keys(rows[0] ?? {});
  let txs: RawTx[];
  let format: string;

  if (isKraken(headers)) {
    txs = parseKraken(rows);
    format = "kraken";
  } else if (isBinance(headers)) {
    txs = parseBinance(rows);
    format = "binance";
  } else {
    txs = parseGeneric(rows);
    format = "generic";
  }

  txs = txs.filter((t) => !Number.isNaN(t.date.getTime()));
  if (txs.length === 0) {
    errors.push("Aucune transaction reconnue. Vérifiez les colonnes Date / Type / Actif / Montant.");
  }

  return { txs, format, errors };
}

export async function parseCsvFile(file: File): Promise<{ txs: RawTx[]; format: string; errors: string[] }> {
  const text = await file.text();
  return parseCsvText(text);
}
