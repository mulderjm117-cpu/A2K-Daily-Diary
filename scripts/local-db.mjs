// An in-process Postgres (PGlite) for running the app on this computer. Applies the same migrations Netlify does.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

export async function openLocalDb({ dir, root }) {
  const pg = dir ? new PGlite(dir) : new PGlite();
  const query = async (text, params = []) => (await pg.query(text, params)).rows;
  await query("CREATE TABLE IF NOT EXISTS _local_migrations (name TEXT PRIMARY KEY)");
  const migDir = join(root, "netlify/database/migrations");
  for (const name of readdirSync(migDir).sort()) {
    if ((await query("SELECT 1 FROM _local_migrations WHERE name = $1", [name])).length) continue;
    await pg.exec(readFileSync(join(migDir, name, "migration.sql"), "utf8"));
    await query("INSERT INTO _local_migrations (name) VALUES ($1)", [name]);
  }
  return { query, close: () => pg.close() };
}
