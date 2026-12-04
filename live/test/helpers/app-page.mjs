// Shared by the kuron live page tests: the real page loaded in jsdom (its scripts not run), and stand-ins for the
// API (a Cloudflare Worker on another site), Gemini Nano, the checks and the browser's storage and address.
// Used by live/test/app.test.mjs and live/test/app-run.test.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

// The real page, loaded without running its scripts; the app gets stand-ins for the server, Nano and the checks.
const HTML = readFileSync(new URL("../../page/index.html", import.meta.url), "utf8");
globalThis.DOMParser = new JSDOM("").window.DOMParser;

export const API = "https://api.test";
export const DESIGN = {
  title: "Tip splitter",
  summary: "Splits a bill.",
  page: '<!doctype html><html><body><input id="bill"><output id="each">0</output></body></html>',
  tickets: [
    { name: "split", params: ["bill", "people"], spec: "Returns bill / people.", checks: ["eq(split(10, 4), 2.5)"] },
    { name: "start", params: [], spec: "Wires the page.", checks: ["start()"] },
  ],
  start: "start",
};
export const COST = { inputTokens: 1000, outputTokens: 5000, micros: 52000 };
export const FUNCTIONS = ["function split() { return 1; }", "function start() { return 1; }"];
export const OPEN = { open: true, start: "2026-12-05T00:00:00Z", end: "2026-12-19T00:00:00Z", budget: true, signedIn: true, login: "octo", used: false, status: null };
export const USED = { ...OPEN, used: true, status: "done" };
export const SIGNED_OUT = { open: true, start: OPEN.start, end: OPEN.end, budget: true, signedIn: false };

export const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
export const sse = (events) => new Response(events.map(([e, d]) => "event: " + e + "\ndata: " + JSON.stringify(d) + "\n\n").join(""), { status: 200, headers: { "content-type": "text/event-stream" } });

// me: an object, or a function (call number) => Response. token: the sign-in this browser already keeps (null: none).
export function setup({ nano = "available", me = OPEN, design = null, saved = null, search = "", hash = "", token = "tok-1", api = API, write = null, openError = null } = {}) {
  const dom = new JSDOM(HTML);
  const doc = dom.window.document;
  const calls = { fetch: [], open: [], write: [], check: [], cleanUrl: 0, blobs: [] };
  const store = new Map();
  if (saved) store.set("kuron.live.design", JSON.stringify(saved));
  if (token) store.set("kuron.live.session", token);
  let status = nano;
  let meCalls = 0;
  const deps = {
    doc,
    fetch: async (url, init = {}) => {
      calls.fetch.push({ url, method: init.method || "GET", headers: new Headers(init.headers || {}), body: init.body });
      if (url === API + "/api/live/me") return typeof me === "function" ? me(++meCalls) : json(200, me);
      if (url === API + "/api/live/design") return design();
      throw new Error("unexpected fetch " + url);
    },
    nano: {
      status: async () => status,
      open: async (options) => {
        calls.open.push(options);
        if (openError) throw openError;
        if (options && options.onProgress) options.onProgress(0.5);
        status = "available";
        return { session: 1 };
      },
      write: async (base, prompt) => {
        assert.deepEqual(base, { session: 1 });
        calls.write.push(prompt);
        const name = /Write: function (\w+)\(/.exec(prompt)[1];
        return write ? write(name) : "function " + name + "() { return 1; }";
      },
    },
    check: async (args) => {
      calls.check.push(args);
      return { ok: true };
    },
    storage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    search,
    hash,
    api,
    cleanUrl: () => calls.cleanUrl++,
    makeUrl: (blob) => {
      calls.blobs.push(blob);
      return "blob:kuron/" + calls.blobs.length;
    },
  };
  const $ = (id) => doc.getElementById(id);
  const visible = () => [...doc.querySelectorAll(".panel")].filter((p) => !p.hidden).map((p) => p.id);
  const errors = () => [...doc.querySelectorAll("#p-error [data-error]")].filter((p) => !p.hidden).map((p) => p.getAttribute("data-error"));
  const type = (text) => {
    $("idea").value = text;
    $("idea").dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  };
  const auth = (i) => calls.fetch[i].headers.get("authorization");
  return { dom, doc, deps, calls, store, $, visible, errors, type, auth };
}
export async function until(fn, ms = 3000) {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 5));
  }
}
