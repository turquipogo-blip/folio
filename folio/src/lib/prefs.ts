import { useCallback, useEffect, useState } from "react";

export type Theme = "system" | "light" | "dark";
export type Accent = "green" | "blue" | "violet" | "orange" | "rose";
export type Density = "comfortable" | "compact";
export type TextSize = "sm" | "md" | "lg";
export type Corners = "sharp" | "round" | "soft";
export type MotionLevel = "full" | "reduced" | "off";

export interface Prefs {
  theme: Theme;
  accent: Accent;
  density: Density;
  textSize: TextSize;
  corners: Corners;
  motion: MotionLevel;
  showLegal: boolean;
}

export const DEFAULT_PREFS: Prefs = {
  theme: "system",
  accent: "green",
  density: "comfortable",
  textSize: "md",
  corners: "round",
  motion: "full",
  showLegal: true,
};

const KEY = "folio:prefs:v1";

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* stockage indisponible : les réglages restent valables pour la session */
  }
}

function systemScheme(): "light" | "dark" {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyPrefs(p: Prefs) {
  const el = document.documentElement;
  el.dataset.scheme = p.theme === "system" ? systemScheme() : p.theme;
  el.dataset.accent = p.accent;
  el.dataset.density = p.density;
  el.dataset.text = p.textSize;
  el.dataset.corners = p.corners;
  el.dataset.motion = p.motion;
}

/** À appeler avant le premier rendu pour éviter un flash de thème. */
export function initPrefs() {
  applyPrefs(loadPrefs());
}

export function usePrefs() {
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs());

  useEffect(() => {
    applyPrefs(prefs);
    savePrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    if (prefs.theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyPrefs(prefs);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [prefs]);

  const update = useCallback(<K extends keyof Prefs>(key: K, value: Prefs[K]) => {
    setPrefs((p) => ({ ...p, [key]: value }));
  }, []);

  const reset = useCallback(() => setPrefs({ ...DEFAULT_PREFS }), []);

  return { prefs, update, reset };
}
