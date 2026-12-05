// The fast mode of kuron for Mac — off unless the person turns it on in Settings.
// Once per brief, the event model reads the brief and the intents the stage can send and writes a playbook: for each
// intent, either the ways a press can go when the brief fully decides a plain change of the stage (each way with its
// exact changes, in the apply hand's own shape), or that it needs exactness (something to compute, check or write
// anew). On each press the local decision model (Liquid AI d1-3B, tools/d1/server.py) judges which way this press goes,
// or that none fits; the chosen way goes through the same generic hand (apply). Anything else — no playbook yet, an
// intent that needs exactness, a low confidence, "other", a way the hand refuses, the decision model not running — is
// played by the event model as before. So every press is still judged by an AI, the playbook is the AI's own data kept
// beside the conversation, and nothing here knows any idea.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chat } from "../llm.js";
import { HANDS, shapeProblems } from "../hands.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const D1 = join(homedir(), ".kuron", "d1");
export const FAST_DEFAULTS = { fastMode: false, fastThreshold: 0.7, fastPort: 4891, fastPython: join(D1, "venv", "bin", "python"), fastModel: join(D1, "models", "d1-3B") };
const APPLY = HANDS.find((h) => h.name === "apply").input;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const decode = (s) => String(s).replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const cut = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + "…" : String(s));

// Every intent the stage can send as written: pages' data-intent and data-drop-intent, parts' intents, timers.
// An intent made of a value in braces is known only when pressed, so it is left to the event model.
export function intentsOf(data) {
  const out = new Set();
  for (const v of Object.values(data.values || {})) if (typeof v === "string" && v.includes("data-")) for (const m of v.matchAll(/data-(?:drop-)?intent\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out.add(decode(m[1] ?? m[2]).trim());
  const walk = (parts) => { for (const p of parts || []) { if (typeof p.intent === "string") out.add(p.intent.trim()); if (p.row) walk(p.row) } };
  for (const s of data.screens || []) walk(s.parts);
  for (const t of data.timers || []) if (typeof t.intent === "string") out.add(t.intent.trim());
  return [...out].filter((x) => x && !/[{}]/.test(x)).sort();
}

const SYSTEM = `You prepare the fast mode of a system that an AI plays. Below are the system's brief, the intents its screens and timers can send, and its data. For every intent, decide from the brief what the system does when it arrives:
- kind "ui": a plain change of the stage that the brief fully decides: show or hide, fold or unfold, focus, mark, move an item between lists, set a value from the pressed item or the typed inputs. Give every way the press can go (one way when there is only one). Each way: name (a short English word), when (in plain words, when the press goes this way), changes (a JSON array in the apply hand's shape: {"op":"update","collection":…,"id":…,"set":{…}}, {"op":"add","collection":…,"item":{…}}, {"op":"remove","collection":…,"id":…}, {"op":"order","collection":…,"ids":[…]}), values (a JSON object of named values to set, or {}), reply (the one short sentence the system says, or ""). In any string you may write {item.<property>} (the pressed item), {inputs.<name>} (what was typed or chosen) or {values.<name>} (a value now); a string that is only one of these keeps its type.
- kind "exact": anything else: something to compute (dates, times, sums, counts that are not plain values), to check or match exactly, to write anew (a text, a summary, a judgement), anything random, or a change to a page's HTML or a drawing.
rule: the brief's lines about this intent, short, in the system's language. Never invent behaviour the brief does not say: when unsure, use "exact".`;
const SCHEMA = {
  type: "object",
  properties: {
    entries: {
      type: "array",
      items: {
        type: "object",
        properties: {
          intent: { type: "string" },
          kind: { type: "string", enum: ["ui", "exact"] },
          rule: { type: "string" },
          ways: { type: "array", items: { type: "object", properties: { name: { type: "string" }, when: { type: "string" }, changes: { type: "string", description: "JSON array of changes" }, values: { type: "string", description: "JSON object of values" }, reply: { type: "string" } }, required: ["name", "when", "changes", "values", "reply"] } },
        },
        required: ["intent", "kind", "rule", "ways"],
      },
    },
  },
  required: ["entries"],
};

// what the event model reads to write the playbook: the brief, the intents, the data in brief
function dataText(data) {
  const values = Object.fromEntries(Object.entries(data.values || {}).map(([k, v]) => [k, typeof v === "string" && /^\s*</.test(v) ? "(a page or drawing)" : typeof v === "string" ? cut(v, 160) : v && typeof v === "object" ? "(an object)" : v]));
  const collections = Object.fromEntries(Object.entries(data.collections || {}).map(([k, list]) => [k, { count: list.length, properties: [...new Set(list.flatMap((x) => (x && typeof x === "object" ? Object.keys(x) : [])))].slice(0, 30), sample: cut(JSON.stringify(list[0] ?? null), 400) }]));
  return JSON.stringify({ values, collections });
}
// the playbook as the hands will take it: unknown intents dropped, ways that are not in the apply hand's shape dropped
export function checkPlaybook(entries, intents) {
  const out = {};
  for (const e of Array.isArray(entries) ? entries : []) {
    if (!e || typeof e.intent !== "string" || !intents.includes(e.intent.trim()) || out[e.intent.trim()]) continue;
    const intent = e.intent.trim(), rule = cut(e.rule || "", 600), ways = [];
    if (e.kind === "ui")
      for (const w of Array.isArray(e.ways) ? e.ways : []) {
        let changes, values;
        try {
          changes = typeof w.changes === "string" && w.changes.trim() ? JSON.parse(w.changes) : Array.isArray(w.changes) ? w.changes : [];
          values = typeof w.values === "string" && w.values.trim() ? JSON.parse(w.values) : w.values && typeof w.values === "object" ? w.values : {};
        } catch {
          continue;
        }
        if (!Array.isArray(changes) || !values || typeof values !== "object" || Array.isArray(values)) continue;
        if (!changes.length && !Object.keys(values).length) continue;
        if (shapeProblems(APPLY, { changes, values }).length) continue;
        let name = String(w.name || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24) || "way";
        if (name === "other" || ways.some((x) => x.name === name)) name += ways.length + 1;
        ways.push({ name, when: cut(w.when || "", 240), changes, values, reply: cut(w.reply || "", 240) });
      }
    out[intent] = ways.length ? { kind: "ui", rule, ways } : { kind: "exact", rule };
  }
  return out;
}

// {item.x}, {inputs.x}, {values.x} filled from the press; a string that is only one of them keeps the value's type
const pick = (ctx, a, b) => b.split(".").reduce((o, k) => (o == null ? undefined : o[k]), ctx[a]);
function fill(v, ctx) {
  if (typeof v === "string") {
    const one = /^\{(item|inputs|values)\.([^{}]+)\}$/.exec(v);
    if (one) { const x = pick(ctx, one[1], one[2]); if (x === undefined) throw Error("no " + v); return x }
    return v.replace(/\{(item|inputs|values)\.([^{}]+)\}/g, (m, a, b) => { const x = pick(ctx, a, b); if (x === undefined) throw Error("no " + m); return x && typeof x === "object" ? JSON.stringify(x) : String(x) });
  }
  if (Array.isArray(v)) return v.map((x) => fill(x, ctx));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x, ctx)]));
  return v;
}

