import { describe, expect, it } from "vitest";
import {
  computeYearReport,
  externalValueAt,
  EXEMPTION_THRESHOLD,
  simulateSale,
} from "../lib/tax/engine";
import {
  netDisposalPrice,
  ptaShareForDisposal,
  legalPnl,
  swapDisposalProceeds,
} from "../lib/tax/french-tax-rules";
import { mergeLedgers } from "../lib/tax/transaction-normalizer";
import { validateTransactions } from "../lib/tax/transaction-validator";
import { officialExampleTxs, demoPortfolioTxs } from "../lib/tax/sample";
import type { ExternalHolding, RawTx } from "../lib/tax/types";

function tx(
  partial: Partial<RawTx> & Pick<RawTx, "id" | "date" | "kind" | "asset" | "quantity">,
): RawTx {
  return {
    cashEur: 0,
    feesEur: 0,
    ...partial,
  };
}

// ---------------------------------------------------------------------------
// Formule légale — composantes
// ---------------------------------------------------------------------------
describe("formule légale — composantes", () => {
  it("P net = brut − frais", () => {
    expect(netDisposalPrice(1000, 25)).toBe(975);
    expect(netDisposalPrice(100, 150)).toBe(0);
  });

  it("quote-part PTA = PTA × P/V plafonnée", () => {
    expect(ptaShareForDisposal(10000, 4000, 20000)).toBe(2000);
    expect(ptaShareForDisposal(10000, 25000, 20000)).toBe(10000);
    expect(ptaShareForDisposal(0, 4000, 20000)).toBe(0);
  });

  it("PV = P − quote-part", () => {
    expect(legalPnl(4000, 2000)).toBe(2000);
    expect(legalPnl(1000, 1500)).toBe(-500);
  });
});

// ---------------------------------------------------------------------------
// 150 VH bis — exemple type
// ---------------------------------------------------------------------------
describe("150 VH bis — exemple type PTA=10000 V=20000 P=4000", () => {
  it("produit PV = 2000 sans report manuel", () => {
    const txs = officialExampleTxs();
    const report = computeYearReport({
      txs,
      year: 2024,
      marks: { BTC: 20000 },
      taxRate: 0.314,
      ignorePtaCarry: true,
    });
    expect(report.sales.length).toBe(1);
    expect(report.sales[0]!.pnlLegalEur).toBe(2000);
    expect(report.netPnlEur).toBe(2000);
    expect(report.taxableEur).toBe(2000);
    expect(report.taxEur).toBe(628);
  });
});

// ---------------------------------------------------------------------------
// Seuil 305 €
// ---------------------------------------------------------------------------
describe("seuil 305 €", () => {
  it("exonère si proceeds <= 305", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "X", quantity: 1, cashEur: 100 }),
      tx({ id: "s", date: new Date("2024-06-01"), kind: "sell", asset: "X", quantity: 1, cashEur: 305 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { X: 305 } });
    expect(r.totalProceedsEur).toBe(305);
    expect(r.taxableEur).toBe(0);
  });

  it("impose si proceeds > 305", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "X", quantity: 1, cashEur: 100 }),
      tx({ id: "s", date: new Date("2024-06-01"), kind: "sell", asset: "X", quantity: 1, cashEur: 305.01 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { X: 305.01 } });
    expect(r.totalProceedsEur).toBeGreaterThan(EXEMPTION_THRESHOLD);
    expect(r.taxableEur).toBeGreaterThan(0);
  });

  it("cumule plusieurs cessions sous le seuil", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "X", quantity: 3, cashEur: 90 }),
      tx({ id: "s1", date: new Date("2024-03-01"), kind: "sell", asset: "X", quantity: 1, cashEur: 100 }),
      tx({ id: "s2", date: new Date("2024-06-01"), kind: "sell", asset: "X", quantity: 1, cashEur: 100 }),
      tx({ id: "s3", date: new Date("2024-09-01"), kind: "sell", asset: "X", quantity: 1, cashEur: 100 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { X: 100 } });
    expect(r.totalProceedsEur).toBe(300);
    expect(r.taxableEur).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Historique global sans double comptage PTA
