import { test } from "node:test";
import assert from "node:assert/strict";
import { makeD1, SCHEMA } from "./helpers/d1.mjs";
import { design } from "../server/run.js";
import { signSession } from "../server/session.js";
import { getRun, budgetStatus, reserveBudget } from "../server/store.js";
import { buildDesignRequest, readDesign } from "../server/design.js";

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
const baseEnv = () => ({ SESSION_SECRET: SECRET, LIVE_ORIGIN: ORIGIN, LIVE_START: "2026-12-05T00:00:00Z", LIVE_END: "2026-12-19T00:00:00Z", DB: makeD1(SCHEMA) });
function setup({ reply = OK_MESSAGE, throws = null } = {}) {
  const calls = [];
  const pending = [];
  const deps = {
    now: () => NOW,
    waitUntil: (p) => pending.push(p),
    callModel: async (params) => {
      calls.push(params);
      if (throws) throw throws;
      return reply;
    },
  };
  return { calls, pending, deps, settle: () => Promise.all(pending) };
}
const tokenFor = (id = 99) => signSession({ id, login: "octo", exp: NOW.getTime() / 1000 + 3600 }, SECRET);
const post = async (body, { origin = ORIGIN, authorization, cookie } = {}) =>
  new Request(API + "/api/live/design", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(origin ? { origin } : {}),
      ...(authorization === null ? {} : { authorization: authorization ?? "Bearer " + (await tokenFor()) }),
      ...(cookie ? { cookie } : {}),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
function events(text) {
  return text.split("\n\n").filter((b) => b.trim() && !b.startsWith(":")).map((b) => {
    const ev = /^event: (.+)$/m.exec(b)[1];
    const data = JSON.parse(/^data: (.+)$/m.exec(b)[1]);
    return { ev, data };
  });
}

test("a design run: one call, streamed back, settled at what it really cost", async () => {
  const env = baseEnv();
  const s = setup();
  const r = await design(await post({ idea: "  A tip splitter  " }), env, s.deps);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "text/event-stream; charset=utf-8");
  assert.equal(r.headers.get("cache-control"), "no-store");
  const evs = events(await r.text());
  await s.settle();
  assert.deepEqual(evs.map((e) => e.ev), ["start", "design"]);
  assert.deepEqual(evs[1].data, { design: readDesign(OK_MESSAGE).design, cost: { inputTokens: 1000, outputTokens: 5000, micros: 52000 } });
  assert.equal(s.calls.length, 1);
  assert.deepEqual(s.calls[0], buildDesignRequest("A tip splitter", env));
  const run = await getRun(env.DB, 99);
  assert.equal(run.status, "done");
  assert.equal(run.cost_micros, 52000);
  assert.equal(run.input_tokens, 1000);
  assert.equal(run.output_tokens, 5000);
  assert.equal(run.finished_at, NOW.toISOString());
  assert.deepEqual(await budgetStatus(env.DB, "2026-12-06"), { daySpent: 52000, dayReserved: 0, totalSpent: 52000, totalReserved: 0 });
});

test("the same account cannot run twice", async () => {
  const env = baseEnv();
  const s = setup();
  await (await design(await post({ idea: "first" }), env, s.deps)).text();
  await s.settle();
  const r = await design(await post({ idea: "second" }), env, s.deps);
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { error: "used" });
  assert.equal(s.calls.length, 1);
});

