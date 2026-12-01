// Extend a verified family by one option. The design model names the family, the axis, the new option, what it
// means and a few worked examples. The local model writes only that option: its JS fragment, or, when the body
// chooses between plain values, the branch that handles the new value. Kuron runs every concrete part, checks that
// no existing option changed its answers, and registers the result as the next version; older versions stay usable.
// The design model reads a short result, never the code.
//
// Measured on 2026-11-29 (~/.kuron/experiments/2026-11-29-edit-vs-scratch): with the same meaning and three examples,
// two 30B-class local models got 18/20 and 19/20 such additions right, against 6/20 and 4/20 when writing the same
// concrete part from scratch, and almost nothing wrong slipped through the family's checks.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { catalog, sharedAspects, fields } from "./catalog.js";
import { libraryDir } from "./library.js";
import { resolveFamily, resolveAspect, choiceAt, choiceFor, near } from "./families.js";
import { prove, answers } from "./proof.js";
import { neighbours } from "./bench.js";
import { HOST, NUM_CTX } from "../llm.js";

const OPTION = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const STRING = /^\s*(["'])(?:(?!\1)[^\\]|\\.)*\1\s*$/;
const isPlain = (f) => typeof f === "string" && (STRING.test(f) || /^\s*-?\d+(\.\d+)?(e-?\d+)?\s*$/i.test(f) || /^\s*(true|false|null)\s*$/.test(f));
const fragOf = (v) => (v && typeof v === "object" && !Array.isArray(v) && Object.hasOwn(v, "js") ? v.js : v);
const bodyText = (raw) => (Array.isArray(raw.body) ? raw.body.join("\n") : String(raw.body));
const namesOf = (F, choice) => Object.fromEntries(F.axes.map((a, i) => [a.name, a.options[choice[i]].name]));
const paramLines = (F) => F.params.map((p) => p.name + ": " + p.type + (F.inputs[p.name] ? " — " + F.inputs[p.name] : ""));
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export const EDIT_PROTOCOL =
  "You extend a verified family of pure synchronous JavaScript functions by one new option. The body is one JS expression or statement lines ending in return; the parameters are in scope by name. Each ${axis} hole in the body is replaced by the JS fragment of the option chosen for that axis (a value, an expression or statements, as the existing options show); a hole that names a stage is a call to another verified part. Add the requested option. When its fragment is given, keep it and change the body so that the new value is handled; otherwise write a fragment that fits the hole the way the existing options do, and leave the body out of your reply unless the new option cannot work through the hole as it is. Every existing option must keep exactly the same results. alwaysTrue lists rules the result always satisfies; in them out is the result, opt the chosen options and self the part itself (opt is not a variable of the body). Never throw, never change the arguments, no imports, no commentary. Reply with a JSON object: {\"fragment\": \"...\"} and, only when you changed it, \"body\": the whole body in the same form, with every ${axis} hole kept.";

// The local model through Ollama. `signal` stops it: cutting the connection stops the generation too.
export async function ollamaEdit(model, packet, { required, signal } = {}) {
  const url = new URL(HOST);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw Error("Extending runs only against a local Ollama");
  const t0 = Date.now();
  const r = await fetch(new URL("/api/chat", url), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      think: false,
      format: { type: "object", required, properties: { fragment: { type: "string" }, body: { type: "string" } } },
      messages: [
        { role: "system", content: EDIT_PROTOCOL },
        { role: "user", content: JSON.stringify(packet) },
      ],
      options: { temperature: 0, num_ctx: NUM_CTX, num_predict: 4096 },
    }),
    signal,
  });
  const j = await r.json();
  if (!r.ok || j.error) throw Error("Ollama: " + (j.error || r.status));
  let reply = {};
  try {
    reply = JSON.parse(j.message.content) ?? {};
  } catch {}
  return { fragment: typeof reply.fragment === "string" ? reply.fragment : null, body: typeof reply.body === "string" ? reply.body : null, tokens: { in: j.prompt_eval_count ?? 0, out: j.eval_count ?? 0 }, ms: Date.now() - t0 };
}