// ---------------------------------------------------------------------------
describe("historique global sans double comptage PTA", () => {
  it("recalcule 2025 depuis le ledger sans ptaCarry", () => {
    const txs = demoPortfolioTxs();
    const y2024 = computeYearReport({
      txs,
      year: 2024,
      marks: { BTC: 45000, ETH: 2500, SOL: 150 },
      ignorePtaCarry: true,
    });
    const y2025 = computeYearReport({
      txs,
      year: 2025,
      marks: { BTC: 45000, ETH: 1800, SOL: 80 },
      ignorePtaCarry: true,
    });
    expect(y2024.ptaEndEur).toBeGreaterThan(0);
    expect(y2025.sales.length).toBeGreaterThan(0);
    const firstSale2025 = y2025.sales[0]!;
    expect(firstSale2025.ptaBeforeEur).toBeLessThan(y2024.ptaEndEur * 1.5 + 1000);
  });

  it("ignore ptaCarry par défaut même s'il est fourni", () => {
    const txs = officialExampleTxs();
    const r = computeYearReport({
      txs,
      year: 2024,
      marks: { BTC: 20000 },
      ptaCarryEur: 50000,
      ignorePtaCarry: true,
    });
    expect(r.sales[0]!.ptaBeforeEur).toBe(10000);
  });
});

// ---------------------------------------------------------------------------
// FIFO vs legal
// ---------------------------------------------------------------------------
describe("FIFO vs legal", () => {
  it("peut diverger selon l'ordre des lots", () => {
    const txs: RawTx[] = [
      tx({ id: "1", date: new Date("2024-01-01"), kind: "buy", asset: "A", quantity: 1, cashEur: 1000 }),
      tx({ id: "2", date: new Date("2024-02-01"), kind: "buy", asset: "A", quantity: 1, cashEur: 9000 }),
      tx({ id: "3", date: new Date("2024-06-01"), kind: "sell", asset: "A", quantity: 1, cashEur: 10000 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { A: 5000 } });
    expect(r.sales[0]!.pnlLegalEur).toBe(0);
    expect(r.sales[0]!.pnlFifoEur).toBe(9000);
  });
});

// ---------------------------------------------------------------------------
// Frais de cession
// ---------------------------------------------------------------------------
describe("frais de cession", () => {
  it("réduit P sans double soustraction dans le ratio", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "B", quantity: 1, cashEur: 1000 }),
      tx({
        id: "s",
        date: new Date("2024-06-01"),
        kind: "sell",
        asset: "B",
        quantity: 1,
        cashEur: 2000,
        feesEur: 50,
      }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { B: 2000 } });
    expect(r.sales[0]!.proceedsEur).toBe(1950);
    expect(r.sales[0]!.feesEur).toBe(50);
  });
});

// ---------------------------------------------------------------------------
// Swaps
// ---------------------------------------------------------------------------
describe("swaps", () => {
  it("swap sans soulte : cession + nouvel actif au coût ptaShare", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "BTC", quantity: 1, cashEur: 10000 }),
      tx({
        id: "sw",
        date: new Date("2024-06-01"),
        kind: "swap",
        asset: "BTC",
        quantity: 0.5,
        cashEur: 6000,
        assetOut: "ETH",
        quantityOut: 2,
        bootKind: "none",
      }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { BTC: 12000, ETH: 3000 } });
    expect(r.sales.length).toBe(1);
    expect(r.sales[0]!.eventKind).toBe("swap");
    const eth = r.holdings.find((h) => h.asset === "ETH");
    expect(eth?.quantity).toBe(2);
  });

  it("swap avec soulte reçue augmente P", () => {
    const base = swapDisposalProceeds({ cashEur: 1000, feesEur: 0, bootEur: 100, bootKind: "received" });
    expect(base.proceedsP).toBe(1100);
  });

  it("swap avec soulte versée ajoute au coût du bien reçu", () => {
    const base = swapDisposalProceeds({ cashEur: 1000, feesEur: 0, bootEur: 100, bootKind: "paid" });
    expect(base.proceedsP).toBe(1000);
    expect(base.bootToCostEur).toBe(100);
  });
});

