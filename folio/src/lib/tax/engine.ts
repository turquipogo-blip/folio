/**
 * Moteur fiscal Folio — article 150 VH bis du CGI
 *
 * Historique global unique : le PTA et les quantités se reconstruisent
 * en rejouant chronologiquement toutes les transactions jusqu'à la date.
 *
 * Formule légale :
 *   P  = prix de cession net de frais de cession
 *   PV = P − PTA × (P / V)
 *
 * V = valeur globale du portefeuille = lots suivis + détentions externes.
 * Si aucune détention externe n'est renseignée, un warning indique que V
 * ne reflète que les CSV importés et que la PV peut être inexacte.
 *
 * Swap crypto↔crypto (stablecoins compris) : cession imposable au 150 VH bis.
 */

import {
  DEFAULT_PFU_RATE,
  EXEMPTION_THRESHOLD_EUR,
  legalPnl,
  netDisposalPrice,
  ptaShareForDisposal,
  swapDisposalProceeds,
  taxableBaseAfterThreshold,
} from "./french-tax-rules";
import { round2, round8 } from "./format";
import {
  addAcquisition,
  applyInternalTransfer,
  emptyPortfolioState,
  fifoConsume,
  portfolioMarkValue,
  type PortfolioState,
} from "./portfolio-state";
import { sortLedger } from "./transaction-normalizer";
import { validateTransactions } from "./transaction-validator";
import type {
  ComputeInput,
  DataQuality,
  ExternalHolding,
  RawTx,
  SaleLine,
  SimulationResult,
  SimulateSaleInput,
  Suggestion,
  YearReport,
} from "./types";

export { EXEMPTION_THRESHOLD_EUR as EXEMPTION_THRESHOLD, DEFAULT_PFU_RATE as DEFAULT_PFU };

/**
 * Valeur des détentions externes à une date donnée.
 * On prend, pour chaque (label, asset), le snapshot le plus récent <= date.
 */
export function externalValueAt(
  externals: ExternalHolding[] | undefined,
  date: Date,
): number {
  if (!externals || externals.length === 0) return 0;
  const latest = new Map<string, ExternalHolding>();
  for (const e of externals) {
    if (e.asOf > date) continue;
    const key = `${e.label}::${e.asset}`;
    const prev = latest.get(key);
    if (!prev || prev.asOf < e.asOf) latest.set(key, e);
  }
  let total = 0;
  for (const e of latest.values()) total += e.valueEur;
  return round2(total);
}

function assessQuality(
  warnings: string[],
  missingMarks: string[],
  validationErrors: number,
): DataQuality {
  if (validationErrors > 0 || missingMarks.length > 0) {
    const blocking = warnings.some((w) => /bloquant|incomplet|shortfall|insuffisante/i.test(w));
    if (blocking || validationErrors > 0) return "incomplete";
    return "review";
  }
  if (warnings.length > 0) return "review";
  return "complete";
}

