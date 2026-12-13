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
import { parseCsvFile } from "../lib/tax/parse-csv";
import { build2086Pdf, downloadPdf } from "../lib/tax/pdf-2086";
import { DEMO_MARKS, demoPortfolioTxs } from "../lib/tax/sample";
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
  return new Date(`${v}T12:00:00Z`);
}

function dateToInput(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// AJOUT DE LA PROP isDemo
export function FolioApp({ 
  onLogout,
  isDemo = false 
}: { 
  onLogout: () => void;
  isDemo?: boolean;
}) {
  const session = getSession();
  const [year, setYear] = useState(CURRENT_YEAR - 1);
  const [years, setYears] = useState<number[]>(() => listYears());
  const [txs, setTxs] = useState<RawTx[]>(() => (isDemo ? [] : getLedger()));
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

  // --- Détentions externes ---
  const [externals, setExternals] = useState<ExternalHolding[]>([]);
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

  // --- LE MODE DÉMO MAGIQUE ---
  useEffect(() => {
    if (!isDemo) return;

    async function loadMagicDemo() {
      const base = demoPortfolioTxs();
      const merged = await mergeIntoLedger(base);
      
      setTxs(merged);
      setMarks({ ...DEMO_MARKS });
      setFormat("demo");
      setErrors([]);
      setYear(2024); // On force sur 2024 pour voir les ventes
      
      // On calcule immédiatement
      const r = computeYearReport({
        txs: merged,
        year: 2024,
        marks: DEMO_MARKS,
        ignorePtaCarry: true,
        taxRate: 0.314,
      });
      
      setReport(r);
      setReportRev((n) => n + 1);
    }

    loadMagicDemo();
  }, [isDemo]);

  // Si ce n'est pas la démo, on charge le dossier classique
  useEffect(() => {
    if (isDemo) return; // On ne fait rien en mode démo
    const d = getDossier(year);
    if (d?.marks && Object.keys(d.marks).length) setMarks(d.marks);
    if (d?.report) setReport(d.report);
    else setReport(null);
    const anyD = d as unknown as { externals?: ExternalHolding[] };
    setExternals(anyD?.externals ?? []);
  }, [year, isDemo]);

  function loadYear(y: number) {
    setYear(y);
    if (!isDemo) {
      setTxs(getLedger());
    }
  }

  async function onFile(file: File) {
    if (isDemo) return; // Sécurité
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
    const base = demoPortfolioTxs();
    const merged = await mergeIntoLedger(base);
    setTxs(merged);
    setMarks({ ...DEMO_MARKS });
    setReport(null);
    setFormat("demo");
    setErrors([]);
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
      const ledger = isDemo ? txs : (getLedger().length ? getLedger() : txs);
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
      
      // On ne sauvegarde pas en mode démo
      if (!isDemo) {
        await upsertDossier(year, {
          txs: ledger,
          ptaCarryInEur: 0,
          marks,
          report: r,
          ...({ externals } as object),
        } as never);
        setYears(listYears());
      }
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
    if (isDemo) {
      onLogout(); // Retour à la page de login
      return;
    }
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
      <aside className="sidebar">
        <div className="brand-row">
          <div className="brand">
            <strong>Folio {isDemo && "— Mode Démo"}</strong>
            <span className="muted">{isDemo ? "Visiteur" : session?.email}</span>
          </div>
          <button
            type="button"
            className="ghost icon-btn"
            onClick={() => setSettingsOpen(true)}
            aria-label="Ouvrir les réglages d'apparence"
            title="Apparence"
          >
            ⚙
          </button>
        </div>

        <section>
          <h3>Années fiscales</h3>
          <div className="year-row">
            {[year - 1, year, year + 1].map((y) => (
              <button
                key={y}
                type="button"
                className={y === year ? "active" : ""}
                onClick={() => loadYear(y)}
              >
                {y}
              </button>
            ))}
          </div>
          {years.length > 0 && !isDemo && (
            <p className="fine">Années couvertes : {years.join(", ")}</p>
          )}
          <p className="fine">
            Historique global : <strong>{txs.length}</strong> opération(s). Le PTA se
            reconstruit automatiquement depuis la première acquisition.
          </p>
        </section>

        {prefs.showLegal && (
        <section className="legal">
          <h3>Mentions légales &amp; RGPD</h3>
          <p>
            <strong>Avertissement :</strong> Cet outil est une aide au calcul. Il ne remplace en
            aucun cas un expert-comptable. L&apos;utilisateur est seul responsable de
            l&apos;exactitude des données qu&apos;il fournit et de l&apos;utilisation du rapport
            généré.
          </p>
          <p>
            <strong>Protection des données (RGPD) :</strong> Vos fichiers CSV sont traités
            directement dans la mémoire vive (RAM) de votre navigateur. Aucun fichier n&apos;est
            stocké, copié ou conservé sur nos disques durs distants. Le coffre chiffré reste sur
            votre appareil (IndexedDB).
          </p>
        </section>
        )}

        <button type="button" className="ghost" onClick={doLogout}>
          {isDemo ? "Quitter la démo" : "Déconnexion"}
        </button>
      </aside>

      <main>
        <header className="top">
          <h1>Déclaration crypto {year} {isDemo && "(Démo)"}</h1>
          <p className="muted">
            Méthode légale 150 VH bis (portefeuille global) + vue FIFO indicative — historique
            unique
          </p>
        </header>

        {/* On cache l'import CSV en mode démo */}
        {!isDemo && (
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
        )}

        {/* On cache Exchange Connect en mode démo */}
        {!isDemo && (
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
        )}

        <Form3916Bis year={year} />

        {/* --- Détentions externes --- */}
        <section className="card">
          <h2>2. Détentions externes (wallets froids, plateformes non importées)</h2>
          <p className="fine">
            La valeur globale V doit inclure <strong>tout</strong> le portefeuille. Ajoutez ici un snapshot daté par détention.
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

        {report && (
          <Fragment key={reportRev}>
          <div className="report">
            <section className={`card quality-banner ${qualityClass(report.dataQuality)}`}>
              <strong>Qualité des données : {qualityLabel(report.dataQuality)}</strong>
              {report.dataQuality === "complete" && (
                <p className="fine">Données suffisantes pour un calcul cohérent (aide à la déclaration).</p>
              )}
              {report.dataQuality === "review" && (
                <p className="fine">
                  Anomalies ou approximations détectées — vérifiez les avertissements avant déclaration.
                </p>
              )}
              {report.dataQuality === "incomplete" && (
                <p className="fine">
                  Données manquantes ou incohérentes : le résultat ne doit pas être présenté comme définitif.
                </p>
              )}
            </section>

            <section className="cards-row">
              <div className="metric">
                <span>Plus-values</span>
                <strong className="gain">{eur(report.totalGainsEur)}</strong>
              </div>
              <div className="metric">
                <span>Moins-values</span>
                <strong className="loss">{eur(report.totalLossesEur)}</strong>
              </div>
              <div className="metric">
                <span>Net légal</span>
                <strong>{eur(report.netPnlEur)}</strong>
              </div>
              <div className="metric">
                <span>Imposable</span>
                <strong>{eur(report.taxableEur)}</strong>
              </div>
              <div className="metric">
                <span>Impôt estimé (PFU {(report.taxRate * 100).toFixed(1)} %)</span>
                <strong>{eur(report.taxEur)}</strong>
              </div>
              <div className="metric">
                <span>PTA fin d&apos;année</span>
                <strong>{eur(report.ptaEndEur)}</strong>
              </div>
              <div className="metric">
                <span>FIFO indicatif</span>
                <strong>{eur(report.fifoNetPnlEur)}</strong>
              </div>
            </section>

            {report.warnings.length > 0 && (
              <section className="card warn">
                <h2>Avertissements</h2>
                <ul>
                  {report.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </section>
            )}

            <section className="card">
              <h2>4. Cessions détaillées</h2>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Actif</th>
                      <th>Qté</th>
                      <th>P (EUR)</th>
                      <th>Quote-part PTA</th>
                      <th>PV légale</th>
                      <th>PV FIFO</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.sales.map((s, i) => (
                      <tr key={i}>
                        <td>{frDate(s.date)}</td>
                        <td>{s.asset}</td>
                        <td>{qty(s.quantity)}</td>
                        <td>{eur(s.proceedsEur)}</td>
                        <td>{eur(s.ptaShareEur)}</td>
                        <td className={s.pnlLegalEur >= 0 ? "gain" : "loss"}>
                          {eur(s.pnlLegalEur)}
                        </td>
                        <td>{eur(s.pnlFifoEur)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="fine">
                Formule : PV = P − PTA × (P / V). PTA fin d&apos;année : {eur(report.ptaEndEur)}
              </p>
            </section>

            <section className="card">
              <h2>5. Simulation « et si je vendais… »</h2>
              <div className="sim-row">
                <label>
                  Actif
                  <input
                    value={simAsset}
                    onChange={(e) => setSimAsset(e.target.value.toUpperCase())}
                  />
                </label>
                <label>
                  Quantité
                  <input
                    type="number"
                    step="any"
                    value={simQty}
                    onChange={(e) => setSimQty(Number(e.target.value) || 0)}
                  />
                </label>
                <label>
                  Prix EUR
                  <input
                    type="number"
                    step="0.01"
                    value={simPrice}
                    onChange={(e) => setSimPrice(Number(e.target.value) || 0)}
                  />
                </label>
              </div>
              {sim && (
                <div>
                  <p>
                    {sim.note} Impact impôt estimé :{" "}
                    <strong className={sim.taxDeltaEur <= 0 ? "gain" : "loss"}>
                      {eur(sim.taxDeltaEur)}
                    </strong>
                  </p>
                  <p className="fine">Qualité simulation : {qualityLabel(sim.dataQuality)}</p>
                  <button type="button" className="ghost" onClick={addScenario}>
                    Ajouter aux scénarios comparés
                  </button>
                </div>
              )}
              {simScenarios.length > 0 && (
                <div className="table-wrap">
                  <h3>Scénarios comparés</h3>
                  <table>
                    <thead>
                      <tr>
                        <th>Scénario</th>
                        <th>PV estimée</th>
                        <th>Δ impôt</th>
                      </tr>
                    </thead>
                    <tbody>
                      {simScenarios.map((s, i) => (
                        <tr key={i}>
                          <td>{s.label}</td>
                          <td className={s.pnl >= 0 ? "gain" : "loss"}>{eur(s.pnl)}</td>
                          <td className={s.taxDelta <= 0 ? "gain" : "loss"}>
                            {eur(s.taxDelta)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {suggestions.length > 0 && (
                <ul className="suggestions">
                  {suggestions.slice(0, 5).map((s) => (
                    <li key={s.asset}>
                      <strong>{s.asset}</strong> — {s.reason} (Δ impôt {eur(s.taxDeltaEur)})
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
          </Fragment>
        )}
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