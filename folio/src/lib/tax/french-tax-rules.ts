/**
 * Règles fiscales françaises — art. 150 VH bis CGI (particuliers).
 *
 * Sources de référence (à valider périodiquement) :
 * - Code général des impôts, art. 150 VH bis
 * - BOFiP-BNC / BOFiP plus-values sur actifs numériques
 * - Formulaire / notice 2086
 *
 * Ce module isole les constantes et formules pour ne pas mélanger
 * le ledger (données) et le régime fiscal (règles).
 */

import { round2 } from "./format";

/** Seuil d'exonération des cessions occasionnelles (art. 150 VH bis) */
export const EXEMPTION_THRESHOLD_EUR = 305;

/**
 * PFU par défaut : 12,8 % IR + prélèvements sociaux.
 * Taux paramétrable à l'appel du moteur (ordres / années).
 */
export const DEFAULT_PFU_RATE = 0.314;

/**
 * Prix de cession net (P) utilisé dans la formule légale.
 *
 * Convention Folio :
 * - `grossProceedsEur` = contrepartie reçue (cashEur de la tx)
 * - `disposalFeesEur` = frais de cession fiscalement rattachés
 * - P = max(0, gross − fees)
 *
 * Si l'exchange fournit déjà un net, passer fees = 0.
 * Les frais ne sont PAS retirés une seconde fois dans le ratio P/V.
 */
export function netDisposalPrice(grossProceedsEur: number, disposalFeesEur: number): number {
  return round2(Math.max(0, grossProceedsEur - Math.max(0, disposalFeesEur)));
}

/**
 * Quote-part de PTA imputée à la cession : PTA × (P / V)
 * plafonnée à PTA (ratio ≤ 1).
 */
export function ptaShareForDisposal(ptaBefore: number, netProceedsP: number, portfolioValueV: number): number {
  if (ptaBefore <= 0 || netProceedsP <= 0) return 0;
  if (portfolioValueV <= 0) {
    // Sortie totale dégénérée : imputer tout le PTA restant
    return round2(ptaBefore);
  }
  const ratio = Math.min(1, netProceedsP / portfolioValueV);
  return round2(ptaBefore * ratio);
}

/** Plus ou moins-value légale : PV = P − quote-part PTA */
export function legalPnl(netProceedsP: number, ptaShare: number): number {
  return round2(netProceedsP - ptaShare);
}

/**
 * Base imposable après application du seuil de 305 €
 * sur la somme des prix de cession de l'année (P nets).
 * Les moins-values de l'année compensent les plus-values ;
 * pas de report de moins-values crypto d'une année sur l'autre
 * (règle retenue — à confirmer si évolution législative).
 */
export function taxableBaseAfterThreshold(
  totalNetProceedsEur: number,
  netPnlEur: number,
  threshold = EXEMPTION_THRESHOLD_EUR,
): { taxableEur: number; exempt: boolean } {
  const exempt = totalNetProceedsEur <= threshold;
  if (exempt) return { taxableEur: 0, exempt: true };
  return { taxableEur: Math.max(0, netPnlEur), exempt: false };
}

/**
 * Traitement d'un swap pour déterminer P (prix de cession).
 *
 * - sans soulte : P = valeur EUR de la contrepartie reçue (cashEur ou mark)
 * - soulte reçue : P = valeur crypto reçue + soulte
 * - soulte versée : P = valeur crypto reçue (la soulte augmente le coût du bien reçu)
 *
 * Hypothèse documentée : l'échange d'actifs numériques est une cession
 * au sens de l'art. 150 VH bis (BOFiP). La soulte module le prix.
 */
export function swapDisposalProceeds(input: {
  cashEur: number;
  feesEur: number;
  bootEur?: number;
  bootKind?: "none" | "received" | "paid";
}): { proceedsP: number; fees: number; bootToCostEur: number } {
  const boot = Math.max(0, input.bootEur ?? 0);
  const kind = input.bootKind ?? (boot > 0 ? "received" : "none");
  const base = Math.max(0, input.cashEur);
  const fees = Math.max(0, input.feesEur);

  if (kind === "received") {
    return {
      proceedsP: netDisposalPrice(base + boot, fees),
      fees,
      bootToCostEur: 0,
    };
  }
  if (kind === "paid") {
    return {
      proceedsP: netDisposalPrice(base, fees),
      fees,
      bootToCostEur: boot,
    };
  }
  return {
    proceedsP: netDisposalPrice(base, fees),
    fees,
    bootToCostEur: 0,
  };
}
