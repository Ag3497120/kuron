import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeD1, SCHEMA } from "./helpers/d1.mjs";
import { route } from "../server/router.js";

// The API key lives only in Cloudflare's secrets (wrangler secret put). It is not in the files of this folder, and nothing
// the Worker answers or logs carries it, also when the call to the model fails with the key in its message.
const NAMES = ["ANTHROPIC_API_KEY", "GITHUB_CLIENT_SECRET", "SESSION_SECRET"];

test("the settings that are published hold no secret, and the script gives each one to wrangler's hidden prompt", () => {
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  for (const line of toml.split("\n").filter((l) => !l.trim().startsWith("#"))) for (const n of NAMES) assert.equal(line.includes(n), false, line);
  assert.doesNotMatch(toml, /sk-ant-/);
  const script = readFileSync(new URL("../deploy-try.sh", import.meta.url), "utf8");
  for (const n of NAMES) for (const line of script.split("\n").filter((l) => l.includes(n) && !l.trim().startsWith("#"))) assert.match(line, new RegExp("\\$W secret put " + n + "\\b"), line);
  assert.doesNotMatch(readFileSync(new URL("../.dev.vars.example", import.meta.url), "utf8"), /^[A-Z_]+=.+/m, "the example has names only");
});

test("no answer and no log carries a secret, whatever goes wrong", async (t) => {
  const secrets = { ANTHROPIC_API_KEY: "sk-ant-the-key", GITHUB_CLIENT_SECRET: "the-client-secret", SESSION_SECRET: "the-session-secret-the-session-secret" };
  const env = { ...secrets, LIVE_ORIGIN: "https://pages.test", LIVE_PAGE_URL: "https://pages.test/kuron/live/", GITHUB_CLIENT_ID: "cid", DB: makeD1(SCHEMA), LIVE_START: "2000-01-01T00:00:00Z", LIVE_END: "2999-01-01T00:00:00Z", LIVE_DAILY_USD: "all", LIVE_BUDGET_USD: "195" };
  const said = [];
  for (const k of ["log", "info", "warn", "error", "debug"]) t.mock.method(console, k, (...a) => said.push(a.map(String).join(" ")));
  const failures = [null, ...[400, 401, 403, 429, 500, 529].map((status) => Object.assign(new Error(`${status} x-api-key: ${secrets.ANTHROPIC_API_KEY}`), { status, headers: { "x-api-key": secrets.ANTHROPIC_API_KEY } }))];
  for (const failure of failures) {
    const deps = { now: () => new Date(), where: () => ({ country: "JP" }), waitUntil: () => {}, fetch: async () => { throw new Error(secrets.GITHUB_CLIENT_SECRET); }, callModel: async () => { if (failure) throw failure; return { stop_reason: "end_turn", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 1, output_tokens: 1 } }; } };
    for (const [method, path, body] of [["GET", "/api/try/me"], ["POST", "/api/try/messages", { role: "chat", messages: [{ role: "user", content: "x" }] }], ["POST", "/api/try/messages", { role: "event", messages: [{ role: "user", content: "x" }] }], ["POST", "/api/try/messages", "not a turn"], ["GET", "/api/live/me"], ["GET", "/api/live/login"], ["GET", "/api/live/callback?code=c&state=s"], ["POST", "/api/live/design", {}], ["GET", "/nothing"]]) {
      const r = await route(new Request("https://api.test" + path, { method, headers: { "cf-connecting-ip": "203.0.113.5", cookie: "kl_state=s" }, body: body && JSON.stringify(body) }), env, deps);
      const all = JSON.stringify([...r.headers]) + (await r.text());
      for (const [name, value] of Object.entries(secrets)) assert.equal(all.includes(value), false, name + " in " + method + " " + path);
    }
  }
  for (const value of Object.values(secrets)) assert.equal(said.join("\n").includes(value), false, "a secret was logged");
});
