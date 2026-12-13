import { useEffect, useState } from "react";
import {
  getStoredEmail,
  hasLocalVault,
  login,
  loginAnonymous,
  register,
  resetVault,
} from "../lib/auth/store";

interface Props {
  onReady: () => void;
  onDemo: () => void; 
}

export function AuthGate({ onReady, onDemo }: Props) {
  const [mode, setMode] = useState<"login" | "register" | "loading">("loading");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const exists = await hasLocalVault();
      const stored = await getStoredEmail();
      if (stored) setEmail(stored);
      setMode(exists ? "login" : "register");
    })();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "register") {
        await register(email, password);
      } else {
        await login(email, password);
      }
      onReady();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur");
    } finally {
      setBusy(false);
    }
  }

  function continueAnonymous() {
    loginAnonymous();
    onReady();
  }

  async function handleReset() {
    if (!confirm("Supprimer le coffre local de cet appareil ?")) return;
    await resetVault();
    setMode("register");
    setPassword("");
  }

  if (mode === "loading") {
    return <div className="auth-card">Chargement…</div>;
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <h1>Folio</h1>
        <p className="muted">
          Calcul d&apos;impôt crypto (art. 150 VH bis) — coffre local chiffré, multi-années.
        </p>

        {/* BOUTON DEMO MAGIQUE BIEN VISIBLE */}
        <div style={{ margin: "20px 0", padding: "15px", background: "#1e293b", borderRadius: "8px", border: "1px solid #3b82f6" }}>
          <p style={{ margin: "0 0 10px 0", fontWeight: "bold" }}>Envie de tester sans créer de compte ?</p>
          <button 
            type="button" 
            className="primary" 
            onClick={onDemo} 
            style={{ width: "100%" }}
          >
             Tester la démo avec des données d'exemple
          </button>
        </div>

        <div className="tabs">
          <button
            type="button"
            className={mode === "login" ? "active" : ""}
            onClick={() => setMode("login")}
          >
            Connexion
          </button>
          <button
            type="button"
            className={mode === "register" ? "active" : ""}
            onClick={() => setMode("register")}
          >
            Créer un coffre
          </button>
        </div>

        <form onSubmit={submit}>
          <label>
            E-mail
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
            />
          </label>
          <label>
            Mot de passe
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
            />
          </label>
          {error && <p className="error">{error}</p>}
          <button type="submit" disabled={busy} className="primary">
            {busy ? "…" : mode === "login" ? "Ouvrir mon coffre" : "Créer mon coffre local"}
          </button>
        </form>

        <p className="fine">
          Le mot de passe ne quitte jamais votre appareil. Les dossiers fiscaux sont chiffrés
          (AES-GCM) dans IndexedDB.
        </p>

        <hr />

        <button type="button" className="ghost" onClick={continueAnonymous}>
          Continuer avec une session vide
        </button>
        
        {mode === "login" && (
          <button type="button" className="ghost danger" onClick={handleReset}>
            Réinitialiser le coffre local
          </button>
        )}
      </div>
    </div>
  );
}