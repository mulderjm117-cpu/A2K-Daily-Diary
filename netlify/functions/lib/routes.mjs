// Every /api endpoint.
import { hashPin, makeToken, verifyPin } from "./auth.mjs";
import { getForm, getLayout, getSections } from "./config.mjs";
import { q, q1, DIARY_COLS, USER_COLS } from "./db.mjs";
import { exportDiary } from "./export.mjs";
import {
  PIN_RULE, adminUser, body, cleanDiary, currentUser, loginByName, optionalUser, dateParam, fail, intParam, isoTs, str, today, userOut, utcNow,
} from "./common.mjs";

const routes = [];
// Every route needs a login (checked in api.mjs) unless registered with { isPublic: true }.
const route = (method, path, handler, { isPublic = false } = {}) => {
  const keys = [];
  const re = new RegExp("^" + path.replace(/\{(\w+)\}/g, (_, k) => { keys.push(k); return "([^/]+)"; }) + "$");
  routes.push({ method, re, keys, handler, isPublic });
};

export function match(method, path) {
  let wrongMethod = false;
  for (const r of routes) {
    const m = path.match(r.re);
    if (!m) continue;
    if (r.method !== method) { wrongMethod = true; continue; }
    return { handler: r.handler, isPublic: r.isPublic, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
  }
  return { status: wrongMethod ? 405 : 404 };
}

// ---------- shapes sent to the browser ----------
const diaryOut = (d) => ({
  id: d.id, user_id: d.user_id, date: d.date, data: d.data, status: d.status,
  submitted_at: isoTs(d.submitted_at), updated_at: isoTs(d.updated_at),
});

// ---------- units (the Unit drop-downs) ----------
/** Standard units from config/diary.yaml (any section's units:), then units people have added. */
async function allUnits() {
  const standard = [...new Set(getSections().flatMap((s) => s.units || []))];
  const added = (await q("SELECT name FROM units ORDER BY lower(name)")).map((r) => r.name);
  const seen = new Set(standard.map((u) => u.toLowerCase()));
  return [...standard, ...added.filter((u) => !seen.has(u.toLowerCase()) && seen.add(u.toLowerCase()))];
}

/** Units typed into a diary that aren't in the list yet are saved for everyone; existing spellings are reused. */
async function saveNewUnits(data, userId) {
  const known = new Map((await allUnits()).map((u) => [u.toLowerCase(), u]));
  for (const s of getSections()) {
    const unitCols = (s.columns || []).filter((c) => c.type === "unit");
    if (!unitCols.length || !Array.isArray(data[s.key])) continue;
    for (const row of data[s.key]) {
      for (const c of unitCols) {
        const u = row[c.key];
        if (!u) continue;
        if (known.has(u.toLowerCase())) { row[c.key] = known.get(u.toLowerCase()); continue; }
        await q("INSERT INTO units (name, created_by, created_at) VALUES ($1, $2, $3) ON CONFLICT ((lower(name))) DO NOTHING", [u, userId, utcNow()]);
        known.set(u.toLowerCase(), u);
      }
    }
  }
  return data;
}

/** One line per diary for the Diaries list. */
function diarySummary(d) {
  const data = d.data || {};
  const people = (data.personnel || []).reduce((n, r) => n + (typeof r.number === "number" ? r.number : 0), 0);
  const she = Object.values(data.she || {}).reduce((n, r) => n + (typeof r.number === "number" ? r.number : 0), 0);
  return {
    id: d.id, user_id: d.user_id, date: d.date, status: d.status, updated_at: isoTs(d.updated_at),
    contract: data.contract?.contract ?? null, contract_no: data.contract?.contract_no ?? null, job_code: data.contract?.job_code ?? null,
    plant: (data.plant || []).length, people, activities: (data.work || []).length, she_events: she,
  };
}

async function getDiary(id) {
  const d = await q1(`SELECT ${DIARY_COLS} FROM diaries WHERE id = $1`, [id]);
  if (!d) fail(404, "Diary not found");
  return d;
}

/** Users see their own diaries; admins see everyone's. */
async function viewableDiary(req, id) {
  const me = await currentUser(req);
  const d = await getDiary(id);
  if (d.user_id !== me.id && !me.is_admin) fail(403, "You can only see your own diaries");
  return { me, d };
}

// ---------- config (public: the sign-in screen needs the title and theme) ----------
// Not logged in: only what the sign-in screen uses. Logged in: the whole form.
const PUBLIC_LAYOUT = ["app_title", "linked_app", "header_buttons", "allow_signup", "theme", "theme_dark"];
route("GET", "/api/config", async ({ req }) => {
  const L = getLayout();
  if (!(await optionalUser(req))) {
    return { signed_out: true, form: { title: getForm().title, company: getForm().company }, sections: [], units: [], today: today(),
      layout: Object.fromEntries(PUBLIC_LAYOUT.filter((k) => k in L).map((k) => [k, L[k]])) };
  }
  return { form: getForm(), sections: getSections(), layout: L, today: today(), units: await allUnits() };
}, { isPublic: true });

// ---------- everything below needs a login ----------
route("GET", "/api/units", async () => allUnits());

route("GET", "/api/users", async () =>
  (await q(`SELECT ${USER_COLS} FROM users WHERE active AND approved ORDER BY lower(name)`)).map(userOut));

// ---------- signing in ----------
route("POST", "/api/login", async ({ body: raw }) => {
  const b = body(raw);
  const user = await loginByName(str(b, "name", { min: 1, max: 100 }), str(b, "pin", { max: 12 }));
  const out = { token: makeToken(user.id), user: userOut(user) };
  if (user.is_admin) out.pending_approvals = (await q1("SELECT count(*)::int AS n FROM users WHERE active AND NOT approved")).n;
  return out;
}, { isPublic: true });

/** Shared by sign-up and admin "Add user". The very first user becomes an admin (and is approved). */
async function createUser(name, pin, isAdmin = false, { approved = true } = {}) {
  name = name.split(/\s+/).filter(Boolean).join(" ");
  if (!name) fail(422, "Please enter a name");
  const existing = await q1("SELECT active FROM users WHERE lower(name) = lower($1)", [name]);
  if (existing) fail(409, existing.active ? "That name is already taken" : "That name belongs to a removed user. An admin can restore them.");
  const first = !(await q1("SELECT 1 AS x FROM users LIMIT 1"));
  return q1(`INSERT INTO users (name, pin_hash, is_admin, approved, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING ${USER_COLS}`,
    [name, await hashPin(pin), isAdmin || first, approved || first, utcNow()]);
}

route("POST", "/api/signup", async ({ body: raw }) => {
  const b = body(raw);
  const anyone = await q1("SELECT 1 AS x FROM users LIMIT 1");
  if (getLayout().allow_signup === false && anyone) fail(403, "Ask an admin to add you");
  // Anyone can ask for an account; it waits for an admin's approval (except the very first one, who becomes the admin)
  const user = await createUser(str(b, "name", { min: 1, max: 100 }), str(b, "pin", { pattern: PIN_RULE }), false, { approved: false });
  if (user.approved) return { token: makeToken(user.id), user: userOut(user) };
  return { pending: true, name: user.name, message: "Account created. An admin needs to approve it before you can sign in." };
}, { isPublic: true });

// ---------- my diary for a day ----------
// The logged-in user's diary for a date (null if not started), plus their latest earlier diary for "Copy from last diary".
route("GET", "/api/my/diaries/{date}", async ({ req, params }) => {
  const me = await currentUser(req);
  const date = dateParam(params.date);
  const d = await q1(`SELECT ${DIARY_COLS} FROM diaries WHERE user_id = $1 AND date = $2`, [me.id, date]);
  const prev = await q1(`SELECT ${DIARY_COLS} FROM diaries WHERE user_id = $1 AND date < $2 ORDER BY date DESC LIMIT 1`, [me.id, date]);
  return { diary: d ? diaryOut(d) : null, previous: prev ? { id: prev.id, date: prev.date, data: prev.data } : null };
});

// Save (create or update) the logged-in user's draft for a date. Submitted diaries are locked.
route("PUT", "/api/my/diaries/{date}", async ({ req, params, body: raw }) => {
  const me = await currentUser(req);
  const date = dateParam(params.date);
  if (date > today()) fail(422, "You can't fill in a diary for a future date");
  const data = await saveNewUnits(cleanDiary(body(raw).data), me.id);
  const existing = await q1(`SELECT ${DIARY_COLS} FROM diaries WHERE user_id = $1 AND date = $2`, [me.id, date]);
  if (existing && existing.status !== "draft") fail(409, "This diary has been submitted and is locked. An admin can reopen it.");
  const now = utcNow();
  const row = existing
    ? await q1(`UPDATE diaries SET data = $1::jsonb, updated_at = $2 WHERE id = $3 RETURNING ${DIARY_COLS}`, [JSON.stringify(data), now, existing.id])
    : await q1(`INSERT INTO diaries (user_id, date, data, status, created_at, updated_at) VALUES ($1, $2, $3::jsonb, 'draft', $4, $4)
                RETURNING ${DIARY_COLS}`, [me.id, date, JSON.stringify(data), now]);
  return { ...diaryOut(row), units: await allUnits() };
});

// Submit = the user signs it off as an accurate record (the "Construction Manager" signature). Locks it.
route("POST", "/api/diaries/{id}/submit", async ({ req, params }) => {
  const me = await currentUser(req);
  const d = await getDiary(intParam(params.id, "id"));
  if (d.user_id !== me.id) fail(403, "You can only submit your own diary");
  if (d.status !== "draft") fail(409, "This diary has already been submitted");
  const data = cleanDiary(d.data, { strict: true });
  const now = utcNow();
  return diaryOut(await q1(`UPDATE diaries SET data = $1::jsonb, status = 'submitted', submitted_at = $2, updated_at = $2 WHERE id = $3
                            RETURNING ${DIARY_COLS}`, [JSON.stringify(data), now, d.id]));
});

// ---------- viewing diaries ----------
// ?user_id=&from=&to=&status=  Users only ever get their own; admins get everyone's (or one user's).
route("GET", "/api/diaries", async ({ req, url }) => {
  const me = await currentUser(req);
  const where = [], args = [];
  const add = (sql, v) => { args.push(v); where.push(sql.replace("?", `$${args.length}`)); };
  const userId = url.searchParams.get("user_id");
  if (!me.is_admin) add("d.user_id = ?", me.id);
  else if (userId) add("d.user_id = ?", intParam(userId, "user_id"));
  for (const [key, sql] of [["from", "d.date >= ?"], ["to", "d.date <= ?"]]) {
    const v = url.searchParams.get(key);
    if (v) add(sql, dateParam(v, key));
  }
  const status = url.searchParams.get("status");
  if (status) {
    if (!["draft", "submitted"].includes(status)) fail(422, "status must be draft or submitted");
    add("d.status = ?", status);
  }
  const rows = await q(`SELECT ${DIARY_COLS.replace(/(^|,\s*)(\w+)/g, "$1d.$2")} FROM diaries d JOIN users u ON u.id = d.user_id
                        WHERE u.active ${where.length ? "AND " + where.join(" AND ") : ""} ORDER BY d.date DESC, lower(u.name) LIMIT 500`, args);
  return rows.map(diarySummary);
});

route("GET", "/api/diaries/{id}", async ({ req, params }) => {
  const { d } = await viewableDiary(req, intParam(params.id, "id"));
  return diaryOut(d);
});

// ---------- admin ----------
// Reopen: back to draft so its author can correct it (removes the sign-off).
route("POST", "/api/diaries/{id}/reopen", async ({ req, params }) => {
  await adminUser(req);
  const d = await getDiary(intParam(params.id, "id"));
  return diaryOut(await q1(`UPDATE diaries SET status = 'draft', submitted_at = NULL, updated_at = $1 WHERE id = $2 RETURNING ${DIARY_COLS}`,
    [utcNow(), d.id]));
});

// Excel download of one diary (same rules as viewing it)
route("GET", "/api/diaries/{id}/export", async ({ req, params }) => {
  const { d } = await viewableDiary(req, intParam(params.id, "id"));
  const user = await q1("SELECT name FROM users WHERE id = $1", [d.user_id]);
  return exportDiary(d, user?.name ?? "Removed user");
});

route("DELETE", "/api/diaries/{id}", async ({ req, params }) => {
  await adminUser(req);
  const gone = await q("DELETE FROM diaries WHERE id = $1 RETURNING id", [intParam(params.id, "id")]);
  if (!gone.length) fail(404, "Diary not found");
  return { ok: true };
});

route("GET", "/api/admin/users", async ({ req }) => {
  await adminUser(req);
  const counts = Object.fromEntries((await q("SELECT user_id, count(*)::int AS n FROM diaries GROUP BY user_id")).map((r) => [r.user_id, r.n]));
  return (await q(`SELECT ${USER_COLS} FROM users ORDER BY active DESC, lower(name)`))
    .map((u) => ({ ...userOut(u), active: u.active, approved: u.approved, diaries: counts[u.id] ?? 0 }));
});

// Sign-ups waiting for approval: Approve lets them in; Reject deletes the account (they have no diaries yet).
route("POST", "/api/admin/users/{id}/approve", async ({ req, params }) => {
  await adminUser(req);
  const gone = await q("UPDATE users SET approved = TRUE WHERE id = $1 RETURNING id", [intParam(params.id, "id")]);
  if (!gone.length) fail(404, "User not found");
  return { ok: true };
});
route("DELETE", "/api/admin/users/{id}/reject", async ({ req, params }) => {
  await adminUser(req);
  const gone = await q("DELETE FROM users WHERE id = $1 AND NOT approved RETURNING id", [intParam(params.id, "id")]);
  if (!gone.length) fail(404, "No sign-up waiting for approval with that id");
  return { ok: true };
});

route("POST", "/api/admin/users", async ({ req, body: raw }) => {
  await adminUser(req);
  const b = body(raw);
  return userOut(await createUser(str(b, "name", { min: 1, max: 100 }), str(b, "pin", { pattern: PIN_RULE }), b.is_admin === true));
});

route("PUT", "/api/admin/users/{id}/pin", async ({ req, params, body: raw }) => {
  await adminUser(req);
  const pin = str(body(raw), "pin", { pattern: PIN_RULE });
  const gone = await q("UPDATE users SET pin_hash = $1 WHERE id = $2 RETURNING id", [await hashPin(pin), intParam(params.id, "id")]);
  if (!gone.length) fail(404, "User not found");
  return { ok: true };
});

const activeAdmins = async () => (await q1("SELECT count(*)::int AS n FROM users WHERE is_admin AND active")).n;

route("PUT", "/api/admin/users/{id}/admin", async ({ req, params, body: raw }) => {
  const me = await adminUser(req);
  const make = body(raw).is_admin === true;
  const id = intParam(params.id, "id");
  if (!make && id === me.id) fail(400, "You can't remove your own admin rights");
  if (!make && (await activeAdmins()) <= 1) fail(400, "There must be at least one admin");
  const u = await q1(`UPDATE users SET is_admin = $1 WHERE id = $2 RETURNING ${USER_COLS}`, [make, id]);
  if (!u) fail(404, "User not found");
  return userOut(u);
});

// Remove hides the user and blocks their login, but keeps their diaries (restore brings them back).
route("DELETE", "/api/admin/users/{id}", async ({ req, params }) => {
  const me = await adminUser(req);
  const id = intParam(params.id, "id");
  if (id === me.id) fail(400, "You can't remove yourself");
  const u = await q1(`SELECT ${USER_COLS} FROM users WHERE id = $1`, [id]);
  if (!u) fail(404, "User not found");
  if (u.is_admin && (await activeAdmins()) <= 1) fail(400, "You can't remove the last admin");
  await q("UPDATE users SET active = FALSE WHERE id = $1", [id]);
  return { ok: true };
});

route("POST", "/api/admin/users/{id}/restore", async ({ req, params }) => {
  await adminUser(req);
  const gone = await q("UPDATE users SET active = TRUE WHERE id = $1 RETURNING id", [intParam(params.id, "id")]);
  if (!gone.length) fail(404, "User not found");
  return { ok: true };
});

