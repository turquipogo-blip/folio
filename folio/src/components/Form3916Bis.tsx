import { useState } from "react";
import { listExchangeCredentials, listForeignAccounts, saveForeignAccounts } from "../lib/auth/store";
import {
  accountsFromCredentials,
  build3916BisPdf,
  downloadBytes,
  type ForeignAccount,
} from "../lib/forms/form-3916bis";

function emptyAccount(): ForeignAccount {
  return {
    id: `acc-${Date.now()}`,
    designation: "",
    organism: "",
    address: "",
    countryCode: "",
    accountNumber: "",
    openedOn: "",
    kind: "exchange",
  };
}

export function Form3916Bis({ year }: { year: number }) {
  const [accounts, setAccounts] = useState<ForeignAccount[]>(() => {
    const stored = listForeignAccounts();
    if (stored.length) return stored;
    return accountsFromCredentials(listExchangeCredentials());
  });
  const [msg, setMsg] = useState<string | null>(null);

  function update(i: number, patch: Partial<ForeignAccount>) {
    setAccounts((prev) => prev.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));
  }

  async function persist() {
    await saveForeignAccounts(accounts);
    setMsg("Comptes 3916-bis enregistrés dans le coffre.");
  }

  async function pdf() {
    await persist();
    const bytes = await build3916BisPdf(accounts, { year });
    downloadBytes(bytes, `folio-3916bis-${year}.pdf`);
  }

  function importFromApis() {
    const fromApi = accountsFromCredentials(listExchangeCredentials());
    setAccounts((prev) => {
      const keys = new Set(prev.map((p) => p.accountNumber + p.organism));
      const merged = [...prev];
      for (const a of fromApi) {
        if (!keys.has(a.accountNumber + a.organism)) merged.push(a);
      }
      return merged;
    });
  }

  return (
    <div className="card">
      <h2>Formulaire 3916-bis (comptes à l&apos;étranger)</h2>
      <p className="fine">
        Aide à la déclaration des comptes d&apos;actifs numériques ouverts hors de France. À reporter
        sur le formulaire officiel DGFiP.
      </p>
      <div className="actions-inline">
        <button type="button" className="ghost" onClick={importFromApis}>
          Préremplir depuis les API connectées
        </button>
        <button type="button" className="ghost" onClick={() => setAccounts((a) => [...a, emptyAccount()])}>
          Ajouter un compte
        </button>
        <button type="button" className="primary" onClick={() => void persist()}>
          Enregistrer
        </button>
        <button type="button" className="ghost" onClick={() => void pdf()}>
          Télécharger PDF 3916-bis
        </button>
      </div>

      {accounts.map((a, i) => (
        <div key={a.id} className="account-block">
          <div className="sim-row">
            <label>
              Désignation
              <input value={a.designation} onChange={(e) => update(i, { designation: e.target.value })} />
            </label>
            <label>
              Organisme
              <input value={a.organism} onChange={(e) => update(i, { organism: e.target.value })} />
            </label>
            <label>
              Code pays
              <input
                value={a.countryCode}
                maxLength={2}
                onChange={(e) => update(i, { countryCode: e.target.value.toUpperCase() })}
              />
            </label>
            <label>
              N° / identifiant
              <input
                value={a.accountNumber}
                onChange={(e) => update(i, { accountNumber: e.target.value })}
              />
            </label>
            <label>
              Ouverture
              <input value={a.openedOn} onChange={(e) => update(i, { openedOn: e.target.value })} />
            </label>
            <label>
              Type
              <select
                value={a.kind}
                onChange={(e) => update(i, { kind: e.target.value as ForeignAccount["kind"] })}
              >
                <option value="exchange">Exchange</option>
                <option value="wallet">Wallet custodial</option>
                <option value="other">Autre</option>
              </select>
            </label>
          </div>
          <label>
            Adresse
            <input value={a.address} onChange={(e) => update(i, { address: e.target.value })} />
          </label>
          <button
            type="button"
            className="ghost danger"
            onClick={() => setAccounts((prev) => prev.filter((_, idx) => idx !== i))}
          >
            Retirer
          </button>
        </div>
      ))}
      {msg && <p className="fine">{msg}</p>}
    </div>
  );
}
