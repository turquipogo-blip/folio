import { useEffect, useRef } from "react";
import {
  type Accent,
  type Corners,
  type Density,
  type MotionLevel,
  type Prefs,
  type TextSize,
  type Theme,
} from "../lib/prefs";

interface Props {
  open: boolean;
  onClose: () => void;
  prefs: Prefs;
  onChange: <K extends keyof Prefs>(key: K, value: Prefs[K]) => void;
  onReset: () => void;
}

const ACCENTS: { id: Accent; label: string; color: string }[] = [
  { id: "green", label: "Vert", color: "#1f7a4d" },
  { id: "blue", label: "Bleu", color: "#2563eb" },
  { id: "violet", label: "Violet", color: "#7c3aed" },
  { id: "orange", label: "Orange", color: "#c2570c" },
  { id: "rose", label: "Rose", color: "#be185d" },
];

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="setting" role="group" aria-label={label}>
      <span className="setting-label">{label}</span>
      <div className="segmented">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={o.id === value}
            className={o.id === value ? "active" : ""}
            onClick={() => onChange(o.id)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SettingsDrawer({ open, onClose, prefs, onChange, onReset }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <>
      <div
        className={`scrim ${open ? "is-open" : ""}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={`drawer ${open ? "is-open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="Apparence et réglages"
        inert={!open}
      >
        <header className="drawer-head">
          <h2>Apparence</h2>
          <button
            ref={closeRef}
            type="button"
            className="ghost icon-btn"
            onClick={onClose}
            aria-label="Fermer les réglages"
            title="Fermer (Échap)"
          >
            ✕
          </button>
        </header>

        <div className="drawer-body">
          <Segmented<Theme>
            label="Thème"
            value={prefs.theme}
            onChange={(v) => onChange("theme", v)}
            options={[
              { id: "system", label: "Système" },
              { id: "light", label: "Clair" },
              { id: "dark", label: "Sombre" },
            ]}
          />

          <div className="setting" role="group" aria-label="Couleur d'accent">
            <span className="setting-label">Couleur d&apos;accent</span>
            <div className="swatches">
              {ACCENTS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className={`swatch ${a.id === prefs.accent ? "active" : ""}`}
                  style={{ background: a.color }}
                  aria-label={a.label}
                  aria-pressed={a.id === prefs.accent}
                  title={a.label}
                  onClick={() => onChange("accent", a.id)}
                />
              ))}
            </div>
          </div>

          <Segmented<Density>
            label="Densité"
            value={prefs.density}
            onChange={(v) => onChange("density", v)}
            options={[
              { id: "comfortable", label: "Confortable" },
              { id: "compact", label: "Compacte" },
            ]}
          />

          <Segmented<TextSize>
            label="Taille du texte"
            value={prefs.textSize}
            onChange={(v) => onChange("textSize", v)}
            options={[
              { id: "sm", label: "Petite" },
              { id: "md", label: "Normale" },
              { id: "lg", label: "Grande" },
            ]}
          />

          <Segmented<Corners>
            label="Coins"
            value={prefs.corners}
            onChange={(v) => onChange("corners", v)}
            options={[
              { id: "sharp", label: "Droits" },
              { id: "round", label: "Arrondis" },
              { id: "soft", label: "Très ronds" },
            ]}
          />

          <Segmented<MotionLevel>
            label="Animations"
            value={prefs.motion}
            onChange={(v) => onChange("motion", v)}
            options={[
              { id: "full", label: "Normales" },
              { id: "reduced", label: "Réduites" },
              { id: "off", label: "Aucune" },
            ]}
          />
          <p className="fine">
            « Réduites » ne garde que les fondus. Le réglage du système (mouvement réduit) est
            toujours respecté.
          </p>

          <label className="switch-row">
            <input
              type="checkbox"
              checked={prefs.showLegal}
              onChange={(e) => onChange("showLegal", e.target.checked)}
            />
            <span>Afficher les mentions légales dans la barre latérale</span>
          </label>
        </div>

        <footer className="drawer-foot">
          <button type="button" className="ghost" onClick={onReset}>
            Réinitialiser
          </button>
          <button type="button" className="primary" onClick={onClose}>
            Terminé
          </button>
        </footer>
      </aside>
    </>
  );
}
