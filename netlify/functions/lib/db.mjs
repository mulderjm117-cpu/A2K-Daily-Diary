// Database access. On Netlify this is Netlify Database (Postgres); the local dev server plugs in an
// in-process Postgres (PGlite) with setDb(). Dates and times are selected as text so they come back as stored.
let db = null;

export function setDb(adapter) { db = adapter; }

async function connect() {
  const { getConnectionString } = await import("@netlify/database");
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: getConnectionString(), max: 3 });
  return { query: async (text, params) => (await pool.query(text, params)).rows };
}

export async function q(text, params = []) {
  if (!db) db = await connect();
  return db.query(text, params);
}
export const q1 = async (text, params) => (await q(text, params))[0] ?? null;

export const USER_COLS = "id, name, pin_hash, is_admin, active";
export const DIARY_COLS = `id, user_id, date::text AS date, data, status, submitted_at::text AS submitted_at,
  approved_by, approved_at::text AS approved_at, client_name, client_date::text AS client_date,
  created_at::text AS created_at, updated_at::text AS updated_at`;
