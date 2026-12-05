import { test } from "node:test";
import assert from "node:assert/strict";
import { makeD1, SCHEMA } from "./helpers/d1.mjs";
import { signSession } from "../server/session.js";
import { route } from "../server/router.js";
import { tryCost, readTryRequest } from "../server/try.js";

// The try site's endpoint (live/server/try.js): Haiku 5.5 only, kuron's turns only, each visitor's cap and the site's.
const SECRET = "s".repeat(32);
const ORIGIN = "https://pages.test";
const API = "https://api.test";
const env = (extra = {}) => ({
  SESSION_SECRET: SECRET, LIVE_ORIGIN: ORIGIN, LIVE_PAGE_URL: ORIGIN + "/kuron/live/", TRY_PAGE_URL: ORIGIN + "/kuron/try/",
  LIVE_START: "2000-01-01T00:00:00Z", LIVE_END: "2999-01-01T00:00:00Z", LIVE_DAILY_USD: "15", LIVE_BUDGET_USD: "200",
  TRY_USER_DAILY_USD: "0.5", GITHUB_CLIENT_ID: "cid", DB: makeD1(SCHEMA), ...extra,
});
const NOW = new Date("2026-12-06T03:00:00Z");
const REPLY = { stop_reason: "end_turn", content: [{ type: "text", text: "舞台を作りました。" }], usage: { input_tokens: 20000, output_tokens: 1000 } };
function deps(reply = REPLY) {
  const calls = [];
  return { calls, now: () => NOW, fetch: async () => new Response("{}"), waitUntil: () => {}, callModel: async (req) => { calls.push(req); if (reply instanceof Error) throw reply; return reply; } };
}
const token = (id = 42, login = "octo") => signSession({ id, login, exp: Math.floor(NOW.getTime() / 1000) + 3600 }, SECRET);
const BODY = { role: "chat", system: "You are the designer.", messages: [{ role: "user", content: "伝言板を作って" }], tools: [{ name: "write_page", description: "Write a page.", input_schema: { type: "object", properties: {} } }], max_tokens: 99999, model: "claude-opus-5-5" };
async function post(e, d, body, tok) {
  return route(new Request(API + "/api/try/messages", { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(body) }), e, d);
}

test("a call needs a sign-in, and the window", async () => {
  const e = env();
  assert.equal((await post(e, deps(), BODY, null)).status, 401);
  const closed = await post(env({ LIVE_END: "2001-01-01T00:00:00Z" }), deps(), BODY, await token());
  assert.equal(closed.status, 403);
  assert.deepEqual(await closed.json(), { error: "closed" });
});

test("only kuron's turns pass: the model is Haiku 5.5, the size is capped, the visitor's id is a hash", async () => {
  const e = env(), d = deps();
  const r = await post(e, d, BODY, await token());
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("access-control-allow-origin"), ORIGIN);
  const got = await r.json();
  assert.deepEqual(got.content, REPLY.content);
  assert.equal(got.cost, tryCost(REPLY.usage, e).micros / 1e6);
  const req = d.calls[0];
  assert.equal(req.model, "claude-haiku-5-5", "the body's model is ignored");
  assert.equal(req.max_tokens, 12000, "max_tokens is capped for the designer");
  assert.deepEqual(req.output_config, { effort: "medium" });
  assert.match(req.metadata.user_id, /^[0-9a-f]{32}$/);
  assert.notEqual(req.metadata.user_id, "42", "the GitHub id itself is not sent");
  assert.equal("temperature" in req, false);
  // the shapes kuron never sends are refused
  for (const bad of [{ ...BODY, role: "admin" }, { ...BODY, messages: [] }, { ...BODY, messages: [{ role: "assistant", content: "x" }] }, { ...BODY, tools: [{ name: "Bad Name", description: "", input_schema: {} }] }, { ...BODY, system: 5 }]) {
    const x = await post(e, d, bad, await token());
    assert.equal(x.status, 400, JSON.stringify(bad).slice(0, 80));
  }
  assert.equal((await post(e, d, { ...BODY, messages: [{ role: "user", content: "x".repeat(400000) }] }, await token())).status, 413);
  const ev = readTryRequest({ ...BODY, role: "event", effort: "low" }, e, "h").req;
  assert.equal(ev.max_tokens, 4000);
  assert.deepEqual(ev.output_config, { effort: "low" });
});

