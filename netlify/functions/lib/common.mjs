// Shared helpers for the API: errors, dates, the logged-in user, and checking a diary against config/diary.yaml.
import { readToken, verifyPin } from "./auth.mjs";
import { getSections } from "./config.mjs";
import { q, q1, USER_COLS } from "./db.mjs";

// ---------- errors ----------
export class HttpError extends Error {
  constructor(status, detail) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}
export const fail = (status, detail) => { throw new HttpError(status, detail); };

// ---------- dates ----------
// Netlify servers run on UTC, so "today" is worked out in South Africa's time zone (APP_TIMEZONE).
const TZ = process.env.APP_TIMEZONE || "Africa/Johannesburg";
const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
export const today = () => ymd.format(new Date());
export const utcNow = () => new Date().toISOString().slice(0, 23).replace("T", " ");
export const isoTs = (text) => (text ? text.replace(" ", "T").replace(/\.\d+$/, "") : null);

export function isValidDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export function dateParam(value, name = "date") {
  if (!isValidDate(value)) fail(422, `${name} must be a date like 2026-12-01`);
  return value;
}
export function intParam(value, name) {
  if (!/^\d+$/.test(String(value))) fail(422, `${name} must be a number`);
  return parseInt(value, 10);
}

// ---------- request bodies ----------
export function body(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail(422, "Expected a JSON object");
  return raw;
}
export function str(b, key, { min = 0, max = 200, optional = false, pattern } = {}) {
  const v = b[key];
  if (v === undefined || v === null || v === "") {
    if (optional) return null;
    fail(422, `${key} is required`);
  }
  if (typeof v !== "string") fail(422, `${key} must be text`);
  if (v.length < min) fail(422, `${key} is too short`);
  if (v.length > max) fail(422, `${key} must be at most ${max} characters`);
  if (pattern && !new RegExp(pattern).test(v)) fail(422, `${key} is not in the right format`);
  return v;
}
export const PIN_RULE = "^\\d{4,12}$";

// ---------- logged-in user ----------
/** The logged-in user (active and approved), or null. */
export async function optionalUser(req) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /, "").trim();
  const uid = token ? readToken(token) : null;
  const user = uid ? await q1(`SELECT ${USER_COLS} FROM users WHERE id = $1`, [uid]) : null;
  return user && user.active && user.approved ? user : null;
}
export async function currentUser(req) {
  const user = await optionalUser(req);
  if (!user) fail(401, "Please log in");
  return user;
}

// ---------- signing in by name + PIN ----------
// Wrong name and wrong PIN get the same answer, so the login box can't be used to find out who has an account.
// After LOCK_TRIES wrong PINs for a name within LOCK_MINUTES, that name is locked for LOCK_MINUTES.
const LOCK_TRIES = 5, LOCK_MINUTES = 15;
const minutesAgo = (m) => new Date(Date.now() - m * 60000).toISOString().slice(0, 23).replace("T", " ");

export async function loginByName(rawName, pin) {
  const name = String(rawName).split(/\s+/).filter(Boolean).join(" ");
  const key = name.toLowerCase().slice(0, 100);
  const { n } = await q1("SELECT count(*)::int AS n FROM login_failures WHERE name_lower = $1 AND failed_at > $2", [key, minutesAgo(LOCK_MINUTES)]);
  if (n >= LOCK_TRIES) fail(429, `Too many wrong PINs. Please wait ${LOCK_MINUTES} minutes and try again.`);
  const user = await q1(`SELECT ${USER_COLS} FROM users WHERE lower(name) = $1`, [key]); // names are unique ignoring capitals
  if (!user || !user.active || !(await verifyPin(String(pin), user.pin_hash))) {
    await q("DELETE FROM login_failures WHERE failed_at < $1", [minutesAgo(24 * 60)]); // tidy up old attempts
    await q("INSERT INTO login_failures (name_lower, failed_at) VALUES ($1, $2)", [key, utcNow()]);
    fail(401, "Name or PIN is incorrect");
  }
  if (!user.approved) fail(403, "Your account is waiting for an admin to approve it. Please check back later.");
  await q("DELETE FROM login_failures WHERE name_lower = $1", [key]);
  return user;
}
export async function adminUser(req) {
  const user = await currentUser(req);
  if (!user.is_admin) fail(403, "Admin only");
  return user;
}
export const userOut = (u) => ({ id: u.id, name: u.name, is_admin: u.is_admin });

