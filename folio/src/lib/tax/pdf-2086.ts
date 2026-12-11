/**
 * Génération PDF type annexe 2086 (aide à la déclaration).
 * Document indicatif — ne remplace pas le formulaire officiel.
 */

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { eur, frDate, qty } from "./format";
import type { YearReport } from "./types";

function safe(text: string): string {
  // WinAnsi approx : remplacer caractères hors Latin-1 courants
  return text
    .replace(/€/g, "EUR")
    .replace(/—/g, "-")
    .replace(/’/g, "'")
    .replace(/à/g, "a")
    .replace(/â/g, "a")
    .replace(/ä/g, "a")
    .replace(/é/g, "e")
    .replace(/è/g, "e")
    .replace(/ê/g, "e")
    .replace(/ë/g, "e")
    .replace(/î/g, "i")
    .replace(/ï/g, "i")
    .replace(/ô/g, "o")
    .replace(/ù/g, "u")
    .replace(/û/g, "u")
    .replace(/ç/g, "c")
    .replace(/œ/g, "oe");
}

export async function build2086Pdf(report: YearReport, opts?: { title?: string }): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const pageSize: [number, number] = [595.28, 841.89]; // A4
  let page = doc.addPage(pageSize);
  let y = 800;
  const left = 40;
  const line = (txt: string, bold = false, size = 10) => {
    if (y < 50) {
      page = doc.addPage(pageSize);
      y = 800;
    }
    page.drawText(safe(txt), {
      x: left,
      y,
      size,
      font: bold ? fontBold : font,
      color: rgb(0.1, 0.1, 0.1),
    });
    y -= size + 4;
  };

  line(opts?.title ?? `Folio - Annexe type 2086 - Annee ${report.year}`, true, 14);
  y -= 4;
  line("Document d'aide au calcul (art. 150 VH bis CGI). Non officiel.", false, 9);
  line("L'utilisateur reste seul responsable de sa declaration.", false, 9);
  y -= 8;

  line("1. Synthese", true, 12);
  line(`Annee fiscale : ${report.year}`);
  line(`Somme des prix de cession (P) : ${eur(report.totalProceedsEur)}`);
  line(`Total plus-values : ${eur(report.totalGainsEur)}`);
  line(`Total moins-values : ${eur(report.totalLossesEur)}`);
  line(`Resultat net : ${eur(report.netPnlEur)}`);
  line(`Base imposable (apres seuil 305 EUR) : ${eur(report.taxableEur)}`);
  line(`Taux applique (PFU) : ${(report.taxRate * 100).toFixed(1)} %`);
  line(`Impot estime : ${eur(report.taxEur)}`, true);
  line(`PTA de fin d'annee (report) : ${eur(report.ptaEndEur)}`);
  line(`P&L FIFO indicatif (non fiscal) : ${eur(report.fifoNetPnlEur)}`);
  if (report.dataQuality) {
    line(`Qualite des donnees : ${report.dataQuality}`);
  }
  y -= 8;

  if (report.warnings.length) {
    line("2. Avertissements", true, 12);
    for (const w of report.warnings) line(`- ${w}`, false, 9);
    y -= 6;
  }

  line("3. Detail des cessions (methode portefeuille)", true, 12);
  line("Date | Actif | Qte | P (EUR) | Quote-part PTA | PV legale | PV FIFO", false, 8);
  y -= 2;
  for (const s of report.sales) {
    const row = `${frDate(s.date)} | ${s.asset} | ${qty(s.quantity)} | ${s.proceedsEur.toFixed(2)} | ${s.ptaShareEur.toFixed(2)} | ${s.pnlLegalEur.toFixed(2)} | ${s.pnlFifoEur.toFixed(2)}`;
    line(row, false, 8);
  }
  y -= 8;

  line("4. Positions restantes", true, 12);
  for (const h of report.holdings) {
    line(`${h.asset} : ${qty(h.quantity)}${h.markEur != null ? ` @ ${eur(h.markEur)}` : ""}`);
  }
  y -= 8;

  line("5. Formule legale rappel", true, 12);
  line("PV = P - PTA x (P / V)", false, 10);
  line("P = prix de cession net de frais ; PTA = prix total d'acquisition ; V = valeur globale.", false, 8);

  y -= 12;
  line("Genere par Folio - donnees traitees localement, non stockees sur un serveur distant.", false, 8);

  return doc.save();
}

export function downloadPdf(bytes: Uint8Array, filename: string) {
  const blob = new Blob([bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
