import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { makeD1, SCHEMA } from "./helpers/d1.mjs";
import { signSession } from "../server/session.js";
import { buildDesignRequest, readDesign } from "../server/design.js";

// The Anthropic SDK is replaced by a stand-in, so this test needs neither the network nor the installed SDK.
const STUB = `export default class Anthropic {
  constructor(options) {
    globalThis.__anthropic.made.push(options);
    this.beta = { messages: { create: async (params) => { globalThis.__anthropic.calls.push(params); return globalThis.__anthropic.reply; } } };
  }
}`;
const STUB_URL = "data:text/javascript," + encodeURIComponent(STUB);
register("data:text/javascript," + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (specifier === "@anthropic-ai/sdk") return { url: ${JSON.stringify(STUB_URL)}, shortCircuit: true };
  return next(specifier, context);
}`));

const DESIGN = {
  title: "Tip splitter", summary: "Splits a bill.", page: '<!doctype html><html><body><output id="each">0</output></body></html>',
  tickets: [{ name: "splitBill", params: ["bill", "people"], spec: "Returns bill / people.", checks: ["eq(splitBill(10, 4), 2.5)"] }], start: "splitBill",
};
const OK_MESSAGE = { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(DESIGN) }], usage: { input_tokens: 1000, output_tokens: 5000 } };
globalThis.__anthropic = { made: [], calls: [], reply: OK_MESSAGE };
const { default: worker } = await import("../worker.js");

const SECRET = "s".repeat(32);
const ORIGIN = "https://pages.test";
const API = "https://api.test";
const env = () => ({
  SESSION_SECRET: SECRET, LIVE_ORIGIN: ORIGIN, LIVE_PAGE_URL: ORIGIN + "/kuron/live/", ANTHROPIC_API_KEY: "sk-test-key",
  LIVE_START: "2000-01-01T00:00:00Z", LIVE_END: "2999-01-01T00:00:00Z", LIVE_DESIGN: "on", DB: makeD1(SCHEMA),
});
const ctx = () => {
  const waited = [];
  return { waited, waitUntil: (p) => waited.push(p) };
};

test("the worker module has a default export with a fetch handler", () => {
  assert.equal(typeof worker, "object");
  assert.equal(typeof worker.fetch, "function");
});

test("the worker answers me through the router, with the page's CORS header", async () => {
  const r = await worker.fetch(new Request(API + "/api/live/me", { headers: { origin: ORIGIN } }), env(), ctx());
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("access-control-allow-origin"), ORIGIN);
  const body = await r.json();
  assert.equal(body.signedIn, false);
  assert.equal(body.open, true);
  const nf = await worker.fetch(new Request(API + "/nothing"), env(), ctx());
  assert.equal(nf.status, 404);
});

test("a design goes through the Anthropic SDK with the key from the environment, and the work is kept alive with waitUntil", async () => {
  const e = env();
  const c = ctx();
  const token = await signSession({ id: 41, login: "octo", exp: Math.floor(Date.now() / 1000) + 3600 }, SECRET);
  const r = await worker.fetch(new Request(API + "/api/live/design", {
    method: "POST",
    headers: { origin: ORIGIN, authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ idea: "A tip splitter" }),
  }), e, c);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("access-control-allow-origin"), ORIGIN);
  const text = await r.text();
  await Promise.all(c.waited);
  assert.equal(c.waited.length, 1);
  assert.match(text, /^event: start$/m);
  const design = /^event: design\ndata: (.+)$/m.exec(text);
  assert.ok(design, text);
  assert.deepEqual(JSON.parse(design[1]).design, readDesign(OK_MESSAGE).design);
  assert.equal(globalThis.__anthropic.calls.length, 1);
  assert.deepEqual(globalThis.__anthropic.calls[0], buildDesignRequest("A tip splitter", e));
  const made = globalThis.__anthropic.made.at(-1);
  assert.equal(made.apiKey, "sk-test-key");
  assert.equal(made.maxRetries, 1);
  assert.equal(made.timeout, 300000);
  assert.equal(made.baseURL, undefined);
});