// ---------- checking a diary against the form ----------
const isEmpty = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

/** One value, cleaned to its column type. `where` names it in error messages ("Plant row 2: 'Working?'"). */
function cleanValue(col, value, where) {
  if (isEmpty(value)) return null;
  const name = `${where}'${col.label}'`;
  switch (col.type) {
    case "number":
    case "integer": {
      const n = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;
      if (!Number.isFinite(n)) fail(422, `${name} must be a number`);
      if (col.type === "integer" && !Number.isInteger(n)) fail(422, `${name} must be a whole number`);
      if (col.min != null && n < col.min) fail(422, `${name} must be at least ${col.min}`);
      if (col.max != null && n > col.max) fail(422, `${name} must be at most ${col.max}`);
      return n;
    }
    case "yesno": {
      const v = String(value).trim().toLowerCase();
      if (["y", "yes", "true"].includes(v) || value === true) return "Y";
      if (["n", "no", "false"].includes(v) || value === false) return "N";
      return fail(422, `${name} must be Y or N`);
    }
    case "unit": { // chosen from the unit list, or a new unit typed in (saved for everyone by saveNewUnits)
      const v = String(value).replace(/\s+/g, " ").trim();
      if (v.length > 40) fail(422, `${name} must be at most 40 characters`);
      return v;
    }
    case "select":
      if (!(col.options || []).includes(value)) fail(422, `${name} must be one of: ${(col.options || []).join(", ")}`);
      return value;
    default: { // text, comment
      const max = col.max_length ?? (col.type === "comment" ? 2000 : 300);
      let v = String(value).replace(/\r\n?/g, "\n").trim();
      if (col.type !== "comment") v = v.replace(/\s*\n\s*/g, " "); // single-line boxes
      if (v.length > max) fail(422, `${name} must be at most ${max} characters`);
      return v;
    }
  }
}

function cleanRow(columns, raw, where) {
  const row = {};
  for (const col of columns) {
    const v = cleanValue(col, raw?.[col.key], where);
    if (v !== null) row[col.key] = v;
  }
  return row;
}

/**
 * The diary's data, cleaned: only the sections and boxes in config/diary.yaml, right types, empty rows dropped.
 * strict = true (submitting): required boxes must be filled in.
 */
export function cleanDiary(raw, { strict = false } = {}) {
  raw = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const s of getSections()) {
    const given = raw[s.key];
    if (s.type === "fields") {
      const row = cleanRow(s.fields, given, "");
      if (strict) for (const f of s.fields) if (f.required && row[f.key] == null) fail(422, `Please fill in '${f.label}' (${s.title})`);
      if (Object.keys(row).length) out[s.key] = row;
    } else if (s.type === "table") {
      if (given != null && !Array.isArray(given)) fail(422, `${s.title} must be a list of rows`);
      const rows = (given || []).slice(0, 200).map((r, i) => cleanRow(s.columns, r, `${s.title} row ${i + 1}: `))
        .filter((r) => Object.keys(r).length);
      if (strict) rows.forEach((r, i) => s.columns.forEach((c) => {
        if (c.required && r[c.key] == null) fail(422, `${s.title} row ${i + 1}: please fill in '${c.label}'`);
      }));
      if (rows.length) out[s.key] = rows;
    } else if (s.type === "fixed_table") {
      const rows = {};
      for (const r of s.rows) {
        const row = cleanRow(s.columns, given?.[r.key], `${s.title} – ${r.label}: `);
        if (Object.keys(row).length) rows[r.key] = row;
      }
      if (Object.keys(rows).length) out[s.key] = rows;
    }
  }
  return out;
}
