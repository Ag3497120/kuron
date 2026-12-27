// The Worker as Cloudflare runs it (workerd, through Miniflare), with its own D1 and KV, and stand-ins for the two sites
// it asks: GitHub, and the document a client publishes about itself. Nothing leaves this computer.
import "../build.mjs";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions, Response as MfResponse } from "miniflare";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

const at = (p) => fileURLToPath(new URL("../" + p, import.meta.url));
const freePort = () => new Promise((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
export const CLIENT_ID = "https://claude.test/client.json", REDIRECT = "https://claude.ai/api/mcp/auth_callback";

export async function startWorker(vars = {}) {
  const out = await build({ entryPoints: [at("worker.js")], bundle: true, format: "esm", write: false, platform: "neutral", mainFields: ["module", "main"], conditions: ["workerd", "worker", "import"], external: ["cloudflare:*", "node:*"], logLevel: "silent" });
  const port = await freePort(), origin = `http://localhost:${port}`;
  const github = { id: 1001, login: "owner", asked: [] };   // who GitHub says signed in
  const client = { client_id: CLIENT_ID, client_name: "Claude (test)", redirect_uris: [REDIRECT, "https://elsewhere.test/cb"], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
  const options = (more) => convertV4MiniflareOptions({
    host: "127.0.0.1", port, modules: true, script: out.outputFiles[0].text,
    compatibilityDate: "2026-11-01", compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
    kvNamespaces: ["OAUTH_KV"], d1Databases: ["DB"],
    bindings: { PUBLIC_ORIGIN: origin, GITHUB_CLIENT_ID: "gh-client", GITHUB_CLIENT_SECRET: "gh-secret", SESSION_SECRET: "s".repeat(40), ALLOWED_GITHUB_IDS: "1001", ...vars, ...more },
    assets: { directory: at("public"), assetConfig: { html_handling: "none", not_found_handling: "none" }, routerConfig: { has_user_worker: true } },
    outboundService(request) {
      const u = new URL(request.url); github.asked.push(u.href);
      const j = (o) => new MfResponse(JSON.stringify(o), { headers: { "content-type": "application/json" } });
      if (u.href === CLIENT_ID) return j(client);
      if (u.href === "https://github.com/login/oauth/access_token") return j({ access_token: "gh-token" });
      if (u.href === "https://api.github.com/user") return j({ id: github.id, login: github.login });
      return new MfResponse("no such site in this test: " + u.href, { status: 599 });
    },
  });
  const mf = new Miniflare(options());
  await mf.ready;
  const db = await mf.getD1Database("DB");
  for (const s of readFileSync(at("schema.sql"), "utf8").replace(/^--.*$/gm, "").split(";").map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean)) await db.prepare(s).run();
  return { mf, db, origin, github, change: (more) => mf.setOptions(options(more)), stop: () => mf.dispose() };
}

// a browser's cookies, for walking through the sign-in by hand
export function browser() {
  const jar = new Map();
  return {
    jar,
    async go(url, init = {}) {
      const r = await fetch(url, { redirect: "manual", ...init, headers: { ...(init.headers || {}), cookie: [...jar].map(([k, v]) => k + "=" + v).join("; ") } });
      for (const c of r.headers.getSetCookie()) { const [kv] = c.split(";"), i = kv.indexOf("="); /max-age=0/i.test(c) ? jar.delete(kv.slice(0, i)) : jar.set(kv.slice(0, i), kv.slice(i + 1)); }
      return r;
    },
  };
}
// the person's side of Claude's sign-in: the consent page, "つなぐ", GitHub. Returns the last answer.
export async function consent(authorizeUrl, { decision = "approve", b = browser() } = {}) {
  const shown = await b.go(authorizeUrl), html = await shown.text();
  if (shown.status !== 200) return { r: shown, html };
  const handle = /name="handle" value="([^"]+)"/.exec(html)[1];
  const sent = await b.go(new URL(authorizeUrl).origin + "/authorize", { method: "POST", body: new URLSearchParams({ handle, decision }), headers: { "content-type": "application/x-www-form-urlencoded" } });
  if (decision !== "approve") return { r: sent, html };
  const gh = new URL(sent.headers.get("location"));
  const back = gh.searchParams.get("redirect_uri") + "?" + new URLSearchParams({ code: "gh-code", state: gh.searchParams.get("state") });
  const r = await b.go(back);
  return { r, html, gh, back, b };
}
