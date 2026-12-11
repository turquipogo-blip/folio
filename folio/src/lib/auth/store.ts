/**
 * Stockage local multi-années (IndexedDB).
 * Session en mémoire + option coffre chiffré (email + mot de passe).
 * Vault v2 : ledger global unique + dossiers annuels en cache.
 */

import { openDB, type IDBPDatabase } from "idb";
import { decryptJson, encryptJson } from "./crypto";
import { mergeLedgers, sortLedger } from "../tax/transaction-normalizer";
import { revivePricePoints } from "../tax/historical-prices";
import type { TaxYearDossier, VaultData, RawTx, PricePoint, WalletAccount } from "../tax/types";
import type { ExchangeCredentials } from "../exchanges/types";
import type { ForeignAccount } from "../forms/form-3916bis";

const DB_NAME = "folio-vault";
const DB_VERSION = 1;
const STORE = "vault";
const META = "meta";

export interface Session {
  email: string;
  vault: VaultData;
  /** Mot de passe gardé en mémoire de session uniquement (jamais disque) */
  password: string;
}

function reviveTxs(txs: RawTx[]): RawTx[] {
  return (txs ?? []).map((t) => ({
    ...t,
    date: t.date instanceof Date ? t.date : new Date(t.date as unknown as string),
  }));
}

/** Migration v1 → v2 : fusionne les txs des dossiers en ledger global */
export function migrateVaultToV2(vault: VaultData): VaultData {
  if (vault.version >= 2 && vault.ledger) {
    return {
      ...vault,
      version: 2,
      ledger: sortLedger(reviveTxs(vault.ledger)),
      wallets: vault.wallets ?? [],
      pricePoints: revivePricePoints(vault.pricePoints),
    };
  }
  const fromDossiers = Object.values(vault.dossiers ?? {}).flatMap((d) => d.txs ?? []);
  const ledger = mergeLedgers(fromDossiers, vault.ledger ?? []);
  return {
    ...vault,
    version: 2,
    ledger,
    wallets: vault.wallets ?? [],
    pricePoints: revivePricePoints(vault.pricePoints),
  };
}

function reviveVault(vault: VaultData): VaultData {
  const dossiers: VaultData["dossiers"] = {};
  for (const [k, d] of Object.entries(vault.dossiers ?? {})) {
    dossiers[Number(k)] = {
      ...d,
      txs: reviveTxs(d.txs),
      report: d.report
        ? {
            ...d.report,
            dataQuality: d.report.dataQuality ?? "review",
            missingMarks: d.report.missingMarks ?? [],
            sales: (d.report.sales ?? []).map((s) => ({
              ...s,
              date: s.date instanceof Date ? s.date : new Date(s.date as unknown as string),
            })),
          }
        : undefined,
    };
  }
  return migrateVaultToV2({ ...vault, dossiers });
}

let dbPromise: Promise<IDBPDatabase> | null = null;
let session: Session | null = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE);
        }
        if (!db.objectStoreNames.contains(META)) {
          db.createObjectStore(META);
        }
      },
    });
  }
  return dbPromise;
}