function applyTx(
  state: PortfolioState,
  tx: RawTx,
  marks: Record<string, number>,
  series: ComputeInput["priceSeries"],
  externals: ExternalHolding[] | undefined,
  year: number,
  sales: SaleLine[],
  totals: { proceeds: number; gains: number; losses: number; fifoNet: number },
  flags: {
    depositWarned: boolean;
    withdrawalWarned: boolean;
    unknownWarned: boolean;
    externalWarned: boolean;
  },
): PortfolioState {
  const inYear = tx.date.getFullYear() === year;
  let s = state;

  if (tx.kind === "transfer_in" || tx.kind === "transfer_out") {
    return applyInternalTransfer(s, tx);
  }

  if (tx.kind === "withdrawal") {
    if (!flags.withdrawalWarned) {
      s = {
        ...s,
        warnings: [
          ...s.warnings,
          "Des retraits ont été détectés. S'ils correspondent à une vente hors exchange, requalifiez-les en « sell ». Sinon ils restent dans le portefeuille global (pas d'impôt, PTA inchangé).",
        ],
      };
      flags.withdrawalWarned = true;
    }
    return s;
  }

  if (tx.kind === "deposit") {
    const cost = round2(tx.cashEur + tx.feesEur);
    if (cost <= 0 && tx.quantity > 0 && !flags.depositWarned) {
      s = {
        ...s,
        warnings: [
          ...s.warnings,
          "Dépôts sans prix d'acquisition : le PTA peut être sous-évalué. Renseignez le coût historique ou requalifiez en achat.",
        ],
      };
      flags.depositWarned = true;
    }
    return addAcquisition(s, tx, cost);
  }

  if (tx.kind === "buy" || tx.kind === "reward") {
    if (tx.kind === "reward" && tx.cashEur <= 0) {
      s = {
        ...s,
        warnings: [
          ...s.warnings,
          `Récompense / staking / airdrop sans valorisation EUR (${tx.asset}) — qualification fiscale à confirmer.`,
        ],
      };
    }
    const cost = round2(tx.cashEur + tx.feesEur);
    return addAcquisition(s, tx, cost);
  }

  if (tx.kind === "fee" && tx.quantity > 0) {
    const { remaining, shortfall } = fifoConsume(s.lots, tx.asset, tx.quantity);
    if (shortfall > 0) {
      s = {
        ...s,
        warnings: [
          ...s.warnings,
          `Frais en ${tx.asset} supérieurs au solde suivi (manque ${round8(shortfall)}).`,
        ],
      };
    }
    return { ...s, lots: remaining };
  }

  // ----- Cession (vente ou swap) : V doit inclure les externals -----
  if (tx.kind === "sell" || tx.kind === "swap") {
    let proceeds: number;
    let bootToCostEur = 0;

    if (tx.kind === "sell") {
      proceeds = netDisposalPrice(tx.cashEur, tx.feesEur);
    } else {
      const swap = swapDisposalProceeds({
        cashEur: tx.cashEur,
        feesEur: tx.feesEur,
        bootEur: tx.bootEur,
        bootKind: tx.bootKind,
      });
      proceeds = swap.proceedsP;
      bootToCostEur = swap.bootToCostEur;

      if (proceeds <= 0 && tx.quantity > 0) {
        const est = portfolioMarkValue(
          [{ asset: tx.asset, quantity: tx.quantity, unitCostEur: 0, acquiredAt: tx.date }],
          tx.date,
          marks,
          series,
          { allowUnitCostFallback: false },
        );
        proceeds = netDisposalPrice(est.value, tx.feesEur);
        if (proceeds <= 0) {
          s = {
            ...s,
            warnings: [
              ...s.warnings,
              `Swap ${tx.asset}→${tx.assetOut ?? "?"} sans valorisation — cession non chiffrée.`,
            ],
          };
        }
      }
    }

    // V = valeur des lots suivis + valeur des détentions externes
    const valued = portfolioMarkValue(s.lots, tx.date, marks, series);
    const externalV = externalValueAt(externals, tx.date);
    let V = round2(valued.value + externalV);
    if (V <= 0) V = Math.max(s.pta, proceeds);
    if (valued.missing.length) {
      s = {
        ...s,
        missingMarks: [...new Set([...s.missingMarks, ...valued.missing])],
        warnings: valued.usedFallback
          ? [
              ...s.warnings,
              `Cours manquant pour [${valued.missing.join(", ")}] à ${tx.date.toISOString().slice(0, 10)} — V approximé (coût ou PTA).`,
            ]
          : s.warnings,
      };
    }

    // Avertissement si V ne contient que les CSV importés
    if ((!externals || externals.length === 0) && !flags.externalWarned) {
      s = {
        ...s,
        warnings: [
          ...s.warnings,
          "Valeur globale V calculée uniquement depuis les CSV importés. Si vous détenez des actifs sur des wallets froids ou des plateformes non importées, renseignez-les (section « Détentions externes ») — sinon la plus-value est inexacte.",
        ],
      };
      flags.externalWarned = true;
    }

    const ptaBefore = s.pta;
    const ptaShare = ptaShareForDisposal(ptaBefore, proceeds, V);
    const pnl = legalPnl(proceeds, ptaShare);

    const { costEur: fifoCost, remaining, shortfall } = fifoConsume(
      s.lots,
      tx.asset,
      tx.quantity,
    );
    if (shortfall > 0) {
      s = {
        ...s,
        warnings: [
          ...s.warnings,
          `Cession de ${tx.quantity} ${tx.asset} supérieure au solde suivi (manque ${round8(shortfall)}). Rapport à vérifier.`,
        ],
      };
    }
    const pnlFifo = round2(proceeds - fifoCost);
    let newPta = round2(Math.max(0, ptaBefore - ptaShare));
    let lots = remaining;

    if (tx.kind === "swap" && tx.assetOut && tx.quantityOut && tx.quantityOut > 0) {
      const costIn = round2(ptaShare + bootToCostEur);
      lots = [
        ...lots,
        {
          asset: tx.assetOut,
          quantity: tx.quantityOut,
          unitCostEur: costIn / tx.quantityOut,
          acquiredAt: tx.date,
          walletId: tx.walletTo,
        },
      ];
      newPta = round2(newPta + costIn);
    }

    if (inYear && proceeds > 0) {
      totals.proceeds = round2(totals.proceeds + proceeds);
      if (pnl >= 0) totals.gains = round2(totals.gains + pnl);
      else totals.losses = round2(totals.losses + Math.abs(pnl));
      totals.fifoNet = round2(totals.fifoNet + pnlFifo);
      sales.push({
        date: tx.date,
        asset: tx.asset,
        quantity: tx.quantity,
        proceedsEur: proceeds,
        feesEur: tx.feesEur,
        ptaShareEur: ptaShare,
        pnlLegalEur: pnl,
        pnlFifoEur: pnlFifo,
        portfolioValueEur: V,
        ptaBeforeEur: ptaBefore,
        eventKind: tx.kind,
      });
    }

    return { ...s, pta: newPta, lots };
  }

  if (tx.kind === "unknown" && !flags.unknownWarned) {
    flags.unknownWarned = true;
    return {
      ...s,
      warnings: [
        ...s.warnings,
        "Des opérations de type « unknown » ont été ignorées. Qualifiez-les avant déclaration.",
      ],
    };
  }

  return s;
}