// ---------------------------------------------------------------------------
// Transferts et wallets
// ---------------------------------------------------------------------------
describe("transferts et wallets", () => {
  it("transfert interne ne crée ni cession ni variation de PTA", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "BTC", quantity: 1, cashEur: 10000 }),
      tx({
        id: "t",
        date: new Date("2024-03-01"),
        kind: "transfer_out",
        asset: "BTC",
        quantity: 1,
        walletFrom: "binance",
        walletTo: "ledger",
      }),
      tx({
        id: "ti",
        date: new Date("2024-03-02"),
        kind: "transfer_in",
        asset: "BTC",
        quantity: 1,
        walletFrom: "binance",
        walletTo: "ledger",
      }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { BTC: 10000 } });
    expect(r.sales.length).toBe(0);
    expect(r.ptaEndEur).toBe(10000);
    expect(r.holdings.find((h) => h.asset === "BTC")?.quantity).toBe(1);
  });

  it("withdrawal ne détruit plus les lots par défaut", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "ETH", quantity: 2, cashEur: 4000 }),
      tx({ id: "w", date: new Date("2024-04-01"), kind: "withdrawal", asset: "ETH", quantity: 2 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { ETH: 2000 } });
    expect(r.holdings.find((h) => h.asset === "ETH")?.quantity).toBe(2);
    expect(r.ptaEndEur).toBe(4000);
  });
});

// ---------------------------------------------------------------------------
// Acquisitions multiples et vente partielle
// ---------------------------------------------------------------------------
describe("acquisitions multiples et vente partielle", () => {
  it("achat simple puis vente totale", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "SOL", quantity: 10, cashEur: 1000 }),
      tx({ id: "s", date: new Date("2024-07-01"), kind: "sell", asset: "SOL", quantity: 10, cashEur: 1500 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { SOL: 150 } });
    expect(r.sales[0]!.pnlLegalEur).toBe(500);
    expect(r.holdings.find((h) => h.asset === "SOL")).toBeUndefined();
  });

  it("vente partielle conserve le reliquat", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "SOL", quantity: 10, cashEur: 1000 }),
      tx({ id: "s", date: new Date("2024-07-01"), kind: "sell", asset: "SOL", quantity: 4, cashEur: 600 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { SOL: 150 } });
    expect(r.holdings.find((h) => h.asset === "SOL")?.quantity).toBe(6);
  });
});

// ---------------------------------------------------------------------------
// Moins-value et compensation intra-année
// ---------------------------------------------------------------------------
describe("moins-value et compensation intra-année", () => {
  it("compense gain et perte sur la même année", () => {
    const txs: RawTx[] = [
      tx({ id: "b1", date: new Date("2024-01-01"), kind: "buy", asset: "A", quantity: 1, cashEur: 100 }),
      tx({ id: "b2", date: new Date("2024-01-02"), kind: "buy", asset: "B", quantity: 1, cashEur: 100 }),
      tx({ id: "s1", date: new Date("2024-06-01"), kind: "sell", asset: "A", quantity: 1, cashEur: 300 }),
      tx({ id: "s2", date: new Date("2024-07-01"), kind: "sell", asset: "B", quantity: 1, cashEur: 50 }),
    ];
    const r = computeYearReport({
      txs,
      year: 2024,
      marks: { A: 300, B: 50 },
    });
    expect(r.totalGainsEur).toBeGreaterThan(0);
    expect(r.totalLossesEur).toBeGreaterThan(0);
    expect(r.netPnlEur).toBe(r.totalGainsEur - r.totalLossesEur);
  });
});

// ---------------------------------------------------------------------------
// Événements particuliers
// ---------------------------------------------------------------------------
describe("événements particuliers", () => {
  it("reward augmente le PTA", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "SOL", quantity: 10, cashEur: 1000 }),
      tx({ id: "r", date: new Date("2024-06-01"), kind: "reward", asset: "SOL", quantity: 1, cashEur: 80 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { SOL: 80 } });
    expect(r.ptaEndEur).toBe(1080);
    expect(r.holdings.find((h) => h.asset === "SOL")?.quantity).toBe(11);
  });

  it("staking/reward sans valeur → warning", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "SOL", quantity: 10, cashEur: 1000 }),
      tx({ id: "r", date: new Date("2024-06-01"), kind: "reward", asset: "SOL", quantity: 1, cashEur: 0 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { SOL: 80 } });
    expect(r.warnings.some((w) => /Récompense|staking|airdrop/i.test(w))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Vente supérieure au solde
// ---------------------------------------------------------------------------
describe("vente supérieure au solde", () => {
  it("signale un shortfall", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "X", quantity: 1, cashEur: 100 }),
      tx({ id: "s", date: new Date("2024-06-01"), kind: "sell", asset: "X", quantity: 2, cashEur: 400 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { X: 200 } });
    expect(r.warnings.some((w) => /supérieure au solde|manque/i.test(w))).toBe(true);
    expect(r.dataQuality).not.toBe("complete");
  });
});

