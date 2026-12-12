/** Types du moteur fiscal Folio — art. 150 VH bis CGI */

export type TxKind =
  | "buy"
  | "sell"
  | "deposit"
  | "withdrawal"
  | "transfer_in"
  | "transfer_out"
  | "swap"
  | "fee"
  | "reward"
  | "unknown";

export type SwapBootKind = "none" | "received" | "paid";
export type Reliability = "high" | "medium" | "low" | "unknown";
export type DataQuality = "complete" | "review" | "incomplete";

export interface RawTx {
  id: string;
  date: Date;
  kind: TxKind;
  asset: string;
  quantity: number;
  cashEur: number;
  feesEur: number;
  assetOut?: string;
  quantityOut?: number;
  bootEur?: number;
  bootKind?: SwapBootKind;
  walletFrom?: string;
  walletTo?: string;
  externalId?: string;
  note?: string;
  source?: string;
  validationStatus?: "validated" | "pending" | "rejected";
}

/**
 * Détention externe non importée (wallet froid, plateforme non connectée, etc.).
 * Sert uniquement à corriger la valeur globale V dans le calcul 150 VH bis.
 * Ne crée PAS de lot fiscal (pas de PTA) : c'est un snapshot de valeur.
 */
export interface ExternalHolding {
  id: string;
  label: string;
  asset: string;
  quantity: number;
  /** Valeur EUR saisie manuellement au moment du snapshot */
  valueEur: number;
  /** Date du snapshot (utilisée pour trouver la valeur <= date de cession) */
  asOf: Date;
}

export interface HoldingLot {
  asset: string;
  quantity: number;
  unitCostEur: number;
  acquiredAt: Date;
  walletId?: string;
}

export interface SaleLine {
  date: Date;
  asset: string;
  quantity: number;
  proceedsEur: number;
  feesEur: number;
  ptaShareEur: number;
  pnlLegalEur: number;
  pnlFifoEur: number;
  /** V = lots internes + externals */
  portfolioValueEur: number;
  ptaBeforeEur: number;
  eventKind?: "sell" | "swap";
}

export interface YearReport {
  year: number;
  totalProceedsEur: number;
  totalGainsEur: number;
  totalLossesEur: number;
  netPnlEur: number;
  taxableEur: number;
  taxRate: number;
  taxEur: number;
  sales: SaleLine[];
  ptaEndEur: number;
  holdings: { asset: string; quantity: number; markEur?: number }[];
  warnings: string[];
  fifoNetPnlEur: number;
  dataQuality: DataQuality;
  missingMarks: string[];
}

export interface ComputeInput {
  txs: RawTx[];
  year: number;
  /** @deprecated conservé pour compat tests legacy */
  ptaCarryEur?: number;
  ignorePtaCarry?: boolean;
  marks?: Record<string, number>;
  priceSeries?: PricePoint[];
  taxRate?: number;
  /** Détentions externes (wallets froids, plateformes non importées) */
  externals?: ExternalHolding[];
}

export interface PricePoint {
  asset: string;
  date: Date;
  priceEur: number;
  source?: string;
  reliability?: Reliability;
}

export interface SimulateSaleInput {
  asset: string;
  quantity: number;
  priceEur: number;
  feesEur?: number;
}

export interface SimulationResult {
  asset: string;
  quantity: number;
  proceedsEur: number;
  ptaShareEur: number;
  pnlLegalEur: number;
  taxDeltaEur: number;
  note: string;
  assumptions: string[];
  dataQuality: DataQuality;
}

export interface Suggestion {
  asset: string;
  quantity: number;
  markEur: number;
  latentEconomicEur: number;
  estimatedLegalPnlEur: number;
  taxDeltaEur: number;
  reason: string;
}

export interface TaxYearDossier {
  year: number;
  txs: RawTx[];
  ptaCarryInEur: number;
  marks: Record<string, number>;
  report?: YearReport;
  updatedAt: string;
}

export interface WalletAccount {
  id: string;
  label: string;
  kind: "exchange" | "self_custody" | "other";
  exchangeId?: string;
}

export interface VaultData {
  version: 1 | 2;
  email: string;
  dossiers: Record<number, TaxYearDossier>;
  ledger?: RawTx[];
  wallets?: WalletAccount[];
  pricePoints?: PricePoint[];
  /** Nouveau : détentions externes pour la valeur globale V */
  externals?: ExternalHolding[];
  exchangeCredentials?: import("../exchanges/types").ExchangeCredentials[];
  foreignAccounts?: import("../forms/form-3916bis").ForeignAccount[];
  createdAt: string;
  updatedAt: string;
}

export interface ValidationIssue {
  level: "error" | "warning" | "info";
  code: string;
  message: string;
  txId?: string;
}