export function computeYearReport(input: ComputeInput): YearReport {
  const { year, taxRate = DEFAULT_PFU_RATE } = input;
  const marks = { ...(input.marks ?? {}) };
  const series = input.priceSeries;
  const externals = input.externals;
  const ignoreCarry = input.ignorePtaCarry !== false;

  const validation = validateTransactions(input.txs);
  const txs = sortLedger(input.txs).filter((t) => t.date.getFullYear() <= year);

  let state = emptyPortfolioState();
  if (!ignoreCarry && (input.ptaCarryEur ?? 0) > 0) {
    state = { ...state, pta: round2(input.ptaCarryEur ?? 0) };
    state = {
      ...state,
      warnings: [
        ...state.warnings,
        "PTA d'ouverture manuel activé (mode compatibilité). Préférez un historique complet depuis la première acquisition.",
      ],
    };
  }

  const sales: SaleLine[] = [];
  const totals = { proceeds: 0, gains: 0, losses: 0, fifoNet: 0 };
  const flags = {
    depositWarned: false,
    withdrawalWarned: false,
    unknownWarned: false,
    externalWarned: false,
  };

  for (const tx of txs) {
    state = applyTx(state, tx, marks, series, externals, year, sales, totals, flags);
  }

  for (const issue of validation) {
    if (issue.level === "error" || issue.level === "warning") {
      state = {
        ...state,
        warnings: [...state.warnings, `[${issue.code}] ${issue.message}`],
      };
    }
  }

  const netPnl = round2(totals.gains - totals.losses);
  const { taxableEur, exempt } = taxableBaseAfterThreshold(totals.proceeds, netPnl);
  if (exempt && totals.proceeds > 0) {
    state = {
      ...state,
      warnings: [
        ...state.warnings,
        `Seuil d'exonération de ${EXEMPTION_THRESHOLD_EUR} € (somme des prix de cession = ${totals.proceeds} €). Plus-value non imposable.`,
      ],
    };
  }

  const tax = round2(taxableEur * taxRate);

  const byAsset = new Map<string, number>();
  for (const lot of state.lots) {
    byAsset.set(lot.asset, round8((byAsset.get(lot.asset) ?? 0) + lot.quantity));
  }
  const holdings = [...byAsset.entries()].map(([asset, quantity]) => ({
    asset,
    quantity,
    markEur: marks[asset],
  }));

  const errorCount = validation.filter((v) => v.level === "error").length;
  const dataQuality = assessQuality(state.warnings, state.missingMarks, errorCount);

  return {
    year,
    totalProceedsEur: totals.proceeds,
    totalGainsEur: totals.gains,
    totalLossesEur: totals.losses,
    netPnlEur: netPnl,
    taxableEur,
    taxRate,
    taxEur: tax,
    sales,
    ptaEndEur: state.pta,
    holdings,
    warnings: [...new Set(state.warnings)],
    fifoNetPnlEur: totals.fifoNet,
    dataQuality,
    missingMarks: state.missingMarks,
  };
}