// A few concrete parts to compare old and new on: all of them when there are few, otherwise a fixed spread.
function combos(F, n = 48) {
  if (F.variants <= n) return Array.from({ length: F.variants }, (_, o) => choiceAt(F, o));
  const out = [],
    step = F.variants / n;
  for (let i = 0; i < n; i++) out.push(choiceAt(F, Math.floor(i * step)));
  return out;
}
function firstDifference(Fa, ca, Fb, cb, lists) {
  let A, B;
  try {
    A = answers(Fa, ca, lists, { ms: 20000 });
  } catch {
    return null; // the old part itself could not answer in time: this combination says nothing either way
  }
  try {
    B = answers(Fb, cb, lists, { ms: 20000 });
  } catch (e) {
    return { args: null, was: null, now: "does not run: " + e.message };
  }
  for (let i = 0; i < lists.length; i++) {
    const a = A[i],
      b = B[i];
    if (!!a.error !== !!b.error || (!a.error && !near(a.value, b.value, Fa.tolerance))) return { args: lists[i], was: a.error ? { error: a.error } : a.value, now: b.error ? { error: b.error } : b.value };
  }
  return null;
}

// Everything that can be refused before the local model is asked.
function plan(spec, c) {
  const ref = String(spec.family ?? "").trim();
  const id = ref.split("@")[0];
  if (!c.latest.has(id)) throw Error("No family " + ref + " (find one with parts_search)");
  const latest = c.latest.get(id);
  const version = ref.includes("@") ? +ref.split("@")[1] : latest;
  if (version !== latest) throw Error("Extend the latest version, " + id + "@" + latest + " (older versions stay as they are)");
  const key = id + "@" + latest,
    e = c.entries.get(key),
    F = c.family(key);
  const k = F.axes.findIndex((a) => a.name === spec.axis);
  if (k < 0) throw Error(key + " has no axis " + spec.axis + " (axes: " + F.axes.map((a) => a.name).join(", ") + ")");
  const rawAxis = e.raw.axes[k];
  if (rawAxis.from) throw Error("Axis " + spec.axis + " is taken from the stage " + rawAxis.from + "; extend that stage's family instead");
  const shared = sharedAspects();
  if (rawAxis.use && shared.has(rawAxis.use)) throw Error("Axis " + spec.axis + " uses the shared option set " + rawAxis.use + "; only axes with their own options can be extended");
  const option = String(spec.option ?? "");
  if (!OPTION.test(option)) throw Error("option: a kebab-case name such as round-half-even");
  if (F.axes[k].options.some((o) => o.name === option)) throw Error(spec.axis + " already has the option " + option);
  const meaning = String(spec.meaning ?? "").trim();
  if (!meaning || meaning.length > 240) throw Error("meaning: one sentence saying what the new option does (up to 240 characters)");
  const examples = spec.examples;
  if (!Array.isArray(examples) || examples.length < 1 || examples.length > 8) throw Error('examples: 1 to 8 worked examples {"opt":{axis:option,...},"args":[...],"expected":value}');
  const anchors = examples.map((x, i) => {
    if (!x || typeof x !== "object" || !Array.isArray(x.args) || !Object.hasOwn(x, "expected")) throw Error("example " + (i + 1) + ': {"opt":{axis:option,...},"args":[...],"expected":value}');
    const opt = { ...(x.opt ?? {}), [spec.axis]: option };
    for (const [a, o] of Object.entries(opt)) {
      const axis = F.axes.find((y) => y.name === a);
      if (!axis) throw Error("example " + (i + 1) + ": no axis " + a);
      if (a !== spec.axis && !axis.options.some((y) => y.name === o)) throw Error("example " + (i + 1) + ": axis " + a + " has no option " + o);
    }
    return { opt, args: x.args, expected: x.expected };
  });
  // The fragment: given, or written by the local model; for an axis whose options are all plain values, the new
  // option is its own name as a value and the body learns to handle it.
  const siblings = rawAxis.use ? F.axes[k].options.map((o) => o.frag) : Object.values(rawAxis.options).map(fragOf);
  let fragment = typeof spec.fragment === "string" && spec.fragment.trim() ? spec.fragment.trim() : null,
    mode;
  if (fragment) mode = isPlain(fragment) && siblings.every(isPlain) ? "branch" : "given";
  else if (siblings.every(isPlain)) {
    const quote = siblings.find((s) => STRING.test(s))?.trim()[0] ?? "'";
    fragment = quote + option + quote;
    mode = "branch";
  } else mode = "fragment";
  // Which other decisions the examples pin the new option with: elsewhere only the laws watch it.
  const loose = F.axes.filter((a, i) => i !== k && a.options.length > 1 && new Set(anchors.map((x) => x.opt[a.name] ?? a.options[0].name)).size === 1).map((a) => a.name);
  return { key, e, F, k, option, meaning, anchors, fragment, mode, loose };
}