test("requests that must not reach the model", async () => {
  const env = baseEnv();
  const s = setup();
  const cases = [
    [await post({ idea: "x" }, { origin: "https://evil.test" }), 403, "origin"],
    [await post({ idea: "x" }, { origin: API }), 403, "origin"],
    [await post({ idea: "x" }, { origin: null }), 403, "origin"],
    [await post({ idea: "x" }, { authorization: null }), 401, "signin"],
    [await post({ idea: "x" }, { authorization: "Bearer forged.token" }), 401, "signin"],
    [await post({ idea: "x" }, { authorization: null, cookie: "kl_session=" + (await tokenFor()) }), 401, "signin"],
    [await post({ idea: "" }), 400, "idea"],
    [await post({ idea: "   " }), 400, "idea"],
    [await post({ idea: "x".repeat(401) }), 400, "idea"],
    [await post({ idea: 42 }), 400, "idea"],
    [await post({ idea: "bell\u0007" }), 400, "idea"],
    [await post("{not json"), 400, "idea"],
  ];
  for (const [request, status, error] of cases) {
    const r = await design(request, env, s.deps);
    assert.equal(r.status, status, error);
    assert.deepEqual(await r.json(), { error });
  }
  assert.equal(s.calls.length, 0);
  assert.equal(await getRun(env.DB, 99), null);
  const get = await design(new Request(API + "/api/live/design"), env, s.deps);
  assert.equal(get.status, 405);
});

test("a line break and 400 characters are fine", async () => {
  const s = setup();
  const r = await design(await post({ idea: "line one\nline two " + "y".repeat(382) }), baseEnv(), s.deps);
  assert.equal(r.status, 200);
  await r.text();
  await s.settle();
  assert.equal(s.calls.length, 1);
});

test("outside the window nothing runs", async () => {
  const env = { ...baseEnv(), LIVE_END: "2026-12-06T00:00:00Z" };
  const s = setup();
  const r = await design(await post({ idea: "x" }), env, s.deps);
  assert.equal(r.status, 403);
  assert.deepEqual(await r.json(), { error: "closed" });
  assert.equal(s.calls.length, 0);
});

test("when the budget is used up, the claim is given back", async () => {
  const env = baseEnv();
  await reserveBudget(env.DB, { day: "2026-12-06", micros: 4950000, dayCapMicros: 5000000, totalCapMicros: 20000000 });
  const s = setup();
  const r = await design(await post({ idea: "x" }), env, s.deps);
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { error: "budget" });
  assert.equal(await getRun(env.DB, 99), null);
  assert.equal(s.calls.length, 0);
});

test("when the model cannot be reached, the visitor keeps the run and nothing is spent", async () => {
  const env = baseEnv();
  const s = setup({ throws: new Error("overloaded") });
  const r = await design(await post({ idea: "x" }), env, s.deps);
  const evs = events(await r.text());
  await s.settle();
  assert.deepEqual(evs.map((e) => e.ev), ["start", "error"]);
  assert.deepEqual(evs[1].data, { error: "upstream", retry: true });
  assert.equal(await getRun(env.DB, 99), null);
  assert.deepEqual(await budgetStatus(env.DB, "2026-12-06"), { daySpent: 0, dayReserved: 0, totalSpent: 0, totalReserved: 0 });
});

test("a refusal or a cut-off answer uses the run and pays what it cost", async () => {
  for (const [reply, error] of [
    [{ stop_reason: "refusal", content: [], usage: { input_tokens: 900, output_tokens: 0 } }, "refused"],
    [{ stop_reason: "max_tokens", content: [{ type: "text", text: "{" }], usage: { input_tokens: 900, output_tokens: 12000 } }, "too-long"],
  ]) {
    const env = baseEnv();
    const s = setup({ reply });
    const evs = events(await (await design(await post({ idea: "x" }), env, s.deps)).text());
    await s.settle();
    assert.deepEqual(evs.map((e) => e.ev), ["start", "error"]);
    assert.equal(evs[1].data.error, error);
    const run = await getRun(env.DB, 99);
    assert.equal(run.status, error);
    const micros = 900 * 2 + reply.usage.output_tokens * 10;
    assert.equal(run.cost_micros, micros);
    assert.deepEqual(await budgetStatus(env.DB, "2026-12-06"), { daySpent: micros, dayReserved: 0, totalSpent: micros, totalReserved: 0 });
  }
});