export function simulateSale(
  report: YearReport,
  input: SimulateSaleInput,
  marks: Record<string, number> = {},
  externals: ExternalHolding[] = [],
): SimulationResult {
  const assumptions: string[] = [
    "Simulation sur l'état de fin d'année du dernier rapport calculé.",
    "Les cours utilisés sont ceux fournis (marks) — pas une certification fiscale.",
  ];
  const fees = input.feesEur ?? 0;
  const proceeds = netDisposalPrice(input.quantity * input.priceEur, fees);
  const holding = report.holdings.find((h) => h.asset === input.asset);

  if (!holding || holding.quantity < input.quantity - 1e-12) {
    return {
      asset: input.asset,
      quantity: input.quantity,
      proceedsEur: proceeds,
      ptaShareEur: 0,
      pnlLegalEur: 0,
      taxDeltaEur: 0,
      note: "Quantité insuffisante dans le portefeuille.",
      assumptions,
      dataQuality: "incomplete",
    };
  }

  let V = 0;
  const missing: string[] = [];
  for (const h of report.holdings) {
    const m = marks[h.asset] ?? h.markEur ?? 0;
    if (m <= 0) missing.push(h.asset);
    V += h.quantity * m;
  }
  const endOfYear = new Date(report.year, 11, 31);
  V += externalValueAt(externals, endOfYear);
  if (V <= 0) V = Math.max(report.ptaEndEur, proceeds);
  if (missing.length) {
    assumptions.push(`Cours manquants : ${missing.join(", ")}.`);
  }

  const ptaShare = ptaShareForDisposal(report.ptaEndEur, proceeds, V);
  const pnl = legalPnl(proceeds, ptaShare);

  const newNet = round2(report.netPnlEur + pnl);
  const newProceeds = round2(report.totalProceedsEur + proceeds);
  const wasExempt = report.totalProceedsEur <= EXEMPTION_THRESHOLD_EUR;
  const nowExempt = newProceeds <= EXEMPTION_THRESHOLD_EUR;
  const newTaxable = nowExempt ? 0 : Math.max(0, newNet);
  const newTax = round2(newTaxable * report.taxRate);
  const taxDelta = round2(newTax - report.taxEur);

  let note = `PV légale estimée ${pnl >= 0 ? "+" : ""}${pnl.toFixed(2)} €.`;
  if (wasExempt && !nowExempt) {
    note += " Attention : le seuil de 305 € serait dépassé.";
  }

  return {
    asset: input.asset,
    quantity: input.quantity,
    proceedsEur: proceeds,
    ptaShareEur: ptaShare,
    pnlLegalEur: pnl,
    taxDeltaEur: taxDelta,
    note,
    assumptions,
    dataQuality: missing.length ? "review" : "complete",
  };
}

export function buildSuggestions(
  report: YearReport,
  marks: Record<string, number>,
): Suggestion[] {
  const out: Suggestion[] = [];
  for (const h of report.holdings) {
    const mark = marks[h.asset] ?? h.markEur;
    if (mark == null || h.quantity <= 0) continue;
    const sim = simulateSale(
      report,
      { asset: h.asset, quantity: h.quantity, priceEur: mark },
      marks,
    );
    out.push({
      asset: h.asset,
      quantity: h.quantity,
      markEur: mark,
      latentEconomicEur: round2(h.quantity * mark),
      estimatedLegalPnlEur: sim.pnlLegalEur,
      taxDeltaEur: sim.taxDeltaEur,
      reason:
        sim.taxDeltaEur < 0
          ? `Vente totale estimée : économie d'impôt ~ ${Math.abs(sim.taxDeltaEur).toFixed(2)} €`
          : sim.pnlLegalEur < 0
            ? "Moins-value légale estimée (compense d'éventuels gains de l'année)"
            : "Plus-value légale estimée si cession au cours actuel",
    });
  }
  return out.sort((a, b) => a.taxDeltaEur - b.taxDeltaEur);
}
