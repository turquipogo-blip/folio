/** Jeu d'exemple + cas officiel 10000 / 20000 / 4000 */

import type { RawTx } from "./types";

function d(iso: string): Date {
  return new Date(iso);
}

/** Exemple officiel simplifié : PTA=10000, V=20000, P=4000 → PV=2000 */
export function officialExampleTxs(): RawTx[] {
  return [
    {
      id: "ex-buy",
      date: d("2024-01-15T10:00:00Z"),
      kind: "buy",
      asset: "BTC",
      quantity: 1,
      cashEur: 10000,
      feesEur: 0,
      source: "sample",
    },
    {
      id: "ex-sell",
      date: d("2024-06-20T10:00:00Z"),
      kind: "sell",
      asset: "BTC",
      quantity: 0.2,
      cashEur: 4000,
      feesEur: 0,
      source: "sample",
    },
  ];
}

export const SAMPLE_MARKS_2024: Record<string, number> = {
  BTC: 20000, // pour V = 20000 au moment de la vente si 1 BTC
};

export function demoPortfolioTxs(): RawTx[] {
  return [
    {
      id: "1",
      date: d("2024-02-01T12:00:00Z"),
      kind: "buy",
      asset: "BTC",
      quantity: 0.5,
      cashEur: 20000,
      feesEur: 10,
      source: "sample",
    },
    {
      id: "2",
      date: d("2024-03-10T12:00:00Z"),
      kind: "buy",
      asset: "ETH",
      quantity: 5,
      cashEur: 12000,
      feesEur: 5,
      source: "sample",
    },
    {
      id: "3",
      date: d("2024-07-01T12:00:00Z"),
      kind: "buy",
      asset: "SOL",
      quantity: 50,
      cashEur: 8000,
      feesEur: 5,
      source: "sample",
    },
    {
      id: "4",
      date: d("2024-09-15T12:00:00Z"),
      kind: "sell",
      asset: "ETH",
      quantity: 2,
      cashEur: 7000,
      feesEur: 8,
      source: "sample",
    },
    {
      id: "5",
      date: d("2025-01-20T12:00:00Z"),
      kind: "sell",
      asset: "BTC",
      quantity: 0.1,
      cashEur: 9000,
      feesEur: 10,
      source: "sample",
    },
    {
      id: "6",
      date: d("2025-06-01T12:00:00Z"),
      kind: "reward",
      asset: "SOL",
      quantity: 2,
      cashEur: 300,
      feesEur: 0,
      source: "sample",
    },
  ];
}

export const DEMO_MARKS: Record<string, number> = {
  BTC: 45000,
  ETH: 1800,
  SOL: 80,
};

/** CSV générique d'exemple */
export const SAMPLE_CSV = `Date;Operation;Actif;Quantite;Total;Frais
01/02/2024;Achat;BTC;0.5;20000;10
10/03/2024;Achat;ETH;5;12000;5
01/07/2024;Achat;SOL;50;8000;5
15/09/2024;Vente;ETH;2;7000;8
20/01/2025;Vente;BTC;0.1;9000;10
01/06/2025;Reward;SOL;2;300;0
`;
