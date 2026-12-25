// Model profiles: what a model is good for inside Kuron, measured instead of assumed.
// `kuron models bench <model>` runs a fixed suite and keeps a profile (~/.kuron/models/<model>.json); `kuron models list`
// shows every measured model with the roles it suits; a job whose model is "auto" (delegate) is written by the best
// measured writer. A new model needs no code and no prompt of its own: measure it, and the choice follows the numbers.
//
// The suite is a folder the person keeps locally (KURON_BENCH_SUITE, default ~/.kuron/bench/roles-v1), never published:
//   suite.json                    {name, writer: [{id, hiddenTests}], designer: {short, long: [...]}}
//   writer/<id>/SPEC.md, public.test.js, hidden.test.js, tickets.json
//                                 the same tickets, replayed with only the writer swapped; hidden tests score the result
//   designer/<file>.json          Anthropic-style requests (system, messages, tools, effort) a designer turn received;
//                                 the measure is whether the model closes its thinking and calls a tool
// Profiles from different suites are never compared with each other.
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, cpSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { HOST, postLines } from "./llm.js";
import { isClaudeName } from "./model-name.js";

export const profilesDir = () => process.env.KURON_MODELS_DIR || join(homedir(), ".kuron", "models");
export const suiteDir = () => process.env.KURON_BENCH_SUITE || join(homedir(), ".kuron", "bench", "roles-v1");
const fileOf = (model) => join(profilesDir(), String(model).replace(/[^a-zA-Z0-9.-]+/g, "_") + ".json");
const json = (p, d = null) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : d);

// ---- judging roles from the numbers (the same rules for every model) -------------------------------------------------
// writer: the share of hidden tests passed when it writes the suite's tickets; designer: the share of planning turns
// in which it closes its thinking and calls a tool, the long turns weighing most (that is where small models stall).
export const RULES = {
  writer: { good: 0.97, ok: 0.85 },
  designer: { good: 0.9, ok: 0.5 },
};
export function verdicts(p) {
  const out = {};
  const w = p.writer;
  if (w) {
    const rate = w.hidden.total ? w.hidden.pass / w.hidden.total : 0;
    out.writer = { score: +rate.toFixed(3), fit: rate >= RULES.writer.good ? "good" : rate >= RULES.writer.ok ? "ok" : "weak", note: `${w.hidden.pass}/${w.hidden.total} hidden tests, ${w.tickets.passed}/${w.tickets.total} tickets` };
  }
  const d = p.designer;
  if (d) {
    const long = d.long.tries ? d.long.acted / d.long.tries : null,
      short = d.short.tries ? d.short.acted / d.short.tries : null;
    const rate = long ?? short ?? 0;
    const fit = rate >= RULES.designer.good && (short ?? 1) >= RULES.designer.good ? "good" : rate >= RULES.designer.ok ? "ok" : "weak";
    out.designer = {
      score: +rate.toFixed(3),
      fit,
      note: `acted on ${d.long.acted}/${d.long.tries} long and ${d.short.acted}/${d.short.tries} short planning turns` + (fit === "good" ? "" : fit === "ok" ? "; give it a Stop hook (delegate goal-hook) or short contexts" : "; avoid as designer, or hand its long turns to another model"),
    };
  }
  return out;
}

// ---- the probes -----------------------------------------------------------------------------------------------------
export function runTests(dir, file, seconds = 90) {
  // without NODE_TEST_CONTEXT: when this runs inside a test of its own, a nested `node --test` would report to it instead
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const r = spawnSync(process.execPath, ["--test", "--test-reporter=tap", file], { cwd: dir, env, encoding: "utf8", timeout: seconds * 1000, maxBuffer: 1 << 24 });
  const out = (r.stdout || "") + (r.stderr || "");
  const num = (k) => +(out.match(new RegExp("^# " + k + " (\\d+)$", "m"))?.[1] ?? 0);
  return { tests: num("tests") - num("skipped"), pass: num("pass") };
}

