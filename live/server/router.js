import { json } from "./session.js";
import { login, callback, me } from "./auth.js";
import { design } from "./run.js";
import { tryMe, tryMessages } from "./try.js";

// The live trial (one Sonnet 5.5 design per account, built by Gemini Nano in the visitor's Chrome) is retired: its call
// answers "closed" unless LIVE_DESIGN is "on". The try site needs no sign-in (it answers by country, try.js).
const liveDesign = (request, env, deps) => (env.LIVE_DESIGN === "on" ? design(request, env, deps) : json(403, { error: "closed" }));

const routes = {
  "/api/live/login": { GET: login },
  "/api/live/callback": { GET: callback },
  "/api/live/me": { GET: me },
  "/api/live/design": { POST: liveDesign },
  // the try site (pages/try/): kuron in the visitor's browser, Haiku 5.5 through here
  "/api/try/me": { GET: tryMe },
  "/api/try/messages": { POST: tryMessages },
};

const CORS_PATHS = new Set(["/api/live/me", "/api/live/design", "/api/try/me", "/api/try/messages"]);

export async function route(request, env, deps) {
  const path = new URL(request.url).pathname.replace(/\/+$/, "") || "/";
  const entry = routes[path];
  if (!entry) return json(404, { error: "not-found" });
  const cors = Boolean(env.LIVE_ORIGIN) && CORS_PATHS.has(path);
  if (cors && request.method === "OPTIONS") {
    const headers = new Headers();
    headers.set("access-control-allow-origin", env.LIVE_ORIGIN);
    headers.set("access-control-allow-methods", "GET, POST");
    headers.set("access-control-allow-headers", "authorization, content-type");
    headers.set("access-control-max-age", "600");
    headers.set("vary", "Origin");
    return new Response(null, { status: 204, headers });
  }
  const handler = entry[request.method];
  const response = handler ? await handler(request, env, deps) : json(405, { error: "method" });
  if (!cors) return response;
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", env.LIVE_ORIGIN);
  headers.set("vary", "Origin");
  return new Response(response.body, { status: response.status, headers });
}
