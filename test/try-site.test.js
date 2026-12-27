import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { route } from "../live/server/router.js";
import { makeD1, SCHEMA } from "../live/test/helpers/d1.mjs";

// The try site as it is built, in one page, with the real Worker's routes behind it (a stand-in for D1 and for the
// models; nothing goes out). It starts closed: the finished stages work without a model. Then the trial opens: the
// designer's turn is Opus's, a press that no rule plays is Haiku's, a crowded moment is waited out. Then the credits end.
const API = "https://model.test", OPUS = "claude-opus-5-6", HAIKU = "claude-haiku-5-5";
const PAGE = `<div><p>{count}</p><button data-intent="数える">数える</button></div>`;

test("the try site: finished stages without a model, then first come first served, then finished stages again", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kuron-try-site-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const site = join(dir, "site");
  execFileSync(process.execPath, ["pages/build.mjs", site], { env: { ...process.env, KURON_TRY_API: API } });
  writeFileSync(join(dir, "package.json"), '{"type":"module"}');
  const files = readdirSync(join(site, "try/samples")).filter((f) => f.endsWith(".kuron.json"));
  const index = JSON.parse(readFileSync(join(site, "try/samples/index.json"), "utf8"));
  assert.deepEqual(index.samples.map((x) => x.file), files.sort(), "every press of every finished stage has a rule");
  assert.deepEqual(index.notWhole, []);

  // the Worker
  const DB = makeD1(SCHEMA), calls = [];
  const env = { SESSION_SECRET: "s".repeat(32), LIVE_ORIGIN: "https://kuron.test", DB, LIVE_DAILY_USD: "all", LIVE_BUDGET_USD: "195", TRY_USER_USD: "20", TRY_DESIGN_MODEL: OPUS, TRY_MODEL: HAIKU, LIVE_START: "2000-01-01T00:00:00Z", LIVE_END: "2000-01-06T00:00:00Z" };
  let trouble = null;
  const use = (name, input, id) => ({ type: "tool_use", id, name, input }), usage = { input_tokens: 300, cache_read_input_tokens: 12000, output_tokens: 400 };
  const callModel = async (req) => {
    calls.push(req);
    if (trouble) { const e = trouble; if (e.once) trouble = null; throw e; }
    if (!req.tools) return { stop_reason: "end_turn", content: [{ type: "text", text: "no layout" }], usage };
    const after = Array.isArray(req.messages.at(-1).content);
    if (req.model === HAIKU) return after ? { stop_reason: "end_turn", content: [{ type: "text", text: "1 になりました" }], usage } : { stop_reason: "tool_use", content: [use("apply", { values: { count: 1 } }, "e1")], usage };
    if (after) return { stop_reason: "end_turn", content: [{ type: "text", text: "数える板を置きました。" }], usage };
    return { stop_reason: "tool_use", content: [{ type: "thinking", thinking: "", signature: "sig" }, use("write_page", { value: "board", html: PAGE }, "t1"), use("apply", { values: { count: 0 } }, "t2"), use("define_screen", { name: "板", device: "スマホ", frame: "phone", parts: [{ kind: "page", value: "board" }] }, "t3")], usage };
  };
  const deps = { now: () => new Date(), where: () => ({ country: "JP" }), waitUntil: () => {}, callModel };

  // the page
  const { window } = new JSDOM(readFileSync(join(site, "try/index.html"), "utf8"), { url: "https://kuron.test/kuron/try/", runScripts: "outside-only", pretendToBeVisual: true });
  t.after(() => window.close());
  const { document, location, localStorage } = window;
  window.CSS = { escape: (s) => s };
  localStorage.setItem("kuron.site.lang", "ja");
  const waits = [];
  const network = async (input, init = {}) => {
    const url = new URL(String(input), location.href);
    if (url.origin === API) return route(new Request(url, { ...init, signal: undefined, headers: { ...init.headers, origin: "https://kuron.test", "cf-connecting-ip": "203.0.113.5" } }), env, deps);
    return new Response(readFileSync(join(site, "try", url.pathname.replace("/kuron/try/", "")), "utf8"));
  };
  window.fetch = network;
  Object.assign(globalThis, { window, document, location, localStorage });
  t.after(() => { for (const name of ["window", "document", "location", "localStorage"]) delete globalThis[name]; });
  t.mock.method(globalThis, "setInterval", () => 0);
  const realTimeout = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (f, ms, ...a) => { if (ms >= 4000) waits.push(ms); return realTimeout(f, ms >= 4000 ? 0 : ms, ...a); });
  window.eval(readFileSync(join(site, "kit/lang.js"), "utf8"));
  const until = async (f, what) => { for (let i = 0; i < 400; i++) { const v = await f(); if (v) return v; await new Promise((ok) => realTimeout(ok, 5)); } throw Error("timed out: " + what); };
  const gate = () => document.getElementById("try-gate");
  const load = (n) => import(pathToFileURL(join(site, "try/host.js")).href + "?" + n);
  const raw = async (path, body) => { const r = await window.fetch("/api/app/" + path, body ? { method: "POST", body: JSON.stringify(body) } : {}); return { ok: r.status === 200, ...(await r.json()) }; };
  const api = async (path, body) => { const r = await raw(path, body); assert.ok(r.ok, r.error); return r; };

  // 1. closed: the reason, and the finished stages in the page's language; they play without a call and without agreeing
  await load(1);
  await until(() => gate()?.textContent.includes("期間の外"), "the reason");
  const names = () => [...gate().querySelectorAll(".try-samples button")].map((b) => b.textContent);
  assert.deepEqual(names(), index.samples.filter((x) => x.lang === "ja").map((x) => x.name));
  assert.equal(gate().querySelector("input[type=checkbox]"), null, "nothing to start while it is closed");
  window.kuronSetLang("en");
  assert.deepEqual(names(), index.samples.filter((x) => x.lang === "en").map((x) => x.name));
  [...gate().querySelectorAll(".try-samples button")].find((b) => b.textContent === "Warehouse stock").click();
  await until(async () => !gate() && (await api("state")).world.data.name === "Warehouse stock", "the finished stage");
  const s1 = (await api("state")).world.data.collections.shipments[0];
  assert.match((await api("event", { intent: "Pick", item: s1 })).text, /D-400 shipped\. 7 left\./);
  assert.equal((await api("event", { intent: "Audit" })).text, "All parts match (8 log rows)");
  assert.equal(calls.length, 0);
  // asking the AI needs the notes first, and then says that it is closed
  await api("send", { text: "変えて" });
  await until(() => gate(), "the notes");
  assert.equal(calls.length, 0);

  // 2. the trial opens (the page is opened again)
  env.LIVE_END = "2999-01-01T00:00:00Z";
  localStorage.clear();
  localStorage.setItem("kuron.site.lang", "ja");
  window.kuronSetLang("ja");
  gate().remove();
  window.fetch = network;
  await load(2);
  await until(() => gate()?.querySelector(".try-left"), "what is left");
  assert.match(gate().textContent, /残り \$195（\$195 のうち）/);
  assert.match(gate().textContent, /設計役は Claude Opus 5\.6、演じる役は Claude Haiku 5\.5/);
  const [agree] = gate().querySelectorAll("input[type=checkbox]"), start = [...gate().querySelectorAll("button")].find((b) => b.textContent === "始める");
  assert.equal(start.disabled, true);
  agree.checked = true;
  agree.onchange();
  start.click();
  assert.equal(gate(), null);
  trouble = Object.assign(new Error("overloaded"), { status: 529, once: true });
  await api("send", { text: "押すと数が増える板" });
  const done = async () => { const c = (await api("state")).conversation; return !c.busy && c.messages.filter((m) => m.role === "assistant").at(-1); };
  const reply = await until(done, "the designer's turn");
  assert.deepEqual([reply.text, reply.error, reply.models], ["数える板を置きました。", undefined, [OPUS]]);
  assert.ok(waits.includes(4000), "a crowded moment is waited out, not shown");
  const design = calls.filter((c) => c.model === OPUS);
  assert.ok(design.length >= 2);
  assert.equal(design.at(-1).messages[1].content[0].type, "thinking", "the model's reply goes back as it came");
  assert.ok(calls.some((c) => c.model === HAIKU && !c.tools), "the first rough shape is the small model's");
  const before = calls.length;
  assert.equal((await api("event", { intent: "数える" })).text, "1 になりました");
  assert.deepEqual(calls.slice(before).map((c) => c.model), [HAIKU, HAIKU]);
  assert.equal((await api("state")).world.data.values.count, 1);
  const spent = await DB.prepare("SELECT spent_micros, reserved_micros FROM budget").bind().first();
  assert.ok(spent.spent_micros > 0 && spent.reserved_micros === 0, JSON.stringify(spent));

  // 3. the credits end: the way in comes back with the reason and the finished stages
  trouble = Object.assign(new Error("Your credit balance is too low to access the Anthropic API."), { status: 400 });
  const last = await raw("event", { intent: "数える" });
  assert.deepEqual([last.ok, last.error], [false, "今回の分のクレジットを使い切りました。見本の舞台は、このあとも触れます"]);
  assert.match(gate().textContent, /クレジットを使い切りました/);
  const n = calls.length;
  gate().querySelector(".try-samples button").click();
  await until(() => !gate(), "a finished stage again");
  assert.equal((await api("state")).world.data.name, index.samples.find((x) => x.lang === "ja").name);
  assert.equal(calls.length, n);
});