test("what a call cost is settled in the site's ledger and the visitor's", async () => {
  const e = env(), d = deps();
  await post(e, d, BODY, await token());
  const spent = tryCost(REPLY.usage, e).micros;
  const b = await e.DB.prepare("SELECT spent_micros, reserved_micros FROM budget WHERE day = ?1").bind("2026-12-06").first();
  assert.deepEqual(b, { spent_micros: spent, reserved_micros: 0 });
  const u = await e.DB.prepare("SELECT spent_micros, reserved_micros, calls FROM try_usage WHERE gh_id = ?1").bind(42).first();
  assert.deepEqual(u, { spent_micros: spent, reserved_micros: 0, calls: 1 });
  // a failed call costs nothing and holds nothing back
  const fail = await post(e, deps(new Error("down")), BODY, await token());
  assert.equal(fail.status, 502);
  const u2 = await e.DB.prepare("SELECT spent_micros, reserved_micros FROM try_usage WHERE gh_id = ?1").bind(42).first();
  assert.deepEqual(u2, { spent_micros: spent, reserved_micros: 0 });
});

test("each visitor's cap, then the site's", async () => {
  const tiny = env({ TRY_USER_DAILY_USD: "0.000001" });
  const r = await post(tiny, deps(), BODY, await token());
  assert.equal(r.status, 429);
  assert.deepEqual(await r.json(), { error: "user-budget" });
  const site = env({ LIVE_DAILY_USD: "0.000001" });
  const s = await post(site, deps(), BODY, await token());
  assert.equal(s.status, 429);
  assert.deepEqual(await s.json(), { error: "budget" });
  const u = await site.DB.prepare("SELECT reserved_micros FROM try_usage WHERE gh_id = ?1").bind(42).first();
  assert.equal(u.reserved_micros, 0, "the visitor's reservation is given back when the site's cap refuses");
});

test("a refusal comes back as one, with nothing to run", async () => {
  const r = await post(env(), deps({ stop_reason: "refusal", content: [{ type: "text", text: "no" }], usage: { input_tokens: 10, output_tokens: 1 } }), BODY, await token());
  const got = await r.json();
  assert.equal(got.stop_reason, "refusal");
  assert.deepEqual(got.content, []);
});

test("me says whether the visitor can go on today", async () => {
  const e = env();
  const anon = await (await route(new Request(API + "/api/try/me", { headers: { origin: ORIGIN } }), e, deps())).json();
  assert.equal(anon.signedIn, false);
  assert.equal(anon.model, "claude-haiku-5-5");
  const me = await (await route(new Request(API + "/api/try/me", { headers: { origin: ORIGIN, authorization: "Bearer " + (await token()) } }), e, deps())).json();
  assert.deepEqual([me.signedIn, me.login, me.budget, me.capToday], [true, "octo", true, 0.5]);
});

test("a sign-in started on the try site comes back to the try page", async () => {
  const e = env({ GITHUB_CLIENT_SECRET: "x" });
  const l = await route(new Request(API + "/api/live/login?to=try"), e, deps());
  assert.equal(l.status, 302);
  const set = l.headers.getSetCookie().join("; ");
  assert.match(set, /kl_to=try/);
  const state = /kl_state=([0-9a-f]+)/.exec(set)[1];
  const gh = { ...deps(), fetch: async (url) => (String(url).endsWith("/access_token") ? new Response(JSON.stringify({ access_token: "t" })) : new Response(JSON.stringify({ id: 42, login: "octo", created_at: "2020-01-01T00:00:00Z" }))) };
  const cb = await route(new Request(API + "/api/live/callback?code=c&state=" + state, { headers: { cookie: "kl_state=" + state + "; kl_to=try" } }), e, gh);
  assert.match(cb.headers.get("location"), /^https:\/\/pages\.test\/kuron\/try\/#s=/);
  // without it, the live trial's page as before
  const cb2 = await route(new Request(API + "/api/live/callback?code=c&state=" + state, { headers: { cookie: "kl_state=" + state } }), e, gh);
  assert.match(cb2.headers.get("location"), /^https:\/\/pages\.test\/kuron\/live\/#s=/);
});
