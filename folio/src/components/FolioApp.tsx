import { Fragment, useCallback, useMemo, useState, useEffect } from "react";
import {
  getDossier,
  getLedger,
  getSession,
  listYears,
  logout,
  mergeIntoLedger,
  upsertDossier,
} from "../lib/auth/store";
import { buildSuggestions, computeYearReport, simulateSale } from "../lib/tax/engine";
import { eur, frDate, qty } from "../lib/tax/format";
import { parseCsvFile, parseCsvText } from "../lib/tax/parse-csv";
import { build2086Pdf, downloadPdf } from "../lib/tax/pdf-2086";
import { DEMO_MARKS, SAMPLE_CSV, demoPortfolioTxs } from "../lib/tax/sample";
import type { DataQuality, ExternalHolding, RawTx, YearReport } from "../lib/tax/types";
import { ExchangeConnect } from "./ExchangeConnect";
import { Form3916Bis } from "./Form3916Bis";
import { SettingsDrawer } from "./SettingsDrawer";
import { usePrefs } from "../lib/prefs";

const CURRENT_YEAR = new Date().getFullYear();

function qualityLabel(q: DataQuality): string {
  if (q === "complete") return "Complet";
  if (q === "review") return "À vérifier";
  return "Incomplet";
}

function qualityClass(q: DataQuality): string {
  if (q === "complete") return "quality-ok";
  if (q === "review") return "quality-warn";
  return "quality-bad";
}

function dateInputToDate(v: string): Date {
  // v = "YYYY-MM-DD" — midi UTC pour éviter les décalages de fuseau
  return new Date(`${v}T12:00:00Z`);
}