// settings: the host's settings (live) · dir(): where the playbooks are kept · emit(event): to the app
export function createFast({ settings, dir, emit = () => {}, log = () => {} }) {
  const opt = (k) => settings[k] ?? FAST_DEFAULTS[k];
  let child = null, starting = null, writing = null, tried = null, ready = false; // tried: how the last press went, for its record
  const books = new Map();

  /* ---------- the decision model's server: started on first use, stopped with the host ---------- */
  async function healthy(port) {
    try { return (await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) })).ok } catch { return false }
  }
  function start() {
    if (starting) return starting;
    starting = (async () => {
      const port = opt("fastPort"), py = opt("fastPython"), model = opt("fastModel");
      if (!existsSync(py) || !existsSync(model)) throw Error("d1-3B が見つかりません（" + model + "）");
      child = spawn(py, ["-I", join(ROOT, "tools", "d1", "server.py"), "--port", String(port), "--model", model], { stdio: ["ignore", "ignore", "pipe"] });
      let err = "";
      child.stderr.on("data", (d) => (err = (err + d).slice(-3000)));
      child.on("exit", () => (child = null));
      const t0 = Date.now();
      while (Date.now() - t0 < 120000) {
        if (await healthy(port)) { emit({ type: "fast", phase: "ready", seconds: Math.round((Date.now() - t0) / 1000) }); return port }
        if (!child) throw Error("d1-3B のサーバーが止まりました: " + err.trim().split("\n").slice(-2).join(" ").slice(0, 300));
        await sleep(500);
      }
      throw Error("d1-3B のサーバーが 2 分で起きませんでした");
    })().catch((e) => { emit({ type: "fast", phase: "error", error: e.message }); throw e }).finally(() => (starting = null));
    return starting;
  }
  async function ask(state, questions) {
    const r = await fetch(`http://127.0.0.1:${opt("fastPort")}/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state, questions }), signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw Error("d1-3B: " + r.status);
    return r.json();
  }

  /* ---------- the playbook: written by the event model when the brief or the intents change ---------- */
  function current(world, conv) {
    const intents = intentsOf(world.data), key = createHash("sha256").update([world.data.brief || "", ...intents, opt("eventModel") || ""].join("\n")).digest("hex").slice(0, 16);
    const file = join(dir(), conv.id + ".json");
    let book = books.get(file);
    if (!book && existsSync(file)) try { book = JSON.parse(readFileSync(file, "utf8")); books.set(file, book) } catch {}
    if (book && book.key === key) return book;
    if (!writing && intents.length) writing = write(world.data, intents, key, file).catch((e) => { log("playbook: " + e.message); emit({ type: "fast", phase: "error", error: "演じ方の候補を書けませんでした: " + e.message }) }).finally(() => (writing = null));
    return null;
  }
  async function write(data, intents, key, file) {
    const t0 = Date.now(), model = opt("eventModel");
    emit({ type: "fast", phase: "writing", intents: intents.length });
    const r = await chat({ model, system: SYSTEM, user: `BRIEF:\n${data.brief || "(none)"}\n\nINTENTS:\n${intents.map((i) => "- " + i).join("\n")}\n\nDATA:\n${dataText(data)}`, schema: SCHEMA, effort: "low", timeoutMs: 300000 });
    const entries = checkPlaybook(r.value?.entries, intents);
    const book = { key, at: new Date().toISOString(), model, ms: Date.now() - t0, cost: r.cost ?? null, intents, entries };
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(book, null, 1));
    books.set(file, book);
    const ui = Object.values(entries).filter((e) => e.kind === "ui").length;
    emit({ type: "fast", phase: "playbook", ui, exact: Object.keys(entries).length - ui, intents: intents.length, seconds: Math.round(book.ms / 1000) });
    return book;
  }

  /* ---------- a press: the decision model chooses a way, or the event model plays it ---------- */
  async function play(ev, world, conv) {
    tried = null;
    if (!settings.fastMode || !world || !conv || ev.images?.length) return null;
    // the decision model wakes with the first press of the fast mode, whatever that press is
    if (!ready && !(ready = await healthy(opt("fastPort")))) start().catch(() => {});
    const book = current(world, conv), entry = book && book.entries[String(ev.intent || "").trim()];
    if (!entry || entry.kind !== "ui") { tried = { reason: !book ? "no playbook yet" : !entry ? "not in the playbook" : "needs exactness" }; return null }
    if (!ready && !(ready = await healthy(opt("fastPort")))) { tried = { reason: "d1-3B not running yet" }; return null }
    const criteria = Object.fromEntries(entry.ways.map((w) => [w.name, w.when || "as the rule says"]));
    criteria.other = "none of these ways fits this press, or it needs checking, computing or new words";
    const item = ev.item && typeof ev.item === "object" ? Object.fromEntries(Object.entries(ev.item).slice(0, 30).map(([k, v]) => [k, typeof v === "string" ? cut(v, 200) : v && typeof v === "object" ? cut(JSON.stringify(v), 200) : v])) : null;
    let a;
    try {
      const r = await ask({ rule: entry.rule, press: { intent: ev.intent, screen: ev.screen || "", item, inputs: ev.inputs || {} } }, { way: { type: "choice", instructions: "Read the rule and the press. Which way does the system play this press?", criteria } });
      a = r.answers?.way;
    } catch (e) {
      log("d1: " + e.message);
      ready = false;
      tried = { reason: "d1-3B: " + e.message.slice(0, 120) };
      return null;
    }
    const way = a && entry.ways.find((w) => w.name === a.choice);
    tried = { way: a?.choice ?? null, confidence: Math.round(+(a?.confidence ?? 0) * 1000) / 1000 };
    if (!way) { tried.reason = "none of the ways"; return null }
    if (!(+a.confidence >= opt("fastThreshold"))) { tried.reason = "not sure enough"; return null }
    const ctx = { item: ev.item || {}, inputs: ev.inputs || {}, values: world.data.values || {} };
    let changes, values, reply;
    try {
      changes = fill(way.changes, ctx);
      values = fill(way.values, ctx);
      reply = fill(way.reply || "", ctx);
    } catch (e) {
      tried.reason = "the press lacks " + e.message.slice(3);
      return null;
    }
    const before = JSON.stringify(world.data);
    const r = world.apply({ changes, values: Object.keys(values).length ? values : null });
    if (r.problems.length) {
      // a way the hand refuses leaves nothing behind; the event model plays the press
      world.data = JSON.parse(before);
      world.changed("state");
      tried.reason = "the hand refused: " + r.problems[0].slice(0, 120);
      return null;
    }
    tried.reason = "played";
    return { text: String(reply || ""), way: way.name, confidence: Math.round(+a.confidence * 1000) / 1000, model: "d1-3B" };
  }

  return { play, start, close: () => child?.kill(), playbook: (world, conv) => current(world, conv), get tried() { return tried } };
}
