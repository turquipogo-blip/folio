import { useState } from "react";
import {
  addExchangeCredential,
  listExchangeCredentials,
  removeExchangeCredential,
} from "../lib/auth/store";
import { EXCHANGE_META, fetchExchangeHistory } from "../lib/exchanges";
import type { ExchangeCredentials, ExchangeId } from "../lib/exchanges/types";
import type { RawTx } from "../lib/tax/types";

interface Props {
  onImported: (txs: RawTx[], errors: string[]) => void;
}

export function ExchangeConnect({ onImported }: Props) {
  const [exchange, setExchange] = useState<ExchangeId>("binance");
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [label, setLabel] = useState("");
  const [accountRef, setAccountRef] = useState("");
  const [countryCode, setCountryCode] = useState("MT");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [saved, setSaved] = useState<ExchangeCredentials[]>(() => listExchangeCredentials());

  const meta = EXCHANGE_META[exchange];

  async function saveOnly(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const cred: ExchangeCredentials = {
      exchange,
      apiKey: apiKey.trim(),
      apiSecret: apiSecret.trim(),
      passphrase: passphrase.trim() || undefined,
      label: label.trim() || meta.name,
      countryCode: countryCode.trim() || meta.countryDefault,
      accountRef: accountRef.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    await addExchangeCredential(cred);
    setSaved(listExchangeCredentials());
    setMsg("Clé enregistrée dans le coffre local (chiffré).");
    setApiSecret("");
    setPassphrase("");
  }

  async function sync(cred: ExchangeCredentials) {
    setBusy(true);
    setMsg(null);
    try {
      const result = await fetchExchangeHistory(cred);
      onImported(result.txs, result.errors);
      setMsg(
        `${result.txs.length} opération(s) importée(s) depuis ${cred.label || cred.exchange}.` +
          (result.errors.length ? ` Alertes : ${result.errors.length}` : ""),
      );
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Erreur de synchronisation");
    } finally {
      setBusy(false);
    }
  }

  async function remove(c: ExchangeCredentials) {
    await removeExchangeCredential(c.apiKey, c.exchange);
    setSaved(listExchangeCredentials());
  }

  return (
    <div className="card">
      <h2>Connexion API (Binance / Kraken / Coinbase)</h2>
      <p className="fine">
        Clés en <strong>lecture seule</strong> uniquement. Stockées chiffrées dans votre coffre local.
        En développement, les appels passent par le proxy Vite (<code>/proxy/…</code>) pour éviter le
        CORS.
      </p>

      <form onSubmit={saveOnly} className="api-form">
        <label>
          Exchange
          <select
            value={exchange}
            onChange={(e) => {
              const id = e.target.value as ExchangeId;
              setExchange(id);
              setCountryCode(EXCHANGE_META[id].countryDefault);
            }}
          >
            <option value="binance">Binance</option>
            <option value="kraken">Kraken</option>
            <option value="coinbase">Coinbase</option>
          </select>
        </label>
        <p className="fine">{meta.perms}</p>
        <label>
          Libellé
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={meta.name} />
        </label>
        <label>
          API Key
          <input value={apiKey} onChange={(e) => setApiKey(e.target.value)} required autoComplete="off" />
        </label>
        <label>
          API Secret
          <input
            type="password"
            value={apiSecret}
            onChange={(e) => setApiSecret(e.target.value)}
            required
            autoComplete="off"
          />
        </label>
        {exchange === "coinbase" && (
          <label>
            Passphrase (si applicable)
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              autoComplete="off"
            />
          </label>
        )}
        <label>
          Identifiant compte (3916-bis)
          <input
            value={accountRef}
            onChange={(e) => setAccountRef(e.target.value)}
            placeholder="UID, e-mail du compte…"
          />
        </label>
        <label>
          Code pays organisme
          <input value={countryCode} onChange={(e) => setCountryCode(e.target.value)} maxLength={2} />
        </label>
        <button type="submit" className="primary" disabled={busy}>
          Enregistrer la clé
        </button>
      </form>

      {saved.length > 0 && (
        <div className="saved-keys">
          <h3>Clés enregistrées</h3>
          <ul>
            {saved.map((c) => (
              <li key={`${c.exchange}-${c.apiKey.slice(0, 6)}`}>
                <strong>{c.label || c.exchange}</strong> ({c.exchange}){" "}
                <button type="button" className="ghost" disabled={busy} onClick={() => void sync(c)}>
                  Synchroniser
                </button>
                <button type="button" className="ghost danger" onClick={() => void remove(c)}>
                  Supprimer
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {msg && <p className="fine">{msg}</p>}
    </div>
  );
}
