/** Signatures HMAC navigateur (Web Crypto) */

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64(bytes: ArrayBuffer): string {
  const u = new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]!);
  return btoa(s);
}

function bytesToHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function importHmacKey(
  secret: string,
  algo: "SHA-256" | "SHA-512",
  format: "raw" | "b64" = "raw",
): Promise<CryptoKey> {
  const raw =
    format === "b64" ? b64ToBytes(secret) : new TextEncoder().encode(secret);
  return crypto.subtle.importKey(
    "raw",
    raw,
    { name: "HMAC", hash: algo },
    false,
    ["sign"],
  );
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await importHmacKey(secret, "SHA-256", "raw");
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return bytesToHex(sig);
}

export async function hmacSha256B64(secret: string, message: string): Promise<string> {
  const key = await importHmacKey(secret, "SHA-256", "raw");
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return bytesToB64(sig);
}

/** Kraken : secret en base64, HMAC-SHA512 → base64 */
export async function krakenSign(
  secretB64: string,
  path: string,
  nonce: string,
  postData: string,
): Promise<string> {
  const enc = new TextEncoder();
  // SHA256(nonce + postData)
  const hash = await crypto.subtle.digest("SHA-256", enc.encode(nonce + postData));
  // message = path + hash
  const pathBytes = enc.encode(path);
  const msg = new Uint8Array(pathBytes.length + hash.byteLength);
  msg.set(pathBytes, 0);
  msg.set(new Uint8Array(hash), pathBytes.length);

  const key = await importHmacKey(secretB64, "SHA-512", "b64");
  const sig = await crypto.subtle.sign("HMAC", key, msg);
  return bytesToB64(sig);
}
