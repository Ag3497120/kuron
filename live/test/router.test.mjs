import { test } from "node:test";
import assert from "node:assert/strict";
import { makeD1, SCHEMA } from "./helpers/d1.mjs";
import { route } from "../server/router.js";
import { signSession } from "../server/session.js";

// The page is on GitHub Pages (ORIGIN); this API is a Cloudflare Worker on its own address (API).
const NOW = new Date("2026-12-06T12:00:00Z");
const SECRET = "s".repeat(32);
const ORIGIN = "https://pages.test";
const API = "https://api.test";
const DESIGN = {
  title: "Tip splitter", summary: "Splits a bill.", page: '<!doctype html><html><body><output id="each">0</output></body></html>',
  tickets: [{ name: "splitBill", params: ["bill", "people"], spec: "Returns bill / people.", checks: ["eq(splitBill(10, 4), 2.5)"] }], start: "splitBill",
};
const OK_MESSAGE = { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(DESIGN) }], usage: { input_tokens: 1000, output_tokens: 5000 } };
const baseEnv = () => ({ SESSION_SECRET: SECRET, LIVE_ORIGIN: ORIGIN, LIVE_START: "2026-12-05T00:00:00Z", LIVE_END: "2026-12-19T00:00:00Z", LIVE_DESIGN: "on", DB: makeD1(SCHEMA) });
function setup() {
  const calls = [];
  const pending = [];
  const deps = { now: () => NOW, waitUntil: (p) => pending.push(p), callModel: async (params) => (calls.push(params), OK_MESSAGE) };
  return { calls, pending, deps, settle: () => Promise.all(pending) };
}
const post = async (body) =>
  new Request(API + "/api/live/design", {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, authorization: "Bearer " + (await signSession({ id: 99, login: "octo", exp: NOW.getTime() / 1000 + 3600 }, SECRET)) },
    body: JSON.stringify(body),
  });
function events(text) {
  return text.split("\n\n").filter((b) => b.trim() && !b.startsWith(":")).map((b) => ({ ev: /^event: (.+)$/m.exec(b)[1], data: JSON.parse(/^data: (.+)$/m.exec(b)[1]) }));
}

test("the router sends each path to its handler; logout is gone", async () => {
  const env = { ...baseEnv(), GITHUB_CLIENT_ID: "cid", LIVE_PAGE_URL: ORIGIN + "/kuron/live/" };
  const s = setup();
  const me = await route(new Request(API + "/api/live/me"), env, { ...s.deps, fetch: async () => new Response("{}") });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).signedIn, false);
  const nf = await route(new Request(API + "/api/live/nothing"), env, s.deps);
  assert.equal(nf.status, 404);
  assert.deepEqual(await nf.json(), { error: "not-found" });
  const out = await route(new Request(API + "/api/live/logout"), env, s.deps);
  assert.equal(out.status, 404);
  const wrong = await route(new Request(API + "/api/live/me", { method: "POST", headers: { origin: ORIGIN } }), env, s.deps);
  assert.equal(wrong.status, 405);
  assert.deepEqual(await wrong.json(), { error: "method" });
  const signin = await route(new Request(API + "/api/live/login/"), env, s.deps);
  assert.equal(signin.status, 302);
  assert.equal(signin.headers.get("access-control-allow-origin"), null);
  const d = await route(await post({ idea: "routed" }), env, s.deps);
  assert.equal(d.status, 200);
  await d.text();
  await s.settle();
  assert.equal(s.calls.length, 1);
});

test("the page on its own site may read me and design (CORS), and only that page", async () => {
  const env = baseEnv();
  const s = setup();
  const cors = (r) => [r.headers.get("access-control-allow-origin"), r.headers.get("vary")];
  for (const path of ["/api/live/me", "/api/live/design", "/api/live/design/"]) {
    const pre = await route(new Request(API + path, { method: "OPTIONS", headers: { origin: ORIGIN, "access-control-request-method": "POST" } }), env, s.deps);
    assert.equal(pre.status, 204, path);
    assert.equal(pre.headers.get("access-control-allow-origin"), ORIGIN);
    assert.equal(pre.headers.get("access-control-allow-methods"), "GET, POST");
    assert.equal(pre.headers.get("access-control-allow-headers"), "authorization, content-type");
    assert.equal(pre.headers.get("access-control-max-age"), "600");
    assert.equal(pre.headers.get("vary"), "Origin");
    assert.equal(await pre.text(), "");
  }
  const me = await route(new Request(API + "/api/live/me", { headers: { origin: ORIGIN } }), env, s.deps);
  assert.deepEqual(cors(me), [ORIGIN, "Origin"]);
  assert.equal(me.headers.get("cache-control"), "no-store");
  assert.equal((await me.json()).signedIn, false);
  const wrong = await route(new Request(API + "/api/live/me", { method: "PUT", headers: { origin: ORIGIN } }), env, s.deps);
  assert.equal(wrong.status, 405);
  assert.deepEqual(cors(wrong), [ORIGIN, "Origin"]);
  const d = await route(await post({ idea: "across sites" }), env, s.deps);
  assert.equal(d.status, 200);
  assert.deepEqual(cors(d), [ORIGIN, "Origin"]);
  assert.equal(d.headers.get("content-type"), "text/event-stream; charset=utf-8");
  assert.deepEqual(events(await d.text()).map((e) => e.ev), ["start", "design"]);
  await s.settle();
  const used = await route(await post({ idea: "again" }), env, s.deps);
  assert.equal(used.status, 409);
  assert.deepEqual(cors(used), [ORIGIN, "Origin"]);
  const loginPre = await route(new Request(API + "/api/live/login", { method: "OPTIONS" }), env, s.deps);
  assert.equal(loginPre.status, 405);
  assert.equal(loginPre.headers.get("access-control-allow-origin"), null);
});

test("the retired live trial's design answers closed unless LIVE_DESIGN is on, and calls no model", async () => {
  for (const flag of [undefined, "off", "yes"]) {
    const env = { ...baseEnv(), LIVE_DESIGN: flag };
    const s = setup();
    const r = await route(await post({ idea: "late" }), env, s.deps);
    assert.equal(r.status, 403, String(flag));
    assert.deepEqual(await r.json(), { error: "closed" });
    assert.equal(r.headers.get("access-control-allow-origin"), ORIGIN);
    await s.settle();
    assert.equal(s.calls.length, 0);
    const me = await route(new Request(API + "/api/live/me"), env, s.deps);
    assert.equal(me.status, 200, "sign-in and me stay: the try site signs in here");
  }
});

test("without a page origin configured, nothing is shared with other sites", async () => {
  const env = baseEnv();
  delete env.LIVE_ORIGIN;
  const s = setup();
  const me = await route(new Request(API + "/api/live/me"), env, s.deps);
  assert.equal(me.status, 200);
  assert.equal(me.headers.get("access-control-allow-origin"), null);
  const pre = await route(new Request(API + "/api/live/me", { method: "OPTIONS" }), env, s.deps);
  assert.equal(pre.status, 405);
  assert.equal(pre.headers.get("access-control-allow-origin"), null);
});
