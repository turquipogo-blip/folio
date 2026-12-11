/**
 * Valorisation historique — cours datés pour reconstruire V à chaque cession.
 */

import type { PricePoint, Reliability } from "./types";

/** Trouve le cours le plus proche ≤ date pour un actif */
export function findPriceAt(
  series: PricePoint[] | undefined,
  asset: string,
  at: Date,
): PricePoint | null {
  if (!series?.length) return null;
  const target = at.getTime();
  let best: PricePoint | null = null;
  for (const p of series) {
    if (p.asset !== asset) continue;
    const t = p.date instanceof Date ? p.date.getTime() : new Date(p.date).getTime();
    if (Number.isNaN(t) || t > target) continue;
    if (!best) {
      best = p;
      continue;
    }
    const bt = best.date instanceof Date ? best.date.getTime() : new Date(best.date).getTime();
    if (t >= bt) best = p;
  }
  return best;
}

/**
 * Résout un prix unitaire EUR pour un actif à une date.
 * Priorité : série historique → marks plats → null.
 */
export function resolveUnitPrice(
  asset: string,
  at: Date,
  marks: Record<string, number>,
  series?: PricePoint[],
): { price: number; source: string; reliability: Reliability } | null {
  const hist = findPriceAt(series, asset, at);
  if (hist && hist.priceEur > 0) {
    return {
      price: hist.priceEur,
      source: hist.source ?? "historical",
      reliability: hist.reliability ?? "medium",
    };
  }
  const m = marks[asset];
  if (m != null && m > 0) {
    return { price: m, source: "mark", reliability: "low" };
  }
  return null;
}

export function revivePricePoints(points: PricePoint[] | undefined): PricePoint[] {
  if (!points?.length) return [];
  return points.map((p) => ({
    ...p,
    date: p.date instanceof Date ? p.date : new Date(p.date as unknown as string),
  }));
}