// The suite's tickets, written by `model` through the real delegate loop, one task after another in a fresh folder.
export async function probeWriter(model, { suite = suiteDir(), only = null, log = () => {}, delegate = null, write = null } = {}) {
  const S = json(join(suite, "suite.json"));
  const D = delegate ?? (await import("./delegate.js"));
  const keepDir = process.env.KURON_DELEGATE_DIR;
  const rows = [];
  try {
    for (const t of S.writer) {
      if (only && !only.includes(t.id)) continue;
      const src = join(suite, "writer", t.id);
      const w = mkdtempSync(join(tmpdir(), "kuron-bench-" + t.id.split("-")[0] + "-"));
      process.env.KURON_DELEGATE_DIR = join(w, ".jobs");
      mkdirSync(join(w, "test"), { recursive: true });
      cpSync(join(src, "SPEC.md"), join(w, "SPEC.md"));
      cpSync(join(src, "public.test.js"), join(w, "test", "public.test.js"));
      writeFileSync(join(w, "package.json"), JSON.stringify({ name: t.id, private: true, type: "module" }) + "\n");
      D.allowCheck(w, "test", "node --test test/public.test.js", 120);
      D.allowCheck(w, "own", "node --test --test-reporter=spec {tests}", 120);
      D.allowCheck(w, "all", "node --test --test-reporter=spec", 120);
      const started = Date.now();
      const jobs = [];
      for (const ticket of json(join(src, "tickets.json"), [])) {
        let state = "error", attempt = null, calls = 0, out = 0;
        try {
          const job = D.createJob({ ...ticket, repo: w, model, parallel: false });
          await D.runJob(job.id, write ? { write, poll: 20 } : {});
          const j = D.readJob(job.id);
          ({ state, attempt, calls } = j);
          out = j.tokens?.out ?? 0;
        } catch (e) {
          state = "error: " + String(e.message || e).slice(0, 120);
        }
        jobs.push({ files: ticket.files.map((f) => f.path).join(","), state, attempt, calls, out });
      }
      cpSync(join(src, "hidden.test.js"), join(w, "test", "hidden.test.js"));
      const hid = runTests(w, "test/hidden.test.js");
      const row = { id: t.id, hidden: { pass: hid.pass, total: t.hiddenTests }, jobs, seconds: Math.round((Date.now() - started) / 1000) };
      rows.push(row);
      log(`writer ${t.id}: hidden ${hid.pass}/${t.hiddenTests}, tickets ${jobs.filter((j) => j.state === "passed").length}/${jobs.length}, ${row.seconds} s`);
      rmSync(w, { recursive: true, force: true });
    }
  } finally {
    if (keepDir === undefined) delete process.env.KURON_DELEGATE_DIR;
    else process.env.KURON_DELEGATE_DIR = keepDir;
  }
  const all = rows.flatMap((r) => r.jobs);
  const seconds = rows.reduce((n, r) => n + r.seconds, 0);
  const out = all.reduce((n, j) => n + j.out, 0);
  return {
    hidden: { pass: rows.reduce((n, r) => n + r.hidden.pass, 0), total: rows.reduce((n, r) => n + r.hidden.total, 0) },
    tickets: { passed: all.filter((j) => j.state === "passed").length, firstTry: all.filter((j) => j.state === "passed" && j.attempt === 1).length, total: all.length },
    seconds,
    outTokens: out,
    tasks: rows,
  };
}

// One planning turn through Ollama's Anthropic-compatible endpoint, as a designer running in Claude Code receives it.
// Streamed over plain HTTP: a long turn can take more than five minutes before its first byte, which fetch gives up on.
async function streamTurn(body) {
  const out = { content: [], stop_reason: null, usage: {} };
  let block = null;
  await postLines(new URL("/v1/messages", HOST).href, JSON.stringify({ ...body, stream: true }), AbortSignal.timeout(3600e3), (line) => {
    if (!line.startsWith("data:")) return;
    let e;
    try {
      e = JSON.parse(line.slice(5));
    } catch {
      return;
    }
    if (e.type === "content_block_start") out.content.push((block = { ...e.content_block, thinking: e.content_block.thinking ?? "", text: e.content_block.text ?? "" }));
    if (e.type === "content_block_delta" && block) {
      if (e.delta?.thinking) block.thinking += e.delta.thinking;
      if (e.delta?.text) block.text += e.delta.text;
    }
    if (e.type === "message_delta") {
      out.stop_reason = e.delta?.stop_reason ?? out.stop_reason;
      out.usage = e.usage ?? out.usage;
    }
    if (e.type === "error") out.error = e.error;
  });
  return out;
}
async function planningTurn(model, body, { post = null } = {}) {
  const started = Date.now();
  let r;
  try {
    r = await (post ?? streamTurn)({ ...body, model });
  } catch (e) {
    return { acted: false, text: 0, thinkingChars: 0, outTokens: null, stop: "error: " + String(e.message || e).slice(0, 120), seconds: Math.round((Date.now() - started) / 1000) };
  }
  const c = r.content ?? [];
  const thinking = c.filter((x) => x.type === "thinking").reduce((n, x) => n + (x.thinking ?? "").length, 0);
  const tool = c.some((x) => x.type === "tool_use");
  const text = c.filter((x) => x.type === "text").reduce((n, x) => n + (x.text ?? "").length, 0);
  return { acted: tool, text, thinkingChars: thinking, outTokens: r.usage?.output_tokens ?? null, stop: r.stop_reason ?? r.error?.message ?? null, seconds: Math.round((Date.now() - started) / 1000) };
}
export async function probeDesigner(model, { suite = suiteDir(), shortTries = 3, longTries = 2, log = () => {}, post = null } = {}) {
  const S = json(join(suite, "suite.json"));
  const turns = { short: [], long: [] };
  const short = json(join(suite, "designer", S.designer.short));
  for (let k = 0; k < shortTries; k++) {
    const r = await planningTurn(model, short, { post });
    turns.short.push(r);
    log(`designer short ${k + 1}: ${r.acted ? "acted" : "did not act"} (${r.stop}, thinking ${r.thinkingChars} chars, ${r.seconds} s)`);
  }
  for (const f of S.designer.long ?? []) {
    const body = json(join(suite, "designer", f));
    for (let k = 0; k < longTries; k++) {
      const r = await planningTurn(model, body, { post });
      turns.long.push({ request: f, ...r });
      log(`designer ${f} ${k + 1}: ${r.acted ? "acted" : "did not act"} (${r.stop}, thinking ${r.thinkingChars} chars, ${r.seconds} s)`);
    }
  }
  const sum = (list) => ({ tries: list.length, acted: list.filter((x) => x.acted).length, medianThinking: list.length ? list.map((x) => x.thinkingChars).sort((a, b) => a - b)[Math.floor(list.length / 2)] : null, seconds: list.reduce((n, x) => n + x.seconds, 0) });
  return { short: sum(turns.short), long: sum(turns.long), turns };
}

