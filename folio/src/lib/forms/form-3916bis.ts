/**
 * Aide à la déclaration des comptes d'actifs numériques ouverts à l'étranger
 * (formulaire 3916-bis / case dédiée selon millésime).
 *
 * Document d'aide — à reporter sur le formulaire officiel DGFiP.
 */

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { ExchangeCredentials } from "../exchanges/types";

export interface ForeignAccount {
  id: string;
  /** Désignation (ex. Binance, Kraken, Ledger…) */
  designation: string;
  /** Organisme gestionnaire */
  organism: string;
  /** Adresse / pays de l'organisme */
  address: string;
  countryCode: string;
  /** N° de compte, email, UID, etc. */
  accountNumber: string;
  /** Date d'ouverture (ISO ou JJ/MM/AAAA) */
  openedOn: string;
  /** Date de clôture si applicable */
  closedOn?: string;
  /** Type : exchange, wallet custodial, etc. */
  kind: "exchange" | "wallet" | "other";
  notes?: string;
}

export function accountsFromCredentials(creds: ExchangeCredentials[]): ForeignAccount[] {
  return creds.map((c) => ({
    id: `acc-${c.exchange}-${c.createdAt}`,
    designation: c.label || c.exchange,
    organism: c.exchange === "binance" ? "Binance" : c.exchange === "kraken" ? "Kraken" : "Coinbase",
    address: "",
    countryCode: c.countryCode || "",
    accountNumber: c.accountRef || "(à compléter — UID / e-mail du compte)",
    openedOn: c.createdAt.slice(0, 10),
    kind: "exchange" as const,
  }));
}

function safe(text: string): string {
  return text
    .replace(/€/g, "EUR")
    .replace(/—/g, "-")
    .replace(/’/g, "'")
    .replace(/[àâä]/g, "a")
    .replace(/[éèêë]/g, "e")
    .replace(/[îï]/g, "i")
    .replace(/[ôö]/g, "o")
    .replace(/[ùûü]/g, "u")
    .replace(/ç/g, "c")
    .replace(/œ/g, "oe");
}

export async function build3916BisPdf(
  accounts: ForeignAccount[],
  opts?: { year?: number; declarant?: string },
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pageSize: [number, number] = [595.28, 841.89];
  let page = doc.addPage(pageSize);
  let y = 800;
  const left = 40;

  const line = (txt: string, bold = false, size = 10) => {
    if (y < 50) {
      page = doc.addPage(pageSize);
      y = 800;
    }
    page.drawText(safe(txt).slice(0, 110), {
      x: left,
      y,
      size,
      font: bold ? fontBold : font,
      color: rgb(0.1, 0.1, 0.1),
    });
    y -= size + 4;
  };

  const year = opts?.year ?? new Date().getFullYear() - 1;
  line(`Folio - Aide formulaire 3916-bis - Annee ${year}`, true, 14);
  y -= 4;
  line("Declaration des comptes d'actifs numeriques ouverts, detenus, utilises ou clos a l'etranger.", false, 9);
  line("Document d'aide uniquement — a reporter sur le formulaire officiel DGFiP.", false, 9);
  if (opts?.declarant) line(`Declarant : ${opts.declarant}`, false, 9);
  y -= 10;

  if (accounts.length === 0) {
    line("Aucun compte renseigne.", true);
  }

  accounts.forEach((a, i) => {
    line(`Compte ${i + 1}`, true, 12);
    line(`Designation : ${a.designation}`);
    line(`Organisme : ${a.organism}`);
    line(`Adresse / pays : ${a.address || a.countryCode || "(a completer)"}`);
    line(`Code pays : ${a.countryCode || "(a completer)"}`);
    line(`N de compte / identifiant : ${a.accountNumber}`);
    line(`Date d'ouverture : ${a.openedOn}`);
    if (a.closedOn) line(`Date de cloture : ${a.closedOn}`);
    line(`Type : ${a.kind}`);
    if (a.notes) line(`Notes : ${a.notes}`);
    y -= 8;
  });

  y -= 6;
  line("Rappel", true, 11);
  line("- La declaration concerne les comptes ouverts hors de France.", false, 9);
  line("- Les wallets non-custodial auto-heberges ont un regime distinct : verifiez la notice DGFiP.", false, 9);
  line("- Folio ne transmet aucune donnee a l'administration fiscale.", false, 9);

  return doc.save();
}

export function downloadBytes(bytes: Uint8Array, filename: string) {
  const blob = new Blob([bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
