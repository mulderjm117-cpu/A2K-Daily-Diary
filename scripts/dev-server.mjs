// Runs the app on this computer, without the Netlify CLI:
//   npm run dev                          -> http://localhost:8888 with a local database in .local-db/
//   PORT=8792 DB_DIR=/tmp/x node scripts/dev-server.mjs
// Serves public/ like Netlify does and sends /api/... to the same function code that runs on Netlify.
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb } from "./local-db.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT || 8888);
process.env.SECRET_KEY ||= existsSync(join(root, ".secret_key")) ? readFileSync(join(root, ".secret_key"), "utf8").trim() : "local-dev-only-secret";

const local = await openLocalDb({ dir: process.env.DB_DIR || join(root, ".local-db"), root });
const { setDb } = await import("../netlify/functions/lib/db.mjs");
setDb(local);
const { default: api } = await import("../netlify/functions/api.mjs");

const types = { ".html": "text/html; charset=utf-8", ".js": "application/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon" };
const publicDir = join(root, "public");

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (url.pathname.startsWith("/api/") || url.pathname === "/api") {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const request = new Request(url, { method: req.method, headers: req.headers,
      body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) });
    const response = await api(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
    return;
  }
  let file = normalize(join(publicDir, decodeURIComponent(url.pathname)));
  if (!file.startsWith(publicDir)) { res.writeHead(403).end(); return; }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) { res.writeHead(404).end("Not found"); return; }
  res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
  res.end(readFileSync(file));
}).listen(port, () => console.log(`Daily Diary running at http://localhost:${port}`));
