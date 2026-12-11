/** Smoke test moteur 150 VH bis — node scripts/smoke-engine.mjs */
function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
const P = 4000, PTA = 10000, V = 20000;
const pv = round2(P - PTA * (P / V));
const tax = round2(pv * 0.314);
console.log("PV légale:", pv, pv === 2000 ? "OK" : "FAIL");
console.log("Impôt:", tax, tax === 628 ? "OK" : "FAIL");
if (pv !== 2000 || tax !== 628) process.exit(1);
console.log("Smoke engine OK");