function dateToInput(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function FolioApp({ onLogout }: { onLogout: () => void }) {
  const session = getSession();
  const [year, setYear] = useState(CURRENT_YEAR - 1);
  const [years, setYears] = useState<number[]>(() => listYears());
  const [txs, setTxs] = useState<RawTx[]>(() => getLedger());
  const [marks, setMarks] = useState<Record<string, number>>({ ...DEMO_MARKS });
  const [report, setReport] = useState<YearReport | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [format, setFormat] = useState<string>("");
  const [simAsset, setSimAsset] = useState("BTC");
  const [simQty, setSimQty] = useState(0.1);
  const [simPrice, setSimPrice] = useState(45000);
  const [simScenarios, setSimScenarios] = useState<
    { label: string; pnl: number; taxDelta: number }[]
  >([]);
  const [busy, setBusy] = useState(false);
  const [reportRev, setReportRev] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // --- Détentions externes (wallets froids / plateformes non importées) ---
  const [externals, setExternals] = useState<ExternalHolding[]>(() => {
    const d = getDossier(CURRENT_YEAR - 1);
    return d?.report ? [] : []; // sera rechargé depuis le vault ci-dessous
  });
  const [extDraft, setExtDraft] = useState({
    label: "",
    asset: "BTC",
    quantity: 1,
    valueEur: 40000,
    asOf: dateToInput(new Date()),
  });

  const { prefs, update: updatePref, reset: resetPrefs } = usePrefs();
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  const suggestions = useMemo(
    () => (report ? buildSuggestions(report, marks) : []),
    [report, marks],
  );

  // Chargement du dossier (rapport + externals) à chaque changement d'année
  useEffect(() => {
    const d = getDossier(year);
    if (d?.marks && Object.keys(d.marks).length) setMarks(d.marks);
    if (d?.report) setReport(d.report);
    else setReport(null);
    // externals stockés au niveau vault (voir store) — fallback []
    const anyD = d as unknown as { externals?: ExternalHolding[] };
    setExternals(anyD?.externals ?? []);
  }, [year]);

  function loadYear(y: number) {
    setYear(y);
    setTxs(getLedger());
  }

  async function onFile(file: File) {
    setBusy(true);
    setErrors([]);
    try {
      const { txs: parsed, format: fmt, errors: errs } = await parseCsvFile(file);
      setFormat(fmt);
      setErrors(errs);
      const merged = await mergeIntoLedger(parsed);
      setTxs(merged);
      setReport(null);
    } catch (e) {
      setErrors([e instanceof Error ? e.message : "Erreur de lecture CSV"]);
    } finally {
      setBusy(false);
    }
  }

  async function loadSample() {
    const { txs: parsed, format: fmt, errors: errs } = parseCsvText(SAMPLE_CSV);
    setFormat(fmt);
    setErrors(errs);
    const base = parsed.length ? parsed : demoPortfolioTxs();
    const merged = await mergeIntoLedger(base);
    setTxs(merged);
    setMarks({ ...DEMO_MARKS });
    setReport(null);
  }

  function addExternal() {
    const { label, asset, quantity, valueEur, asOf } = extDraft;
    if (!label.trim() || !asset.trim() || quantity <= 0 || valueEur < 0) return;
    const e: ExternalHolding = {
      id: `ext-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      label: label.trim(),
      asset: asset.trim().toUpperCase(),
      quantity,
      valueEur,
      asOf: dateInputToDate(asOf),
    };
    setExternals((prev) => [...prev, e]);
    setExtDraft((d) => ({ ...d, label: "" }));
    setReport(null);
  }

  function removeExternal(id: string) {
    setExternals((prev) => prev.filter((e) => e.id !== id));
    setReport(null);
  }

  async function calculate() {
    setBusy(true);
    try {
      const ledger = getLedger().length ? getLedger() : txs;
      const r = computeYearReport({
        txs: ledger,
        year,
        marks,
        ignorePtaCarry: true,
        taxRate: 0.314,
        externals,
      });
      setReport(r);
      setReportRev((n) => n + 1);
      await upsertDossier(year, {
        txs: ledger,
        ptaCarryInEur: 0,
        marks,
        report: r,
        // on persiste aussi les externals avec le dossier pour simplifier
        ...({ externals } as object),
      } as never);
      setYears(listYears());
      setTxs(ledger);
    } finally {
      setBusy(false);
    }
  }

  async function onDownloadPdf() {
    if (!report) return;
    const bytes = await build2086Pdf(report);
    downloadPdf(bytes, `folio-2086-${report.year}.pdf`);
  }

  function doLogout() {
    logout();
    onLogout();
  }

  function addScenario() {
    if (!report) return;
    const sim = simulateSale(
      report,
      { asset: simAsset, quantity: simQty, priceEur: simPrice },
      marks,
      externals,
    );
    setSimScenarios((prev) => [
      ...prev,
      {
        label: `${simQty} ${simAsset} @ ${simPrice} €`,
        pnl: sim.pnlLegalEur,
        taxDelta: sim.taxDeltaEur,
      },
    ]);
  }

  const sim =
    report &&
    simulateSale(
      report,
      { asset: simAsset, quantity: simQty, priceEur: simPrice },
      marks,
      externals,
    );

  return (
    <div className="app-shell">
      {/* ... sidebar identique ... */}

      <main>
        <header className="top">
          <h1>Déclaration crypto {year}</h1>
          <p className="muted">
            Méthode légale 150 VH bis (portefeuille global) + vue FIFO indicative — historique
            unique
          </p>
        </header>

        <section className="card">
          <h2>1. Import CSV</h2>
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
            }}
          />
          <button type="button" className="ghost" onClick={() => void loadSample()}>
            Charger l&apos;exemple
          </button>
          {format && (
            <p className="fine">
              Format détecté : {format} — ledger : {txs.length} opération(s)
            </p>
          )}
          {errors.map((e) => (
            <p key={e} className="error">
              {e}
            </p>
          ))}
        </section>

        <ExchangeConnect
          onImported={(imported, errs) => {
            void (async () => {
              const merged = await mergeIntoLedger(imported);
              setTxs(merged);
              setErrors(errs);
              setFormat("api");
              setReport(null);
            })();
          }}
        />

        <Form3916Bis year={year} />

        {/* ---- NOUVELLE SECTION : détentions externes ---- */}
        <section className="card">
          <h2>2. Détentions externes (wallets froids, plateformes non importées)</h2>
          <p className="fine">
            La valeur globale V doit inclure <strong>tout</strong> le portefeuille, même les
            actifs dont vous n&apos;importez pas l&apos;historique. Ajoutez ici un snapshot daté
            par détention (label libre : « Ledger BTC », « Kraken non importé »…). Si rien n&apos;est
            renseigné, V ne reflète que les CSV importés et la plus-value est inexacte.
          </p>
          <div className="sim-row">
            <label>
              Label
              <input
                value={extDraft.label}
                onChange={(e) => setExtDraft((d) => ({ ...d, label: e.target.value }))}
                placeholder="Ledger BTC"
              />
            </label>
            <label>
              Actif
              <input
                value={extDraft.asset}
                onChange={(e) =>
                  setExtDraft((d) => ({ ...d, asset: e.target.value.toUpperCase() }))
                }
              />
            </label>
            <label>
              Quantité
              <input
                type="number"
                step="any"
                value={extDraft.quantity}
                onChange={(e) =>
                  setExtDraft((d) => ({ ...d, quantity: Number(e.target.value) || 0 }))
                }
              />
            </label>
            <label>
              Valeur EUR
              <input
                type="number"
                step="0.01"
                value={extDraft.valueEur}
                onChange={(e) =>
                  setExtDraft((d) => ({ ...d, valueEur: Number(e.target.value) || 0 }))
                }
              />
            </label>
            <label>
              Date du snapshot
              <input
                type="date"
                value={extDraft.asOf}
                onChange={(e) => setExtDraft((d) => ({ ...d, asOf: e.target.value }))}
              />
            </label>
          </div>
          <button type="button" className="ghost" onClick={addExternal}>
            Ajouter la détention
          </button>
          {externals.length > 0 ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Label</th>
                    <th>Actif</th>
                    <th>Qté</th>
                    <th>Valeur EUR</th>
                    <th>Snapshot</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {externals.map((e) => (
                    <tr key={e.id}>
                      <td>{e.label}</td>
                      <td>{e.asset}</td>
                      <td>{qty(e.quantity)}</td>
                      <td>{eur(e.valueEur)}</td>
                      <td>{frDate(e.asOf)}</td>
                      <td>
                        <button type="button" className="ghost" onClick={() => removeExternal(e.id)}>
                          Supprimer
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="error">
              Aucune détention externe renseignée — V sera calculé uniquement sur les CSV importés.
            </p>
          )}
        </section>

        <section className="card">
          <h2>3. Cours (simulation &amp; valeur V)</h2>
          <p className="fine">
            Idéalement renseignez le cours au moment de chaque cession. Un cours manquant produit
            une alerte et dégrade la qualité du rapport.
          </p>
          <div className="marks">
            {Object.keys(marks).map((asset) => (
              <label key={asset}>
                {asset}
                <input
                  type="number"
                  step="0.01"
                  value={marks[asset] ?? 0}
                  onChange={(e) =>
                    setMarks((m) => ({ ...m, [asset]: Number(e.target.value) || 0 }))
                  }
                />
              </label>
            ))}
          </div>
        </section>

        <section className="card actions">
          <button
            type="button"
            className="primary"
            disabled={busy || txs.length === 0}
            onClick={() => void calculate()}
          >
            Calculer mes impôts
          </button>
          <button
            type="button"
            className="ghost"
            disabled={!report}
            onClick={() => void onDownloadPdf()}
          >
            Télécharger le rapport PDF (type 2086)
          </button>
        </section>

        {/* ... le reste du rendu report / simulation est identique à ton fichier ... */}
      </main>

      <SettingsDrawer
        open={settingsOpen}
        onClose={closeSettings}
        prefs={prefs}
        onChange={updatePref}
        onReset={resetPrefs}
      />
    </div>
  );
}
