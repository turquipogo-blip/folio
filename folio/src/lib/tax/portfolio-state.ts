/**
 * État du portefeuille global — reconstruction chronologique.
 * Les wallets sont des étiquettes ; le PTA est unique (contribuable).
 */

import { round2, round8 } from "./format";
import { resolveUnitPrice } from "./historical-prices";
import type { HoldingLot, PricePoint, RawTx } from "./types";

export interface PortfolioState {
  pta: number;
  lots: HoldingLot[];
  warnings: string[];
  missingMarks: string[];
}

export function emptyPortfolioState(): PortfolioState {
  return { pta: 0, lots: [], warnings: [], missingMarks: [] };
}

export function portfolioMarkValue(
  lots: HoldingLot[],
  at: Date,
  marks: Record<string, number>,
  series?: PricePoint[],
  opts?: { allowUnitCostFallback?: boolean },
): { value: number; missing: string[]; usedFallback: boolean } {
  const allowFallback = opts?.allowUnitCostFallback !== false;
  let v = 0;
  const missing = new Set<string>();
  let usedFallback = false;

  for (const lot of lots) {
    if (lot.quantity <= 1e-12) continue;
    const resolved = resolveUnitPrice(lot.asset, at, marks, series);
    if (resolved) {
      v += lot.quantity * resolved.price;
      if (resolved.reliability === "low") usedFallback = true;
    } else if (allowFallback && lot.unitCostEur > 0) {
      v += lot.quantity * lot.unitCostEur;
      usedFallback = true;
      missing.add(lot.asset);
    } else {
      missing.add(lot.asset);
    }
  }

  return { value: round2(v), missing: [...missing], usedFallback };
}

export function fifoConsume(
  lots: HoldingLot[],
  asset: string,
  qty: number,
): { costEur: number; remaining: HoldingLot[]; shortfall: number } {
  let need = qty;
  let cost = 0;
  const next: HoldingLot[] = [];
  for (const lot of lots) {
    if (lot.asset !== asset || need <= 0) {
      next.push(lot);
      continue;
    }
    const take = Math.min(lot.quantity, need);
    cost += take * lot.unitCostEur;
    need = round8(need - take);
    const left = round8(lot.quantity - take);
    if (left > 1e-12) next.push({ ...lot, quantity: left });
  }
  return { costEur: round2(cost), remaining: next, shortfall: need > 1e-12 ? need : 0 };
}

/** Ajoute une acquisition au portefeuille (augmente PTA + lots) */
export function addAcquisition(
  state: PortfolioState,
  tx: RawTx,
  costEur: number,
): PortfolioState {
  if (tx.quantity <= 0) return state;
  const cost = round2(Math.max(0, costEur));
  const lots = [
    ...state.lots,
    {
      asset: tx.asset,
      quantity: tx.quantity,
      unitCostEur: cost / tx.quantity,
      acquiredAt: tx.date,
      walletId: tx.walletTo ?? tx.walletFrom,
    },
  ];
  return {
    ...state,
    pta: round2(state.pta + cost),
    lots,
  };
}

/**
 * Transfert interne : pas d'impôt, PTA inchangé, lots conservés.
 * On ne détruit pas la base de coût (portefeuille du contribuable unique).
 */
export function applyInternalTransfer(state: PortfolioState, _tx: RawTx): PortfolioState {
  return state;
}
