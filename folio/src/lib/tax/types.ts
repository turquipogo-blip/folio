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

/** Qualification fiscale d'un swap (soulte = boot en EUR) */
export type SwapBootKind = "none" | "received" | "paid";

/** Niveau de fiabilité d'un cours ou d'une transaction */
export type Reliability = "high" | "medium" | "low" | "unknown";

/** Qualité globale des données pour un rapport */
export type DataQuality = "complete" | "review" | "incomplete";

export interface RawTx {
  id: string;
  date: Date;
  kind: TxKind;
  asset: string;
  quantity: number;
  /** Contrepartie en EUR (brut si frais séparés) */
  cashEur: number;
  /** Frais en EUR liés à l'opération */
  feesEur: number;
  /** Actif reçu en cas de swap */
  assetOut?: string;
  quantityOut?: number;
  /** Soulte en EUR pour un swap (positive) */
  bootEur?: number;
  /** Nature de la soulte */
  bootKind?: SwapBootKind;
  /** Wallet / compte source (optionnel) */
  walletFrom?: string;
  /** Wallet / compte destination (optionnel) */
  walletTo?: string;
  /** Empreinte stable pour déduplication (exchange id, tx hash…) */
  externalId?: string;
  note?: string;
  source?: string;
  /** Validation manuelle */
  validationStatus?: "validated" | "pending" | "rejected";
}

export interface HoldingLot {
  asset: string;
  quantity: number;
  /** Coût d'acquisition unitaire EUR (vue économique / FIFO) */
  unitCostEur: number;
  acquiredAt: Date;
  walletId?: string;
}

export interface SaleLine {
  date: Date;
  asset: string;
  quantity: number;
  /** Prix de cession net de frais de cession (P) */
  proceedsEur: number;
  /** Frais de cession déduits pour obtenir P */
  feesEur: number;
  /** Quote-part du PTA imputée */
  ptaShareEur: number;
  /** Plus ou moins-value légale */
  pnlLegalEur: number;
  /** P&L FIFO économique (indicatif) */
  pnlFifoEur: number;
  /** Valeur globale du portefeuille juste avant cession (V) */
  portfolioValueEur: number;
  /** PTA avant cession */
  ptaBeforeEur: number;
  /** Type d'événement */
  eventKind?: "sell" | "swap";
}

export interface YearReport {
  year: number;
  totalProceedsEur: number;
  totalGainsEur: number;
  totalLossesEur: number;
  /** Résultat net légal (gains − pertes de l'année) */
  netPnlEur: number;
  /** Imposable après seuil 305 € */
  taxableEur: number;
  taxRate: number;
  taxEur: number;
  sales: SaleLine[];
  /** PTA en fin d'année (dérivé de l'historique, pas d'un report manuel) */
  ptaEndEur: number;
  holdings: { asset: string; quantity: number; markEur?: number }[];
  warnings: string[];
  fifoNetPnlEur: number;
  /** Qualité des données ayant servi au calcul */
  dataQuality: DataQuality;
  /** Cours manquants ou approximations utilisées */
  missingMarks: string[];
}

export interface ComputeInput {
  /** Historique global (toutes années) — source de vérité */
  txs: RawTx[];
  year: number;
  /**
   * @deprecated Ne plus utiliser comme source de vérité.
   * Conservé uniquement pour compatibilité coffres v1 / tests legacy.
   * Ignoré si `ignorePtaCarry` est true (défaut) et que l'historique
   * contient des acquisitions antérieures à `year`.
   */
  ptaCarryEur?: number;
  /** Si true (défaut), le PTA part de 0 et se reconstruit depuis les txs. */
  ignorePtaCarry?: boolean;
  /** Cours par actif (idéalement à la date de chaque cession) */
  marks?: Record<string, number>;
  /** Cours historiques datés (prioritaires sur marks plats) */
  priceSeries?: PricePoint[];
  taxRate?: number;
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

/** Dossier fiscal annuel (cache de rapport + marks UI) */
export interface TaxYearDossier {
  year: number;
  /** @deprecated txs annuelles — préférer vault.ledger */
  txs: RawTx[];
  /** @deprecated report manuel PTA — le moteur reconstruit depuis le ledger */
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
  /** 1 = dossiers annuels seuls ; 2 = ledger global + dossiers cache */
  version: 1 | 2;
  email: string;
  dossiers: Record<number, TaxYearDossier>;
  /** Ledger global (v2) */
  ledger?: RawTx[];
  wallets?: WalletAccount[];
  pricePoints?: PricePoint[];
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