function emptyVault(email: string): VaultData {
  const now = new Date().toISOString();
  return {
    version: 2,
    email,
    dossiers: {},
    ledger: [],
    wallets: [],
    pricePoints: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function getSession(): Session | null {
  return session;
}

export function isLoggedIn(): boolean {
  return session != null;
}

/** Crée un compte local (coffre chiffré IndexedDB) */
export async function register(email: string, password: string): Promise<Session> {
  const db = await getDb();
  const existing = await db.get(META, "hasVault");
  if (existing) {
    throw new Error("Un coffre existe déjà sur cet appareil. Connectez-vous ou réinitialisez.");
  }
  const vault = emptyVault(email.trim().toLowerCase());
  const payload = await encryptJson(password, vault);
  await db.put(STORE, payload, "encrypted");
  await db.put(META, true, "hasVault");
  await db.put(META, email.trim().toLowerCase(), "email");
  session = { email: vault.email, vault, password };
  return session;
}

/** Connexion : déchiffre le coffre */
export async function login(email: string, password: string): Promise<Session> {
  const db = await getDb();
  const payload = await db.get(STORE, "encrypted");
  if (!payload || typeof payload !== "string") {
    throw new Error("Aucun coffre trouvé. Créez un compte.");
  }
  try {
    const vault = reviveVault(await decryptJson<VaultData>(password, payload));
    if (vault.email !== email.trim().toLowerCase()) {
      vault.email = email.trim().toLowerCase();
    }
    session = { email: vault.email, vault, password };
    return session;
  } catch {
    throw new Error("Mot de passe incorrect ou coffre corrompu.");
  }
}

/** Session anonyme (sans mot de passe) — données en mémoire uniquement */
export function loginAnonymous(): Session {
  session = {
    email: "anonyme@local",
    vault: emptyVault("anonyme@local"),
    password: "",
  };
  return session;
}

export function logout(): void {
  session = null;
}

/** Persiste le coffre chiffré (no-op en mode anonyme sans mot de passe) */
export async function persist(): Promise<void> {
  if (!session || !session.password) return;
  session.vault.updatedAt = new Date().toISOString();
  const payload = await encryptJson(session.password, session.vault);
  const db = await getDb();
  await db.put(STORE, payload, "encrypted");
  await db.put(META, true, "hasVault");
}

export async function hasLocalVault(): Promise<boolean> {
  const db = await getDb();
  return Boolean(await db.get(META, "hasVault"));
}

export async function getStoredEmail(): Promise<string | null> {
  const db = await getDb();
  const e = await db.get(META, "email");
  return typeof e === "string" ? e : null;
}

export async function resetVault(): Promise<void> {
  const db = await getDb();
  await db.clear(STORE);
  await db.clear(META);
  session = null;
}

/* ---------- Ledger global ---------- */

export function getLedger(): RawTx[] {
  if (!session) return [];
  return sortLedger(session.vault.ledger ?? []);
}

export async function setLedger(txs: RawTx[]): Promise<void> {
  if (!session) throw new Error("Non connecté");
  session.vault.version = 2;
  session.vault.ledger = sortLedger(txs);
  await persist();
}

/** Fusionne de nouvelles txs dans le ledger global (déduplication) */
export async function mergeIntoLedger(incoming: RawTx[]): Promise<RawTx[]> {
  if (!session) throw new Error("Non connecté");
  const merged = mergeLedgers(session.vault.ledger ?? [], incoming);
  session.vault.version = 2;
  session.vault.ledger = merged;
  await persist();
  return merged;
}

export function getWallets(): WalletAccount[] {
  return session?.vault.wallets ?? [];
}

export async function saveWallets(wallets: WalletAccount[]): Promise<void> {
  if (!session) throw new Error("Non connecté");
  session.vault.wallets = wallets;
  await persist();
}

export function getPricePoints(): PricePoint[] {
  return revivePricePoints(session?.vault.pricePoints);
}

export async function savePricePoints(points: PricePoint[]): Promise<void> {
  if (!session) throw new Error("Non connecté");
  session.vault.pricePoints = points;
  await persist();
}

/* ---------- Dossiers multi-années (cache) ---------- */

export function listYears(): number[] {
  if (!session) return [];
  const fromDossiers = Object.keys(session.vault.dossiers).map(Number);
  const fromLedger = new Set(
    (session.vault.ledger ?? []).map((t) =>
      (t.date instanceof Date ? t.date : new Date(t.date)).getFullYear(),
    ),
  );
  return [...new Set([...fromDossiers, ...fromLedger])].sort((a, b) => b - a);
}

export function getDossier(year: number): TaxYearDossier | null {
  if (!session) return null;
  return session.vault.dossiers[year] ?? null;
}

export async function upsertDossier(
  year: number,
  patch: Partial<TaxYearDossier> & { txs?: RawTx[] },
): Promise<TaxYearDossier> {
  if (!session) throw new Error("Non connecté");
  const prev = session.vault.dossiers[year];
  const next: TaxYearDossier = {
    year,
    txs: patch.txs ?? prev?.txs ?? [],
    ptaCarryInEur: patch.ptaCarryInEur ?? prev?.ptaCarryInEur ?? 0,
    marks: patch.marks ?? prev?.marks ?? {},
    report: patch.report ?? prev?.report,
    updatedAt: new Date().toISOString(),
  };
  session.vault.dossiers[year] = next;
  // Aligner le ledger si des txs sont fournies
  if (patch.txs) {
    session.vault.ledger = mergeLedgers(session.vault.ledger ?? [], patch.txs);
    session.vault.version = 2;
  }
  await persist();
  return next;
}

export async function deleteDossier(year: number): Promise<void> {
  if (!session) return;
  delete session.vault.dossiers[year];
  await persist();
}

/**
 * @deprecated Le PTA se reconstruit depuis le ledger.
 * Conservé pour affichage informatif uniquement.
 */
export function suggestPtaCarry(fromYear: number): number {
  const d = getDossier(fromYear);
  return d?.report?.ptaEndEur ?? 0;
}

export async function exportVaultJson(): Promise<string> {
  if (!session) throw new Error("Non connecté");
  return JSON.stringify(session.vault, null, 2);
}

/* ---------- Connexions exchanges & 3916-bis ---------- */

export function listExchangeCredentials(): ExchangeCredentials[] {
  return session?.vault.exchangeCredentials ?? [];
}

export async function saveExchangeCredentials(list: ExchangeCredentials[]): Promise<void> {
  if (!session) throw new Error("Non connecté");
  session.vault.exchangeCredentials = list;
  await persist();
}

export async function addExchangeCredential(c: ExchangeCredentials): Promise<void> {
  const list = listExchangeCredentials().filter(
    (x) => !(x.exchange === c.exchange && x.apiKey === c.apiKey),
  );
  list.push(c);
  await saveExchangeCredentials(list);
}

export async function removeExchangeCredential(apiKey: string, exchange: string): Promise<void> {
  await saveExchangeCredentials(
    listExchangeCredentials().filter((x) => !(x.apiKey === apiKey && x.exchange === exchange)),
  );
}

export function listForeignAccounts(): ForeignAccount[] {
  return session?.vault.foreignAccounts ?? [];
}

export async function saveForeignAccounts(list: ForeignAccount[]): Promise<void> {
  if (!session) throw new Error("Non connecté");
  session.vault.foreignAccounts = list;
  await persist();
}