// ---- profiles -------------------------------------------------------------------------------------------------------
export async function benchModel(model, { roles = ["writer", "designer"], suite = suiteDir(), log = () => {}, ...probes } = {}) {
  const S = json(join(suite, "suite.json"));
  if (!S) throw Error("No bench suite at " + suite + " (set KURON_BENCH_SUITE to a folder with suite.json)");
  const before = json(fileOf(model), {});
  const p = { model, suite: S.name, measured: new Date().toISOString(), ...(before.suite === S.name ? { writer: before.writer, designer: before.designer } : {}) };
  // kept after each role, so a probe that fails later loses nothing already measured
  const keep = () => {
    p.roles = verdicts(p);
    mkdirSync(profilesDir(), { recursive: true });
    writeFileSync(fileOf(model), JSON.stringify(p, null, 1));
  };
  if (roles.includes("writer")) {
    p.writer = await probeWriter(model, { suite, log, ...probes });
    keep();
  }
  if (roles.includes("designer")) {
    if (isClaudeName(model)) log("designer: skipped for a Claude model (it plans through Claude Code itself)");
    else p.designer = await probeDesigner(model, { suite, log, ...probes });
  }
  keep();
  return p;
}
export function profiles({ suite = null } = {}) {
  if (!existsSync(profilesDir())) return [];
  const want = suite ?? json(join(suiteDir(), "suite.json"))?.name ?? null;
  return readdirSync(profilesDir())
    .filter((f) => f.endsWith(".json"))
    .map((f) => json(join(profilesDir(), f)))
    .filter((p) => p && (!want || p.suite === want));
}
// The measured model that suits a role best: highest score among those judged good or ok; the faster one on a tie.
export function bestFor(role, { suite = null } = {}) {
  const speed = (p) => (role === "writer" ? p.writer?.seconds : p.designer?.long?.seconds) ?? Infinity;
  const fit = profiles({ suite }).filter((p) => p.roles?.[role] && p.roles[role].fit !== "weak");
  fit.sort((a, b) => b.roles[role].score - a.roles[role].score || speed(a) - speed(b));
  return fit[0]?.model ?? null;
}
export function table(list = profiles()) {
  const rows = [["model", "writer", "designer", "writer time", "suite", "measured"]];
  for (const p of list) {
    const w = p.roles?.writer, d = p.roles?.designer;
    rows.push([p.model, w ? `${w.fit} (${w.note})` : "-", d ? `${d.fit} (${d.note.split(";")[0]})` : "-", p.writer ? Math.round(p.writer.seconds / 60) + " min" : "-", p.suite, new Date(p.measured).toLocaleDateString("sv-SE")]);
  }
  const width = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  return rows.map((r) => r.map((c, i) => c.padEnd(width[i])).join("  ").trimEnd()).join("\n");
}

const usage = `kuron models — what each model is good for in Kuron, measured on a local suite (${"~/.kuron/bench/roles-v1"})

  kuron models bench <model> [--roles writer,designer]   measure a model and keep its profile (~/.kuron/models)
  kuron models list [--json]                             every measured model, with the roles it suits
  kuron models best <writer|designer>                    the measured model that suits a role best
  delegate jobs with model "auto" are written by \`kuron models best writer\``;
export async function modelsCLI(args) {
  const [cmd, ...rest] = args;
  const opt = (n) => (rest.includes("--" + n) ? rest[rest.indexOf("--" + n) + 1] : null);
  if (cmd === "bench" && rest[0]) {
    const p = await benchModel(rest[0], { roles: (opt("roles") ?? "writer,designer").split(","), log: (l) => console.error(l) });
    console.log(table([p]));
    for (const [role, v] of Object.entries(p.roles)) console.log(`${role}: ${v.fit} — ${v.note}`);
    return;
  }
  if (cmd === "list") return console.log(rest.includes("--json") ? JSON.stringify(profiles().map(({ model, suite, measured, roles }) => ({ model, suite, measured, roles })), null, 1) : table());
  if (cmd === "best" && rest[0]) return console.log(bestFor(rest[0]) ?? "(no measured model suits " + rest[0] + " yet: run kuron models bench <model>)");
  console.log(usage);
}