// ---------------------------------------------------------------------------
// Déduplication ledger
// ---------------------------------------------------------------------------
describe("déduplication ledger", () => {
  it("mergeLedgers élimine les doublons externalId", () => {
    const a: RawTx[] = [
      tx({
        id: "1",
        date: new Date("2024-01-01"),
        kind: "buy",
        asset: "BTC",
        quantity: 1,
        cashEur: 1000,
        externalId: "ext-1",
        source: "binance",
      }),
    ];
    const b: RawTx[] = [
      tx({
        id: "2",
        date: new Date("2024-01-01"),
        kind: "buy",
        asset: "BTC",
        quantity: 1,
        cashEur: 1000,
        externalId: "ext-1",
        source: "binance",
      }),
    ];
    expect(mergeLedgers(a, b)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
describe("validation", () => {
  it("détecte quantité négative", () => {
    const issues = validateTransactions([
      tx({ id: "bad", date: new Date("2024-01-01"), kind: "buy", asset: "X", quantity: -1 }),
    ]);
    expect(issues.some((i) => i.code === "NEGATIVE_QTY")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Simulateur
// ---------------------------------------------------------------------------
describe("simulateur", () => {
  it("estime un delta d'impôt avec hypothèses", () => {
    const txs = officialExampleTxs();
    const report = computeYearReport({
      txs,
      year: 2024,
      marks: { BTC: 20000 },
    });
    const sim = simulateSale(report, { asset: "BTC", quantity: 0.1, priceEur: 25000 }, { BTC: 20000 });
    expect(sim.assumptions.length).toBeGreaterThan(0);
    expect(sim.dataQuality).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Multi-années 2024-2026
// ---------------------------------------------------------------------------
describe("multi-années 2024-2026", () => {
  it("rejoue 2026 depuis l'historique complet", () => {
    const txs: RawTx[] = [
      ...demoPortfolioTxs(),
      tx({
        id: "26",
        date: new Date("2026-03-01"),
        kind: "sell",
        asset: "SOL",
        quantity: 5,
        cashEur: 500,
      }),
    ];
    const r = computeYearReport({
      txs,
      year: 2026,
      marks: { BTC: 50000, ETH: 2000, SOL: 100 },
      ignorePtaCarry: true,
    });
    expect(r.year).toBe(2026);
    expect(r.sales.length).toBeGreaterThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------
// Dépôt externe et qualité
// ---------------------------------------------------------------------------
describe("dépôt externe et qualité", () => {
  it("dépôt sans coût produit dataQuality review", () => {
    const txs: RawTx[] = [
      tx({ id: "d", date: new Date("2024-01-01"), kind: "deposit", asset: "BTC", quantity: 0.5, cashEur: 0 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { BTC: 40000 } });
    expect(r.warnings.length).toBeGreaterThan(0);
    expect(["review", "incomplete"]).toContain(r.dataQuality);
  });
});

// ---------------------------------------------------------------------------
// Frais en crypto
// ---------------------------------------------------------------------------
describe("frais en crypto", () => {
  it("réduit la quantité sans baisser le PTA", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "ETH", quantity: 1, cashEur: 2000 }),
      tx({ id: "f", date: new Date("2024-02-01"), kind: "fee", asset: "ETH", quantity: 0.01 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { ETH: 2000 } });
    expect(r.ptaEndEur).toBe(2000);
    expect(r.holdings.find((h) => h.asset === "ETH")!.quantity).toBeCloseTo(0.99, 6);
  });
});

// ---------------------------------------------------------------------------
// Achat multi-exchanges
// ---------------------------------------------------------------------------
describe("achat multi-exchanges", () => {
  it("consolide BTC acheté sur deux sources", () => {
    const txs: RawTx[] = [
      tx({ id: "b1", date: new Date("2024-01-01"), kind: "buy", asset: "BTC", quantity: 0.3, cashEur: 9000, source: "binance" }),
      tx({ id: "b2", date: new Date("2024-02-01"), kind: "buy", asset: "BTC", quantity: 0.2, cashEur: 7000, source: "kraken" }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { BTC: 40000 } });
    expect(r.ptaEndEur).toBe(16000);
    expect(r.holdings.find((h) => h.asset === "BTC")?.quantity).toBeCloseTo(0.5, 8);
  });
});

// ---------------------------------------------------------------------------
// Unknown ignoré
// ---------------------------------------------------------------------------
describe("unknown ignoré", () => {
  it("n'impacte pas le PTA", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "X", quantity: 1, cashEur: 100 }),
      tx({ id: "u", date: new Date("2024-02-01"), kind: "unknown", asset: "X", quantity: 1 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { X: 100 } });
    expect(r.ptaEndEur).toBe(100);
    expect(r.warnings.some((w) => /unknown/i.test(w))).toBe(true);
  });
});

// ===========================================================================
// NOUVEAUX TESTS — points du commentaire Reddit (150 VH bis)
// ===========================================================================

// ---------------------------------------------------------------------------
// Point 1 : la valeur globale V doit inclure les wallets froids et
// plateformes non importées. Sinon V est sous-estimé et la PV est inexacte.
// ---------------------------------------------------------------------------
describe("détentions externes (valeur globale V)", () => {
  it("inclut les wallets externes dans V (patch Reddit)", () => {
    // Achat 1 BTC à 20k en 2023
    // Vente 0.5 BTC à 60k en 2024
    // Wallet externe : 1 BTC valorisé 40k au 2024-01-01
    // V attendu = 0.5 * 60k (interne) + 40k (externe) = 70k
    // ptaShare = 10000 * (30000 / 70000) ≈ 4285.71
    // PV = 30000 − 4285.71 = 25714.29
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2023-01-01"), kind: "buy", asset: "BTC", quantity: 1, cashEur: 20000 }),
      tx({ id: "s", date: new Date("2024-06-01"), kind: "sell", asset: "BTC", quantity: 0.5, cashEur: 30000 }),
    ];
    const externals: ExternalHolding[] = [
      {
        id: "e1",
        label: "Ledger",
        asset: "BTC",
        quantity: 1,
        valueEur: 40000,
        asOf: new Date("2024-01-01"),
      },
    ];
    const r = computeYearReport({
      txs,
      year: 2024,
      marks: { BTC: 60000 },
      externals,
    });
    expect(r.sales[0]!.portfolioValueEur).toBeCloseTo(70000, 2);
    expect(r.sales[0]!.pnlLegalEur).toBeCloseTo(25714.29, 2);
  });

  it("sans externals, V = lots internes seulement (et warning)", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "BTC", quantity: 1, cashEur: 20000 }),
      tx({ id: "s", date: new Date("2024-06-01"), kind: "sell", asset: "BTC", quantity: 0.5, cashEur: 30000 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { BTC: 60000 } });
    // V = 0.5 * 60k = 30000 seulement
    expect(r.sales[0]!.portfolioValueEur).toBe(30000);
    expect(
      r.warnings.some((w) => /CSV importés|détentions externes|inexact/i.test(w)),
    ).toBe(true);
  });

  it("un snapshot postérieur à la cession est ignoré", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "BTC", quantity: 1, cashEur: 20000 }),
      tx({ id: "s", date: new Date("2024-06-01"), kind: "sell", asset: "BTC", quantity: 0.5, cashEur: 30000 }),
    ];
    const externals: ExternalHolding[] = [
      {
        id: "e1",
        label: "Ledger",
        asset: "BTC",
        quantity: 1,
        valueEur: 40000,
        asOf: new Date("2025-01-01"), // après la cession → ignoré
      },
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { BTC: 60000 }, externals });
    expect(r.sales[0]!.portfolioValueEur).toBe(30000);
  });

  it("externalValueAt prend le snapshot le plus récent <= date", () => {
    const externals: ExternalHolding[] = [
      { id: "e1", label: "L", asset: "BTC", quantity: 1, valueEur: 40000, asOf: new Date("2024-01-01") },
      { id: "e2", label: "L", asset: "BTC", quantity: 1, valueEur: 80000, asOf: new Date("2025-01-01") },
    ];
    expect(externalValueAt(externals, new Date("2024-06-01"))).toBe(40000);
    expect(externalValueAt(externals, new Date("2025-06-01"))).toBe(80000);
    expect(externalValueAt(undefined, new Date("2024-06-01"))).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Point 2 : le prix d'acquisition global doit être décrémenté à chaque
// vente imposable, sinon les ventes suivantes sont fausses.
// ---------------------------------------------------------------------------
describe("décrément du PTA après chaque vente", () => {
  it("deux ventes successives : le PTA baisse à chaque fois", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "BTC", quantity: 1, cashEur: 20000 }),
      tx({ id: "s1", date: new Date("2024-02-01"), kind: "sell", asset: "BTC", quantity: 0.2, cashEur: 12000 }),
      tx({ id: "s2", date: new Date("2024-03-01"), kind: "sell", asset: "BTC", quantity: 0.2, cashEur: 12000 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { BTC: 60000 } });

    expect(r.sales).toHaveLength(2);
    // La 2e vente part d'un PTA déjà diminué par la 1re
    expect(r.sales[1]!.ptaBeforeEur).toBeLessThan(r.sales[0]!.ptaBeforeEur);
    expect(r.ptaEndEur).toBeLessThan(20000);

    // Vérification numérique : PTA0 = 20000, V = 60000 (1 BTC à 60k)
    // Vente 1 : ptaShare = 20000 × (12000/60000) = 4000 → PTA = 16000
    // Vente 2 : ptaShare = 16000 × (12000/36000) ≈ 5333.33 → PTA ≈ 10666.67
    expect(r.sales[0]!.ptaShareEur).toBeCloseTo(4000, 2);
    expect(r.sales[1]!.ptaBeforeEur).toBeCloseTo(16000, 2);
    expect(r.ptaEndEur).toBeCloseTo(10666.67, 2);
  });
});

// ---------------------------------------------------------------------------
// Point 3 : swap crypto↔crypto (stablecoins compris) = cession imposable
// au 150 VH bis. Le commentateur se trompe sur ce point, mais on verrouille
// le comportement (et notamment le passage au seuil 305 €).
// ---------------------------------------------------------------------------
describe("swap et seuil 305 €", () => {
  it("un swap compte dans le total des cessions (base du seuil)", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "BTC", quantity: 1, cashEur: 10000 }),
      tx({
        id: "sw",
        date: new Date("2024-06-01"),
        kind: "swap",
        asset: "BTC",
        quantity: 0.5,
        cashEur: 200, // petit swap
        assetOut: "ETH",
        quantityOut: 1,
        bootKind: "none",
      }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { BTC: 400, ETH: 200 } });
    // Le swap est bien une cession : il entre dans totalProceeds
    expect(r.totalProceedsEur).toBe(200);
    expect(r.taxableEur).toBe(0); // sous le seuil
  });

  it("deux swaps dépassent le seuil → imposable", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "BTC", quantity: 1, cashEur: 10000 }),
      tx({ id: "sw1", date: new Date("2024-03-01"), kind: "swap", asset: "BTC", quantity: 0.5, cashEur: 200, assetOut: "ETH", quantityOut: 1 }),
      tx({ id: "sw2", date: new Date("2024-06-01"), kind: "swap", asset: "BTC", quantity: 0.5, cashEur: 200, assetOut: "ETH", quantityOut: 1 }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { BTC: 400, ETH: 200 } });
    expect(r.totalProceedsEur).toBe(400);
    expect(r.taxableEur).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Point 5 : les frais se déduisent du prix de cession — y compris sur swap.
// ---------------------------------------------------------------------------
describe("frais sur swap", () => {
  it("les frais réduisent P du swap", () => {
    const txs: RawTx[] = [
      tx({ id: "b", date: new Date("2024-01-01"), kind: "buy", asset: "BTC", quantity: 1, cashEur: 10000 }),
      tx({
        id: "sw",
        date: new Date("2024-06-01"),
        kind: "swap",
        asset: "BTC",
        quantity: 1,
        cashEur: 20000,
        feesEur: 100,
        assetOut: "ETH",
        quantityOut: 5,
      }),
    ];
    const r = computeYearReport({ txs, year: 2024, marks: { BTC: 20000, ETH: 4000 } });
    expect(r.sales[0]!.proceedsEur).toBe(19900); // 20000 − 100
    expect(r.sales[0]!.feesEur).toBe(100);
  });
});

// ---------------------------------------------------------------------------
// Simulateur avec détentions externes
// ---------------------------------------------------------------------------
describe("simulateur avec détentions externes", () => {
  it("inclut les externals dans V de la simulation", () => {
    const txs = officialExampleTxs();
    const externals: ExternalHolding[] = [
      { id: "e1", label: "L", asset: "BTC", quantity: 1, valueEur: 20000, asOf: new Date("2024-01-01") },
    ];
    const report = computeYearReport({
      txs,
      year: 2024,
      marks: { BTC: 20000 },
      externals,
    });
    const sim = simulateSale(
      report,
      { asset: "BTC", quantity: 0.1, priceEur: 25000 },
      { BTC: 25000 },
      externals,
    );
    expect(sim.dataQuality).toBe("complete");
    expect(sim.pnlLegalEur).toBeDefined();
  });
});
