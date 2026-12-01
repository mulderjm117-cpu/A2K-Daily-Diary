// PIN hashing and signed login tokens. Same formats as the Python version (app/auth.py), so PINs saved
// by the old app keep working: PBKDF2-SHA256, 200,000 rounds, stored as "salt$hex".
import crypto from "node:crypto";

const ROUNDS = 200_000;
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // stay logged in for 30 days

function secret() {
  const key = process.env.SECRET_KEY;
  if (!key) throw new Error("SECRET_KEY is not set. Add it under Site configuration → Environment variables on Netlify.");
  return Buffer.from(key);
}

const pbkdf2 = (pin, salt) => new Promise((resolve, reject) =>
  crypto.pbkdf2(pin, salt, ROUNDS, 32, "sha256", (err, key) => (err ? reject(err) : resolve(key.toString("hex")))));

export async function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString("hex");
  return `${salt}$${await pbkdf2(pin, salt)}`;
}

export async function verifyPin(pin, stored) {
  const i = stored.indexOf("$");
  if (i < 0) return false;
  const salt = stored.slice(0, i), digest = stored.slice(i + 1);
  const check = Buffer.from(await pbkdf2(pin, salt));
  const want = Buffer.from(digest);
  return check.length === want.length && crypto.timingSafeEqual(check, want);
}

const b64 = (buf) => Buffer.from(buf).toString("base64url");
const sign = (payload) => b64(crypto.createHmac("sha256", secret()).update(payload).digest());

export function makeToken(userId) {
  const exp = Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS;
  const payload = b64(`{"uid": ${userId}, "exp": ${exp}}`); // same JSON layout as Python's json.dumps
  return `${payload}.${sign(payload)}`;
}

export function readToken(token) {
  try {
    const i = token.indexOf(".");
    if (i < 0) return null;
    const payload = token.slice(0, i), sig = Buffer.from(token.slice(i + 1));
    const expected = Buffer.from(sign(payload));
    if (sig.length !== expected.length || !crypto.timingSafeEqual(sig, expected)) return null;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (typeof data.exp !== "number" || data.exp < Date.now() / 1000) return null;
    const uid = Number.parseInt(data.uid, 10);
    return Number.isNaN(uid) ? null : uid;
  } catch {
    return null;
  }
}
