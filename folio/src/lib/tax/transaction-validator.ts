/**
 * Validation des transactions avant calcul fiscal.
 */

import type { RawTx, ValidationIssue } from "./types";

export function validateTransactions(txs: RawTx[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const seenExt = new Map<string, string>();
  const seenId = new Set<string>();

  for (const tx of txs) {
    if (seenId.has(tx.id)) {
      issues.push({
        level: "error",
        code: "DUPLICATE_ID",
        message: `Identifiant interne dupliqué : ${tx.id}`,
        txId: tx.id,
      });
    }
    seenId.add(tx.id);

    if (tx.externalId) {
      const key = `${tx.source ?? ""}:${tx.externalId}`;
      const prev = seenExt.get(key);
      if (prev) {
        issues.push({
          level: "warning",
          code: "DUPLICATE_EXTERNAL",
          message: `Transaction potentiellement dupliquée (externalId ${tx.externalId}).`,
          txId: tx.id,
        });
      } else {
        seenExt.set(key, tx.id);
      }
    }

    if (Number.isNaN(tx.date.getTime())) {
      issues.push({
        level: "error",
        code: "INVALID_DATE",
        message: "Date invalide.",
        txId: tx.id,
      });
    }

    if (tx.quantity < 0) {
      issues.push({
        level: "error",
        code: "NEGATIVE_QTY",
        message: `Quantité négative (${tx.quantity}) sur ${tx.asset}.`,
        txId: tx.id,
      });
    }

    if (tx.kind === "unknown") {
      issues.push({
        level: "warning",
        code: "UNKNOWN_KIND",
        message: "Type d'opération non reconnu — ignoré par le moteur jusqu'à qualification.",
        txId: tx.id,
      });
    }

    if (tx.kind === "swap" && (!tx.assetOut || !tx.quantityOut)) {
      issues.push({
        level: "warning",
        code: "SWAP_INCOMPLETE",
        message: "Swap sans actif/quantité reçus — traitement partiel.",
        txId: tx.id,
      });
    }

    if ((tx.kind === "deposit" || tx.kind === "reward") && tx.cashEur <= 0 && tx.quantity > 0) {
      issues.push({
        level: "warning",
        code: "ZERO_COST_ACQUISITION",
        message: `Acquisition ${tx.kind} sans valeur EUR — PTA potentiellement sous-évalué.`,
        txId: tx.id,
      });
    }

    if (tx.kind === "sell" && tx.cashEur <= 0) {
      issues.push({
        level: "warning",
        code: "SELL_NO_PROCEEDS",
        message: "Vente sans prix de cession EUR.",
        txId: tx.id,
      });
    }
  }

  return issues;
}

/** Empreinte stable pour fusion / déduplication */
export function txFingerprint(tx: RawTx): string {
  if (tx.externalId) return `${tx.source ?? "x"}:${tx.externalId}`;
  const t = tx.date instanceof Date ? tx.date.toISOString() : String(tx.date);
  return [t, tx.kind, tx.asset, tx.quantity, tx.cashEur, tx.feesEur, tx.assetOut ?? "", tx.quantityOut ?? ""].join("|");
}