function resolverFor(c, e) {
  const shared = sharedAspects();
  const aspects = e.local === shared ? shared : new Map([...e.local].map(([id, a]) => [id, shared.get(id) ?? resolveAspect(a)]));
  return (raw) => resolveFamily(raw, { aspects, fields: fields().byId, family: (k) => c.family(k) });
}

function childOf(p, fragment, body) {
  const raw = structuredClone(p.e.raw);
  raw.version = p.F.version + 1;
  const rawAxis = p.e.raw.axes[p.k];
  if (rawAxis.use) {
    const resolved = p.F.axes[p.k];
    const aspect = p.e.local instanceof Map ? p.e.local.get(rawAxis.use) : null;
    const aspectTitle = aspect && aspect.title ? aspect.title : (resolved.title ?? rawAxis.use);
    raw.axes[p.k] = {
      name: rawAxis.name,
      title: rawAxis.title ?? aspectTitle,
      options: Object.fromEntries(resolved.options.map((o) => [o.name, { js: o.frag, is: o.is }])),
    };
    raw.axes[p.k].options[p.option] = { js: fragment, is: p.meaning };
  } else {
    raw.axes[p.k].options[p.option] = { js: fragment, is: p.meaning };
  }
  if (typeof body === "string" && body.trim()) raw.body = Array.isArray(p.e.raw.body) ? body.split("\n") : body;
  raw.anchors = [...p.e.raw.anchors, ...p.anchors];
  return raw;
}

// The whole family runs, and every old concrete part must answer exactly as before.
function gate(p, resolve, raw) {
  let C;
  try {
    C = resolve(raw);
  } catch (err) {
    return { problems: [err.message] };
  }
  const receipt = prove(C);
  if (receipt.problems.length) return { problems: receipt.problems.slice(0, 4), C };
  const lists = [...p.F.cases, ...neighbours(p.F, 60, 7)];
  for (const ch of combos(p.F)) {
    const names = namesOf(p.F, ch);
    const d = firstDifference(p.F, ch, C, choiceFor(C, names), lists);
    if (d) return { problems: ["an existing option changed its results: options " + JSON.stringify(names) + ", args " + JSON.stringify(d.args) + " gave " + JSON.stringify(d.was) + " and now give " + JSON.stringify(d.now)], C };
  }
  return { ok: true, C, receipt };
}

function packetFor(p, correction) {
  const F = p.F;
  return {
    family: { title: F.title, summary: F.summary, params: paramLines(F), returns: F.returnsType + (F.gives ? " — " + F.gives : ""), alwaysTrue: F.laws },
    ...(F.stages.length ? { stages: F.stages.map((st) => ({ name: st.name, part: st.key, summary: st.F.summary })) } : {}),
    body: bodyText(p.e.raw),
    axes: F.axes.map((a) => ({ name: a.name, question: a.title, options: a.from ? "(decided inside the stage " + a.from.split(".")[0] + ")" : a.options.map((o) => ({ name: o.name, fragment: o.frag, meaning: o.is || null })) })),
    add: { axis: F.axes[p.k].name, option: p.option, meaning: p.meaning, fragment: p.mode === "fragment" ? "write it" : p.fragment },
    examples: p.anchors.map((x) => ({ options: x.opt, args: x.args, result: x.expected })),
    ...(correction ? { correction } : {}),
  };
}

