// Practice: can the local model build a part from its description alone? It is given the meaning of the part
// and of the chosen options, never the reference source, hands in a body, and is told where the answers
// differ. What it gets right is recorded per family, so a design can tell which parts are safe to leave to
// the local model and which should be compiled from the catalog instead. No cloud model is involved.
import { appendFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { catalog } from "./catalog.js";
import { libraryDir } from "./library.js";
import { choiceAt, choiceFor, parseRef, variantRef, specialize, stageChoice } from "./families.js";
import { compare, answers } from "./proof.js";
import { HOST, NUM_CTX } from "../llm.js";

const protocol =
  "Implement the described part as the body of a pure synchronous JavaScript function. The parameters are already in scope under the given names. When the packet lists available functions, they already exist in scope under exactly those names and behave as described: call them, do not write them again, and do not name a variable after one of them. Return the result on every path; never throw, never change the arguments, no imports, no outer function, no commentary. Reply with a JSON object {\"body\": \"...\"} holding only the statements of the body.";

const paramLines = (F) => F.params.map((p) => p.name + ": " + p.type + (F.inputs[p.name] ? " — " + F.inputs[p.name] : ""));

// A recipe's stages are handed over as working parts with the decisions already applied: the worker writes the
// flow between them, never the parts themselves.
function stageCard(st, choice) {
  const c = stageChoice(st, choice);
  return {
    call: st.name + "(" + st.F.params.map((p) => p.name).join(", ") + ")",
    title: st.F.title,
    summary: st.F.summary,
    params: paramLines(st.F),
    returns: st.F.returnsType + (st.F.gives ? " — " + st.F.gives : ""),
    decisions: st.F.axes.map((a, k) => a.title + " → " + a.options[c[k]].name + (a.options[c[k]].is ? " (" + a.options[c[k]].is + ")" : "")),
  };
}

// What the worker reads: meaning, the decisions already taken, and a few worked answers. Not the source.
export function job(F, choice, correction = null) {
  const shown = answers(F, choice).map((a, i) => ({ args: F.cases[i], result: a.value ?? null }));
  return {
    part: variantRef(F, choice),
    title: F.title,
    en: F.en,
    summary: F.summary,
    params: paramLines(F),
    returns: F.returnsType + (F.gives ? " — " + F.gives : ""),
    ...(F.stages.length ? { available: F.stages.map((st) => stageCard(st, choice)) } : {}),
    // A decision taken over from a stage is already inside that stage's function; it is listed so the flow reads right.
    decisions: F.axes.map((a, i) => ({ question: a.title, chosen: a.options[choice[i]].name, meaning: a.options[choice[i]].is || null, notChosen: a.options.filter((_, k) => k !== choice[i]).map((o) => o.name), ...(a.from ? { insideFunction: a.from.split(".")[0] } : {}) })),
    // Invariants are part of the meaning, not of the implementation: out is the result, opt the chosen options.
    alwaysTrue: F.laws,
    // Half of the recorded answers are shown; the rest are held back and only used to compare.
    examples: shown.filter((_, i) => i % 2 === 0),
    ...(correction ? { correction } : {}),
  };
}

// A named concrete part, as a design hands it over: family{axis=option,...}@version.
export function named(c, ref) {
  const p = parseRef(ref);
  const F = p && c.family(p.id + "@" + p.version);
  if (!F) throw Error("No concrete part " + ref + ": write family{axis=option,...}@version with the options separated by commas, as parts_describe shows it");
  return { F, choice: choiceFor(F, p.opt) };
}

export async function ollama(model, packet) {
  const url = new URL(HOST);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw Error("Practice runs only against a local Ollama");
  const r = await fetch(new URL("/api/chat", url), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      think: false,
      format: { type: "object", required: ["body"], properties: { body: { type: "string" } } },
      messages: [
        { role: "system", content: protocol },
        { role: "user", content: JSON.stringify(packet) },
      ],
      options: { temperature: 0, num_ctx: NUM_CTX, num_predict: 2048 },
    }),
    signal: AbortSignal.timeout(300000),
  });
  const j = await r.json();
  if (!r.ok || j.error) throw Error("Ollama: " + (j.error || r.status));
  let body = null;
  try {
    body = JSON.parse(j.message.content).body;
  } catch {}
  return { body, tokens: { in: j.prompt_eval_count ?? 0, out: j.eval_count ?? 0 }, ms: Math.round((j.total_duration ?? 0) / 1e6) };
}

// Deterministic choice of what to practise, so a run can be repeated and compared.
function pick(c, { field = null, query = "", count, seed }) {
  const pool = c.search(query, { field, limit: 5000 }).map((h) => h.family);
  let state = (seed >>> 0) || 1;
  const next = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0), state / 2 ** 32);
  const out = [];
  for (let i = 0; i < count && pool.length; i++) {
    const F = pool.splice(Math.floor(next() * pool.length), 1)[0];
    out.push({ F, choice: choiceAt(F, Math.floor(next() * F.variants)) });
  }
  return out;
}

