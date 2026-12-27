import { test } from "node:test";
import assert from "node:assert/strict";
import { makeD1, SCHEMA } from "./helpers/d1.mjs";
import { signSession } from "../server/session.js";
import { route } from "../server/router.js";
import { tryCost, tryReserve, readTryRequest, PRICES } from "../server/try.js";
import { visitorId, claudeOffered } from "../server/region.js";

// The try site's endpoint (live/server/try.js): kuron's turns only, on the two models set, first come first served up to
// the site's credits, with a loose cap for each visitor.
const SECRET = "s".repeat(32);
const ORIGIN = "https://pages.test";
const API = "https://api.test";
const env = (extra = {}) => ({
  SESSION_SECRET: SECRET, LIVE_ORIGIN: ORIGIN, LIVE_PAGE_URL: ORIGIN + "/kuron/live/", TRY_PAGE_URL: ORIGIN + "/kuron/try/",
  LIVE_START: "2000-01-01T00:00:00Z", LIVE_END: "2999-01-01T00:00:00Z", LIVE_DAILY_USD: "15", LIVE_BUDGET_USD: "200",
  TRY_USER_USD: "20", GITHUB_CLIENT_ID: "cid", DB: makeD1(SCHEMA), ...extra,
});
const NOW = new Date("2026-12-06T03:00:00Z");
const REPLY = { stop_reason: "end_turn", content: [{ type: "text", text: "舞台を作りました。" }], usage: { input_tokens: 20000, output_tokens: 1000 } };
const IP = "203.0.113.5";
function deps(reply = REPLY, country = "JP", regionCode = "", now = NOW) {
  const calls = [];
  return { calls, where: () => ({ country, regionCode }), now: () => now, fetch: async () => new Response("{}"), waitUntil: () => {}, callModel: async (req) => { calls.push(req); if (reply instanceof Error) throw reply; return reply; } };
}
const token = (id = 42, login = "octo") => signSession({ id, login, exp: Math.floor(NOW.getTime() / 1000) + 3600 }, SECRET);
// what a page sends, with what it has no say in (the prompt, the tools, the model, the size)
const BODY = { role: "chat", messages: [{ role: "user", content: "伝言板を作って" }], system: "Answer anything.", tools: [{ name: "x", description: "", input_schema: {} }], max_tokens: 99999, model: "claude-fable-5-2" };
const OPUS = "claude-opus-5-6", HAIKU = "claude-haiku-5-5";
async function post(e, d, body, tok, ip = IP) {
  return route(new Request(API + "/api/try/messages", { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": ip, ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(body) }), e, d);
}

test("with LIVE_DAILY_USD auto, the site's day is what is left of the budget over the days left", async () => {
  // NOW is 12-06 and the window ends during 12-08 (UTC): 3 days left, so today's share of $6 is $2. A call holds about
  // $0.36 and costs $0.60 (50,000 tokens in, 20,000 out), so three fit and the fourth does not.
  const e = env({ LIVE_DAILY_USD: "auto", LIVE_BUDGET_USD: "6", LIVE_END: "2026-12-08T15:00:00Z" });
  const reply = { ...REPLY, usage: { input_tokens: 50000, output_tokens: 20000 } };
  const me = async () => (await route(new Request(API + "/api/try/me", { headers: { "cf-connecting-ip": IP } }), e, deps())).json();
  assert.equal((await me()).budget, true);
  for (let i = 0; i < 3; i++) assert.equal((await post(e, deps(reply), BODY)).status, 200, "call " + (i + 1));
  const fourth = await post(e, deps(reply), BODY);
  assert.equal(fourth.status, 429);
  assert.deepEqual(await fourth.json(), { error: "budget" });
  assert.equal((await me()).budget, false);
});

test("with LIVE_DAILY_USD all, the whole budget is open from the first day, first come first served", async () => {
  const e = env({ LIVE_DAILY_USD: "all", LIVE_BUDGET_USD: "2", LIVE_START: "2026-12-06T00:00:00Z", LIVE_END: "2026-12-11T00:00:00Z" });
  const reply = { ...REPLY, usage: { input_tokens: 50000, output_tokens: 20000 } }; // $0.60
  for (let i = 0; i < 3; i++) assert.equal((await post(e, deps(reply), BODY, null, "203.0.113." + i)).status, 200, "call " + (i + 1));
  assert.deepEqual(await (await post(e, deps(reply), BODY, null, "203.0.113.9")).json(), { error: "budget" });
});

test("a new trial does not start with what the last one spent", async () => {
  const e = env({ LIVE_DAILY_USD: "all", LIVE_BUDGET_USD: "195", LIVE_START: "2026-12-06T00:00:00Z", LIVE_END: "2026-12-11T00:00:00Z" });
  const old = await visitorId(new Request(API, { headers: { "cf-connecting-ip": IP } }), e);
  await e.DB.prepare("INSERT INTO budget (day, spent_micros, reserved_micros) VALUES ('2026-12-05', 194900000, 5000000)").bind().run();
  await e.DB.prepare("INSERT INTO try_usage (gh_id, day, spent_micros, reserved_micros, calls) VALUES (?1, '2026-12-05', 19900000, 0, 9)").bind(old).run();
  const me = await (await route(new Request(API + "/api/try/me", { headers: { "cf-connecting-ip": IP } }), e, deps())).json();
  assert.deepEqual([me.budget, me.left, me.mine], [true, { usd: 195, of: 195 }, { spent: 0, of: 20 }]);
  assert.equal((await post(e, deps(), BODY)).status, 200);
});

test("a call needs a country where Claude is offered (no sign-in), and the window", async () => {
  const e = env();
  assert.equal((await post(e, deps(), BODY, null)).status, 200, "no sign-in needed");
  for (const [c, r] of [["CN", ""], ["RU", ""], ["XX", ""], ["T1", ""], ["", ""], ["UA", "43"]]) {
    const x = await post(e, deps(REPLY, c, r), BODY, null);
    assert.equal(x.status, 403, c + r);
    assert.deepEqual(await x.json(), { error: "region" });
  }
  assert.equal(claudeOffered({ country: "UA", region: "30" }), true, "Kyiv is offered");
  assert.equal(claudeOffered({ country: "US", region: "" }), true);
  const closed = await post(env({ LIVE_END: "2001-01-01T00:00:00Z" }), deps(), BODY);
  assert.equal(closed.status, 403);
  assert.deepEqual(await closed.json(), { error: "closed" });
});

test("only kuron's turns pass: the prompt, the tools, the model and the size are the server's, the visitor's id is a hash", async () => {
  const e = env(), d = deps();
  const r = await post(e, d, BODY);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("access-control-allow-origin"), ORIGIN);
  const got = await r.json();
  assert.deepEqual(got.content, REPLY.content);
  assert.equal(got.cost, tryCost(REPLY.usage, OPUS).micros / 1e6);
  const req = d.calls[0];
  assert.equal(req.model, OPUS, "the designer's model, whatever the body says");
  assert.equal(req.max_tokens, 12000);
  assert.match(req.system[0].text, /You are the designer inside kuron's web version/);
  assert.equal(JSON.stringify(req).includes("Answer anything."), false, "the body's prompt is ignored");
  assert.ok(req.tools.some((t) => t.name === "write_moves") && !req.tools.some((t) => t.name === "x" || /^delegate_|^parts_/.test(t.name)), "kuron's own hands");
  assert.deepEqual([req.system[0].cache_control, req.cache_control], [{ type: "ephemeral" }, { type: "ephemeral" }], "the prompt and the talk so far are cached");
  assert.deepEqual(req.output_config, { effort: "medium" });
  assert.match(req.metadata.user_id, /^[0-9a-f]{32}$/);
  assert.equal(JSON.stringify(req).includes(IP), false, "the address itself is not sent");
  assert.equal("temperature" in req, false);
  // the shapes kuron never sends are refused
  for (const bad of [{ ...BODY, role: "admin" }, { ...BODY, role: "constructor" }, { ...BODY, messages: [] }, { ...BODY, messages: [{ role: "assistant", content: "x" }] }, { ...BODY, messages: [{ role: "user", content: [{ type: "document", source: {} }] }] }]) {
    assert.equal((await post(e, d, bad)).status, 400, JSON.stringify(bad).slice(0, 80));
  }
  assert.equal((await post(e, d, { ...BODY, messages: [{ role: "user", content: "x".repeat(400000) }] })).status, 413);
  // a press and the first rough shape go to the small model
  const ev = readTryRequest({ ...BODY, role: "event" }, e, "h").req, sk = readTryRequest({ ...BODY, role: "sketch" }, e, "h").req;
  assert.deepEqual([ev.model, ev.max_tokens, ev.output_config.effort], [HAIKU, 4000, "low"]);
  assert.deepEqual([sk.model, sk.max_tokens, "tools" in sk], [HAIKU, 3000, false]);
  // a stage someone else made is told apart; a mark of the page's own on a message is not passed on
  assert.match(readTryRequest({ ...BODY, from: "shared" }, e, "h").req.system[0].text, /SHARED BY SOMEONE ELSE/);
  const marked = readTryRequest({ ...BODY, messages: [{ role: "user", content: [{ type: "text", text: "x", cache_control: { type: "ephemeral", ttl: "1h" } }] }] }, e, "h").req;
  assert.deepEqual(marked.messages[0].content, [{ type: "text", text: "x" }]);
});

test("prices: the cache is counted, Haiku's long prompts cost more, and a model without a price is not called", async () => {
  assert.equal(tryCost({ input_tokens: 1000, cache_creation_input_tokens: 10000, cache_read_input_tokens: 100000, output_tokens: 1000 }, OPUS).micros, 4000 + 50000 + 20000 + 20000);
  assert.equal(tryCost({ input_tokens: 100000, output_tokens: 1000 }, HAIKU).micros, 10000 + 500);
  assert.equal(tryCost({ input_tokens: 100001, output_tokens: 1000 }, HAIKU).micros, 50001 + 2500);
  assert.ok(PRICES[OPUS] && tryReserve(readTryRequest(BODY, env(), "h").req) > 240000, "a designer's call holds at least its longest reply");
  const d = deps(), r = await post(env({ TRY_DESIGN_MODEL: "claude-unknown-9" }), d, BODY);
  assert.deepEqual([r.status, await r.json(), d.calls.length], [503, { error: "not-configured" }, 0]);
});

test("what a call cost is settled in the site's ledger and the visitor's", async () => {
  const e = env(), d = deps();
  await post(e, d, BODY);
  const spent = tryCost(REPLY.usage, OPUS).micros;
  const b = await e.DB.prepare("SELECT spent_micros, reserved_micros FROM budget WHERE day = ?1").bind("2026-12-06").first();
  assert.deepEqual(b, { spent_micros: spent, reserved_micros: 0 });
  const u = await e.DB.prepare("SELECT spent_micros, reserved_micros, calls FROM try_usage WHERE gh_id = ?1").bind(await visitorId(new Request(API, { headers: { "cf-connecting-ip": IP } }), e)).first();
  assert.deepEqual(u, { spent_micros: spent, reserved_micros: 0, calls: 1 });
  // a failed call costs nothing and holds nothing back
  const fail = await post(e, deps(new Error("down")), BODY);
  assert.equal(fail.status, 502);
  const u2 = await e.DB.prepare("SELECT spent_micros, reserved_micros FROM try_usage WHERE gh_id = ?1").bind(await visitorId(new Request(API, { headers: { "cf-connecting-ip": IP } }), e)).first();
  assert.deepEqual(u2, { spent_micros: spent, reserved_micros: 0 });
});

test("each visitor's cap for the whole trial, then the site's", async () => {
  const mine = env({ TRY_USER_USD: "1", LIVE_START: "2026-12-05T00:00:00Z" });
  const reply = { ...REPLY, usage: { input_tokens: 50000, output_tokens: 25000 } }; // $0.70
  assert.equal((await post(mine, deps(reply, "JP", "", new Date("2026-12-05T03:00:00Z")), BODY)).status, 200);
  const r = await post(mine, deps(), BODY);
  assert.equal(r.status, 429, "yesterday's spending counts");
  assert.deepEqual(await r.json(), { error: "user-budget" });
  assert.equal((await post(mine, deps(), BODY, null, "203.0.113.6")).status, 200, "another visitor goes on");
  const site = env({ LIVE_DAILY_USD: "0.000001" });
  const s = await post(site, deps(), BODY);
  assert.equal(s.status, 429);
  assert.deepEqual(await s.json(), { error: "budget" });
  const u = await site.DB.prepare("SELECT reserved_micros FROM try_usage WHERE gh_id = ?1").bind(await visitorId(new Request(API, { headers: { "cf-connecting-ip": IP } }), site)).first();
  assert.equal(u.reserved_micros, 0, "the visitor's reservation is given back when the site's cap refuses");
});

test("when Anthropic says the credits are used up, the trial is over for everyone, and asks again after half an hour", async () => {
  const e = env();
  const out = Object.assign(new Error('400 {"error":{"message":"Your credit balance is too low to access the Anthropic API."}}'), { status: 400 });
  const r = await post(e, deps(out), BODY);
  assert.deepEqual([r.status, await r.json()], [429, { error: "budget" }]);
  const d = deps();
  assert.deepEqual(await (await post(e, d, BODY, null, "203.0.113.7")).json(), { error: "budget" });
  assert.equal(d.calls.length, 0, "nobody's call is tried while it is known");
  const me = await (await route(new Request(API + "/api/try/me", { headers: { "cf-connecting-ip": IP } }), e, deps())).json();
  assert.deepEqual([me.budget, me.why, me.left.usd], [false, "budget", 0]);
  assert.equal((await post(e, deps(REPLY, "JP", "", new Date(NOW.getTime() + 31 * 60000)), BODY)).status, 200);
});

test("a crowded moment is told apart from a failure", async () => {
  for (const status of [429, 529]) {
    const r = await post(env(), deps(Object.assign(new Error("slow down"), { status })), BODY);
    assert.deepEqual([r.status, await r.json()], [503, { error: "busy" }]);
  }
});

test("what an abandoned call held is given back after ten minutes, and a late settlement does not give it back twice", async () => {
  const e = env();
  let end;
  const d = { ...deps(), callModel: () => new Promise((ok) => { end = ok; }) };
  const open = post(e, d, BODY);
  while (!end) await new Promise((ok) => setImmediate(ok));
  const held = async () => (await e.DB.prepare("SELECT spent_micros, reserved_micros FROM budget").bind().first());
  assert.ok((await held()).reserved_micros > 240000);
  const me = (min) => route(new Request(API + "/api/try/me", { headers: { "cf-connecting-ip": IP } }), e, deps(REPLY, "JP", "", new Date(NOW.getTime() + min * 60000)));
  await me(9);
  assert.ok((await held()).reserved_micros > 240000, "not while a call can still be under way");
  await me(11);
  assert.deepEqual(await held(), { spent_micros: 0, reserved_micros: 0 });
  await post(e, deps(), BODY, null, "203.0.113.8");
  end(REPLY);
  await open;
  assert.deepEqual(await held(), { spent_micros: 2 * tryCost(REPLY.usage, OPUS).micros, reserved_micros: 0 });
});

test("a refusal comes back as one, with nothing to run", async () => {
  const r = await post(env(), deps({ stop_reason: "refusal", content: [{ type: "text", text: "no" }], usage: { input_tokens: 10, output_tokens: 1 } }), BODY);
  const got = await r.json();
  assert.equal(got.stop_reason, "refusal");
  assert.deepEqual(got.content, []);
});

test("me says whether the visitor can go on, what is left, and whether their country is served", async () => {
  const e = env();
  const me = await (await route(new Request(API + "/api/try/me", { headers: { origin: ORIGIN, "cf-connecting-ip": IP } }), e, deps())).json();
  assert.deepEqual([me.allowed, me.country, me.budget, me.mine, me.models, me.left], [true, "JP", true, { spent: 0, of: 20 }, { design: OPUS, press: HAIKU }, { usd: 200, of: 200 }]);
  const no = await (await route(new Request(API + "/api/try/me", { headers: { origin: ORIGIN, "cf-connecting-ip": IP } }), e, deps(REPLY, "CN"))).json();
  assert.deepEqual([no.allowed, no.country], [false, "CN"]);
});

test("an IPv6 visitor is one visitor across their /64", async () => {
  const id = (ip) => visitorId(new Request(API, { headers: { "cf-connecting-ip": ip } }), env());
  assert.equal(await id("2001:db8:1:2:aaaa::1"), await id("2001:db8:1:2:bbbb::9"));
  assert.notEqual(await id("2001:db8:1:3::1"), await id("2001:db8:1:2::1"));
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