export async function extendFamily(spec, { model = process.env.KURON_LOCAL_MODEL || "inkling-2-mini", attempts = 3, budgetMs = 240000, dir = libraryDir(), generate = ollamaEdit, dryRun = false } = {}) {
  const c = catalog({ user: join(dir, "families") });
  const p = plan(spec, c);
  const resolve = resolverFor(c, p.e);
  const started = Date.now(),
    deadline = started + Math.min(600000, Math.max(10000, budgetMs));
  const run = { attempts: 0, calls: 0, tokens: { in: 0, out: 0 } };
  let last = null,
    correction = null,
    passed = null;
  const tries = p.mode === "given" ? 1 : Math.min(6, Math.max(1, attempts));
  for (let i = 0; i < tries && !passed && Date.now() < deadline; i++) {
    run.attempts++;
    let fragment = p.fragment,
      body = null;
    if (p.mode !== "given") {
      let got;
      try {
        got = await generate(model, packetFor(p, correction), { required: p.mode === "branch" ? ["body"] : ["fragment"], signal: AbortSignal.timeout(Math.max(1000, deadline - Date.now())) });
      } catch (err) {
        last = { problems: ["the local model did not answer: " + err.message] };
        break;
      }
      run.calls++;
      run.tokens.in += got.tokens?.in ?? 0;
      run.tokens.out += got.tokens?.out ?? 0;
      if (p.mode === "fragment") fragment = (got.fragment ?? "").trim();
      body = got.body && got.body.trim() && got.body.trim() !== bodyText(p.e.raw).trim() ? got.body : null;
      if (!fragment) {
        last = { problems: ["no fragment was returned"], fragment, body };
        correction = { problems: last.problems };
        continue;
      }
      if (p.mode === "branch" && !body) {
        last = { problems: ["the body must change to handle the new value " + p.fragment], fragment, body };
        correction = { problems: last.problems };
        continue;
      }
    }
    let g = gate(p, resolve, childOf(p, fragment, body));
    // A body in the other form (statements for an expression, or the reverse) is tried once before it counts as wrong.
    if (!g.ok && body && g.problems.some((x) => /does not compile|Unexpected|SyntaxError/i.test(x))) {
      const other = structuredClone(childOf(p, fragment, body));
      other.body = Array.isArray(other.body) ? other.body.join("\n") : body.split("\n");
      const g2 = gate(p, resolve, other);
      if (g2.ok) g = { ...g2, raw: other };
    }
    last = { ...g, fragment, body };
    if (g.ok) passed = { ...g, fragment, body, raw: g.raw ?? childOf(p, fragment, body) };
    else correction = { previousFragment: fragment, ...(body ? { previousBody: body } : {}), problems: g.problems };
  }
  const result = {
    ok: !!passed,
    family: passed ? p.F.id + "@" + (p.F.version + 1) : null,
    extended: p.key,
    axis: p.F.axes[p.k].name,
    option: p.option,
    written: p.mode === "given" ? "given by the designer" : p.mode === "branch" ? "a branch in the body" : "the option's fragment",
    fragment: clip(String((passed ?? last)?.fragment ?? ""), 200),
    bodyChanged: !!(passed ?? last)?.body,
    attempts: run.attempts,
    seconds: Math.round((Date.now() - started) / 100) / 10,
    local: { model: p.mode === "given" ? null : model, calls: run.calls, tokens: run.tokens },
    ...(passed ? { concreteParts: passed.receipt.variants, toldApart: passed.receipt.distinct } : { problems: (last?.problems ?? ["no attempt finished in time"]).map((x) => clip(String(x), 400)) }),
    ...(p.loose.length ? { note: "the examples pin the new option only with one choice of " + p.loose.join(", ") + "; with their other options only the laws check it" } : {}),
  };
  if (passed && !dryRun) {
    const { register } = await import("./tools.js");
    result.registered = (await register({ families: [passed.raw] }, { dir }))[0];
  } else if (passed) result.registered = null;
  if (!passed) result.next = "Refine the meaning, add examples where the new option answers differently from the others, or give the fragment yourself";
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, "extensions.jsonl"), JSON.stringify({ at: new Date().toISOString(), spec: { ...spec, examples: p.anchors }, mode: p.mode, model: result.local.model, ok: result.ok, family: result.family, attempts: run.attempts, fragment: (passed ?? last)?.fragment ?? null, body: (passed ?? last)?.body ?? null, problems: passed ? [] : last?.problems ?? [], seconds: result.seconds, tokens: run.tokens, dryRun }) + "\n");
  return result;
}
