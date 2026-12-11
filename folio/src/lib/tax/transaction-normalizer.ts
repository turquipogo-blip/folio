/**
 * Normalisation et fusion du ledger global.
 */

import { txFingerprint } from "./transaction-validator";
import type { RawTx } from "./types";

function reviveTx(t: RawTx): RawTx {
  return {
    ...t,
    date: t.date instanceof Date ? t.date : new Date(t.date as unknown as string),
    quantity: Number(t.quantity) || 0,
    cashEur: Number(t.cashEur) || 0,
    feesEur: Number(t.feesEur) || 0,
  };
}

/** Trie chronologiquement (stable) */
export function sortLedger(txs: RawTx[]): RawTx[] {
  return [...txs]
    .map(reviveTx)
    .filter((t) => !Number.isNaN(t.date.getTime()))
    .sort((a, b) => {
      const d = a.date.getTime() - b.date.getTime();
      if (d !== 0) return d;
      return a.id.localeCompare(b.id);
    });
}

/**
 * Fusionne plusieurs sources en un ledger unique sans doublons.
 * Priorité à externalId / empreinte ; conserve la première occurrence.
 */
export function mergeLedgers(...sources: RawTx[][]): RawTx[] {
  const map = new Map<string, RawTx>();
  for (const src of sources) {
    for (const raw of src) {
      const tx = reviveTx(raw);
      const fp = txFingerprint(tx);
      if (!map.has(fp)) {
        map.set(fp, tx);
      }
    }
  }
  return sortLedger([...map.values()]);
}

/** Filtre les txs jusqu'à la fin d'une année civile (incluse) */
export function ledgerThroughYear(txs: RawTx[], year: number): RawTx[] {
  const end = new Date(year, 11, 31, 23, 59, 59, 999).getTime();
  return sortLedger(txs).filter((t) => t.date.getTime() <= end);
}