// One concrete part, worked through with the local model: hand in, compare, hand back the differences, up to
// `attempts` times. Nothing here talks to a cloud model.
export async function attempt(F, choice, { model, attempts = 3, generate = ollama } = {}) {
  const row = { at: new Date().toISOString(), model, part: variantRef(F, choice), family: F.id + "@" + F.version, matched: false, attempts: 0, calls: 0, tokens: { in: 0, out: 0 }, ms: 0 };
  let correction = null;
  for (let i = 0; i < attempts && !row.matched; i++) {
    row.attempts++;
    let got;
    try {
      got = await generate(model, job(F, choice, correction));
    } catch (e) {
      row.error = e.message;
      break;
    }
    row.calls++;
    row.tokens.in += got.tokens.in;
    row.tokens.out += got.tokens.out;
    row.ms += got.ms;
    const result = typeof got.body === "string" && got.body.trim() ? compare(F, choice, got.body) : { matched: false, differences: [{ error: "no body was returned" }] };
    row.matched = result.matched;
    // What was handed in last, so a person can read what the local model actually wrote.
    row.body = got.body ?? null;
    // The correction is Kuron's observation: the inputs that differed, with expected and actual values.
    correction = result.matched ? null : { previousBody: got.body, differences: result.differences };
    if (!result.matched) row.lastDifference = result.differences[0];
  }
  return row;
}

export async function practice({ model = "inkling-2-mini", count = 10, attempts = 3, field = null, query = "", seed = 1, parts = [], dir = libraryDir(), generate = ollama, log = () => {} } = {}) {
  const c = catalog({ user: join(dir, "families") });
  mkdirSync(dir, { recursive: true });
  const ledger = join(dir, "practice.jsonl");
  const rows = [];
  // Either the parts a design named, or a repeatable draw from the catalog.
  for (const { F, choice } of parts.length ? parts.map((ref) => named(c, ref)) : pick(c, { field, query, count, seed })) {
    const row = await attempt(F, choice, { model, attempts, generate });
    appendFileSync(ledger, JSON.stringify(row) + "\n");
    rows.push(row);
    log((row.matched ? "✓ " : "✗ ") + row.part + "  attempts " + row.attempts + (row.error ? "  " + row.error : ""));
  }
  return summary(rows);
}

// The same exercise for a person: the meaning of one concrete part without its source. Write it yourself,
// then hand it in with `kuron modules submit` and see where it differs.
export function exercise({ field = null, query = "", seed = Date.now() % 100000, dir = libraryDir() } = {}) {
  const c = catalog({ user: join(dir, "families") });
  const [one] = pick(c, { field, query, count: 1, seed });
  if (!one) throw Error("No family matches");
  const j = job(one.F, one.choice);
  return [
    "部品: " + j.part,
    j.title + " — " + j.summary,
    "",
    "引数:",
    ...j.params.map((p) => "  " + p),
    "結果: " + j.returns,
    ...(j.available
      ? ["", "使える関数（検証済み。名前で呼ぶだけでよい。同じ名前の変数は作らない）:",...j.available.flatMap((s) => ["  " + s.call + " → " + s.returns, "    " + s.title + " — " + s.summary, ...s.decisions.map((d) => "    " + d)])]
      : []),
    "",
    "決まっていること:",
    ...j.decisions.map((d) => "  " + d.question + " → " + d.chosen + (d.meaning ? "（" + d.meaning + "）" : "") + (d.notChosen.length ? "   ほかの選択肢: " + d.notChosen.join(", ") : "")),
    "",
    "いつも成り立つこと:",
    ...j.alwaysTrue.map((l) => "  " + l),
    "",
    "例（一部。残りは照合のときに使われます）:",
    ...j.examples.map((e) => "  " + JSON.stringify(e.args) + " → " + JSON.stringify(e.result)),
    "",
    "関数の中身（引数名はそのまま使える）を書いたファイルを用意して:",
    "  node bin/kuron.js modules submit '" + j.part + "' <自分のファイル.js>",
    "答えを見るとき:",
    "  node bin/kuron.js modules show '" + j.part + "'",
  ].join("\n");
}

export function summary(rows) {
  const first = rows.filter((r) => r.matched && r.attempts === 1).length,
    matched = rows.filter((r) => r.matched).length;
  return {
    practised: rows.length,
    matchedFirstTry: first,
    matchedAfterCorrection: matched - first,
    notMatched: rows.length - matched,
    localCalls: rows.reduce((n, r) => n + r.calls, 0),
    cloudCalls: 0,
    seconds: Math.round(rows.reduce((n, r) => n + r.ms, 0) / 1000),
    notMatchedParts: rows.filter((r) => !r.matched).map((r) => r.part),
  };
}

// Everything practised so far, per family: how often the local model got there, and in how many tries.
export function record(dir = libraryDir()) {
  const path = join(dir, "practice.jsonl");
  if (!existsSync(path)) return { rows: 0, families: {} };
  const rows = readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const families = {};
  for (const r of rows) {
    const f = (families[r.family] ??= { tried: 0, matched: 0, firstTry: 0 });
    f.tried++;
    if (r.matched) f.matched++;
    if (r.matched && r.attempts === 1) f.firstTry++;
  }
  return { rows: rows.length, ...summary(rows), families };
}
export { specialize };
