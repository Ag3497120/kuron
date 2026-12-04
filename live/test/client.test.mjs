import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { apiBase, takeSession, getSession, dropSession, getMe, requestDesign } from "../page/client.js";

// client.js talks to the kuron live API, a Cloudflare Worker on another site, and keeps the sign-in token.
const API = "https://api.test";
const KEY = "kuron.live.session";
const docWith = (head) => new JSDOM("<!doctype html><html><head>" + head + "</head><body></body></html>").window.document;
function memory() {
  const store = new Map();
  return { store, storage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) } };
}
const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); }, removeItem: () => { throw new Error("denied"); } };
function fakeFetch(reply) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || "GET", headers: new Headers(init.headers || {}), body: init.body });
    return reply();
  };
  return { fetch, calls };
}
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const sse = (text) => new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });
const DATA = { design: { title: "T", page: "<p></p>", tickets: [], start: "s" }, cost: { inputTokens: 1, outputTokens: 2, micros: 22 } };

test("apiBase reads the API address from the page, without trailing slashes", () => {
  assert.equal(apiBase(docWith('<meta name="kuron-live-api" content="https://api.test/">')), "https://api.test");
  assert.equal(apiBase(docWith('<meta name="kuron-live-api" content="  https://api.test//  ">')), "https://api.test");
  assert.equal(apiBase(docWith('<meta name="kuron-live-api" content="https://api.test">')), "https://api.test");
  assert.equal(apiBase(docWith('<meta name="kuron-live-api" content="">')), "");
  assert.equal(apiBase(docWith("")), "");
});

test("the sign-in token comes in the address fragment and is kept in storage", () => {
  const m = memory();
  assert.equal(takeSession("#s=abc.DEF-_9", m.storage), true);
  assert.equal(m.store.get(KEY), "abc.DEF-_9");
  assert.equal(getSession(m.storage), "abc.DEF-_9");
  for (const hash of ["", "#", "#x=1", "#s=", "#s=has space", "#s=a&b=c", "s=abc"]) {
    assert.equal(takeSession(hash, m.storage), false, hash);
  }
  assert.equal(getSession(m.storage), "abc.DEF-_9");
  dropSession(m.storage);
  assert.equal(m.store.has(KEY), false);
  assert.equal(getSession(m.storage), null);
});

test("no storage, or storage that refuses, never throws", () => {
  assert.equal(takeSession("#s=abc", null), true);
  assert.equal(getSession(null), null);
  dropSession(null);
  assert.equal(takeSession("#s=abc", broken), true);
  assert.equal(getSession(broken), null);
  dropSession(broken);
});

test("getMe asks the API with the token, and gives null when anything goes wrong", async () => {
  const me = { open: true, budget: true, signedIn: true, login: "octo" };
  const ok = fakeFetch(() => json(200, me));
  assert.deepEqual(await getMe({ fetch: ok.fetch, api: API, token: "tok" }), me);
  assert.equal(ok.calls.length, 1);
  assert.equal(ok.calls[0].url, API + "/api/live/me");
  assert.equal(ok.calls[0].method, "GET");
  assert.equal(ok.calls[0].headers.get("authorization"), "Bearer tok");

  const anon = fakeFetch(() => json(200, { signedIn: false }));
  assert.deepEqual(await getMe({ fetch: anon.fetch, api: API, token: null }), { signedIn: false });
  assert.equal(anon.calls[0].headers.get("authorization"), null);

  for (const reply of [() => json(500, me), () => json(200, "text"), () => json(200, null), () => new Response("{oops", { status: 200 }), () => { throw new Error("offline"); }]) {
    assert.equal(await getMe({ fetch: fakeFetch(reply).fetch, api: API, token: "tok" }), null);
  }
});

test("requestDesign posts the idea with the token and gives back the design", async () => {
  const f = fakeFetch(() => sse("event: start\ndata: {}\n\n: ping\n\nevent: design\ndata: " + JSON.stringify(DATA) + "\n\n"));
  assert.deepEqual(await requestDesign({ fetch: f.fetch, api: API, token: "tok", idea: "A tip splitter" }), { data: DATA });
  assert.equal(f.calls.length, 1);
  const c = f.calls[0];
  assert.equal(c.url, API + "/api/live/design");
  assert.equal(c.method, "POST");
  assert.equal(c.headers.get("content-type"), "application/json");
  assert.equal(c.headers.get("authorization"), "Bearer tok");
  assert.deepEqual(JSON.parse(c.body), { idea: "A tip splitter" });
});

test("requestDesign turns every way it can fail into an error code", async () => {
  const cases = [
    [() => sse('event: start\ndata: {}\n\nevent: error\ndata: {"error":"upstream","retry":true}\n\n'), { code: "upstream", retry: true }],
    [() => sse('event: error\ndata: {"error":"refused"}\n\n'), { code: "refused", retry: false }],
    [() => sse("event: error\ndata: {}\n\n"), { code: "other", retry: false }],
    [() => sse("event: start\ndata: {}\n\n"), { code: "connection", retry: false }],
    [() => sse("event: design\ndata: {not json\n\n"), { code: "connection", retry: false }],
    [() => json(409, { error: "used" }), { code: "used", retry: false }],
    [() => json(401, { error: "signin" }), { code: "signin", retry: false }],
    [() => json(502, "not an object"), { code: "server", retry: false }],
    [() => json(500, { error: 5 }), { code: "server", retry: false }],
    [() => new Response("<html>bad gateway</html>", { status: 502 }), { code: "server", retry: false }],
    [() => { throw new Error("offline"); }, { code: "connection", retry: false }],
  ];
  for (const [reply, error] of cases) {
    assert.deepEqual(await requestDesign({ fetch: fakeFetch(reply).fetch, api: API, token: "tok", idea: "x" }), { error }, JSON.stringify(error));
  }
});
