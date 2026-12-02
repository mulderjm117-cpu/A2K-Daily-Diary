// Daily Diary API: one Netlify Function that answers every /api/... request (endpoints in lib/routes.mjs).
import { HttpError, currentUser } from "./lib/common.mjs";
import { match } from "./lib/routes.mjs";

const json = (status, data) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

export default async function handler(req) {
  const url = new URL(req.url);
  const found = match(req.method, url.pathname.replace(/\/+$/, "") || "/");
  if (!found.handler) return json(found.status, { detail: found.status === 405 ? "Method Not Allowed" : "Not Found" });
  let body;
  if (["POST", "PUT", "PATCH"].includes(req.method)) {
    const text = await req.text();
    if (text) {
      try { body = JSON.parse(text); } catch { return json(422, { detail: "The request wasn't valid JSON" }); }
    }
  }
  try {
    // Nothing is visible without logging in: every endpoint except the sign-in ones needs a valid login.
    if (!found.isPublic) await currentUser(req);
    const result = await found.handler({ req, url, params: found.params, body });
    return result instanceof Response ? result : json(200, result);
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { detail: e.detail });
    console.error(e);
    return json(500, { detail: "Something went wrong on the server. Please try again." });
  }
}

export const config = { path: "/api/*" };
