// Delegate: a cloud model hands one implementation to the local model through Kuron, and both sides notice.
// The cloud model gives the goal, the specification, which files or regions may change, what to read, and the name
// of a check a person configured for the repository. Kuron runs the local model, applies its change, runs the check,
// hands failures back to the local model, and keeps the change only when the check passes. The cloud model reads a
// short status, not the code. When the specification changes, Kuron stops the local model mid-way and starts again
// on the new revision; when the local model cannot do the job, it says so instead of guessing, and the job waits for
// the cloud model. Kuron never runs a command the person did not write into the repository's .kuron/checks.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, rmSync, realpathSync, statSync, readdirSync, openSync, writeSync, closeSync } from "node:fs";
import { join, resolve, relative, isAbsolute, dirname, basename } from "node:path";
import { homedir } from "node:os";
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { HOST, heard, postLines } from "./llm.js";
import { catalog } from "./modules/catalog.js";
import { named } from "./modules/practice.js";
import { specialize } from "./modules/families.js";
import { bestFor } from "./models.js";
import { EFFORTS, cleanEffort, cleanName, otherModels, placeOf, usable } from "./model-name.js";

export const delegateDir = () => process.env.KURON_DELEGATE_DIR || join(homedir(), ".kuron", "delegate");
const jobsDir = () => join(delegateDir(), "jobs");
// What a job may hold depends on who writes it. wholeFile and region: what a model on this Mac is asked to write back
// must stay short, or it takes minutes and runs out of output (measured 2026-11-29: a 40 KB file handed over whole never
// came back). context and contextBytes: how many places it is given to read, and how many characters in all. tail: how
// much of a failed check's output goes back to it. revisions: a job is revised one time less than this.
const LIMIT = { files: 6, fileBytes: 5_000_000, wholeFile: 12_000, region: 16_000, context: 12, contextBytes: 40_000, spec: 12_000, goal: 300, attempts: 6, tail: 4_000, revisions: 4, candidates: 5 };
// A Claude writer takes a whole change at once, with all there is to read for it. reply: all that a job has it write back,
// which comes in one reply (128,000 tokens at most, its thinking among them) and is lost when it does not fit. (A model on
// this Mac is held to the size of each file alone.)
const CLAUDE_LIMIT = { ...LIMIT, wholeFile: 200_000, region: 200_000, reply: 200_000, context: 40, contextBytes: 400_000, spec: 60_000, tail: 40_000, revisions: 11 };
export const limitsFor = (model) => (placeOf(model) === "claude-code" ? CLAUDE_LIMIT : LIMIT);
// After a failed attempt, the writer may be asked for several different answers at once (candidates), drawn with some
// randomness; the first that passes the check is kept. A writer that costs nothing per call (a local model) can trade
// time for the chance that one of several answers is right. Off (1) unless the job or KURON_DELEGATE_CANDIDATES asks.
const DRAW_TEMPERATURE = () => +(process.env.KURON_DELEGATE_TEMPERATURE || 0.8);
const CALL_MS = () => +(process.env.KURON_DELEGATE_CALL_MS || 900_000);
const FINAL = new Set(["passed", "needs-cloud", "failed", "stopped", "undone"]);

const json = (p, fallback) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : fallback);
const save = (p, v) => (mkdirSync(dirname(p), { recursive: true }), writeFileSync(p, JSON.stringify(v, null, 1)));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};

// ---- the checks a person allowed for a repository -------------------------------------------------------------
const checksFile = (repo) => join(repo, ".kuron", "checks.json");
// (a file emptied by hand holds no checks; one that cannot be read holds none either, and checksTrouble says why)
const checksText = (repo) => (existsSync(checksFile(repo)) ? readFileSync(checksFile(repo), "utf8").trim() : "");
function checksKept(repo) {
  const all = JSON.parse(checksText(repo) || "{}");
  if (!all || typeof all !== "object" || Array.isArray(all) || (all.checks != null && (typeof all.checks !== "object" || Array.isArray(all.checks)))) throw Error("it does not hold {checks: {name: {run}}}");
  return { ...all, checks: all.checks ?? {} };
}
export function readChecks(repo) {
  try { return checksKept(repo).checks } catch { return {} }
}
export function checksTrouble(repo) {
  try { return checksKept(repo) && null } catch (e) { return String(e.message || e) }
}
// Only from the command line: a person writes what may run. The tools for models can list checks, never add one.
// A check marked goal is the person's word for "done": after every job that passes, Kuron runs it and tells the designer
// how far the whole work is, so a long run keeps its aim in view (one goal check per repository).
const CHECK_NAME = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} _-]{0,40}$/u;
export function allowCheck(repo, name, run, timeoutSec = 300, { goal = false, spec = [] } = {}) {
  name = String(name).normalize("NFC").trim();
  if (!CHECK_NAME.test(name) || name in {}) throw Error("A check name is letters of any language, digits, spaces, dashes and underscores, at most 41, and starts with a letter or a digit");
  if (typeof run !== "string" || !run.trim()) throw Error("Give the command to run");
  if (spec.length && !goal) throw Error("--spec names the document a goal check is read against; give --goal too");
  for (const s of spec) inside(repo, String(s).replace(/:\d+-\d+$/, ""));
  const all = checksKept(repo); // one that cannot be read is left as it is, and said
  if (goal) for (const c of Object.values(all.checks)) delete c.goal, delete c.spec;
  all.checks[name] = { run, timeoutSec: Math.max(5, Math.min(3600, +timeoutSec || 300)), ...(goal ? { goal: true } : {}), ...(spec.length ? { spec: spec.map(String) } : {}) };
  save(checksFile(repo), all);
  return all.checks[name];
}
// Taken back by the person. A job that is still to be checked by it holds it: its files wait for that command.
export function dropCheck(repo, name) {
  const all = checksKept(repo);
  if (!Object.hasOwn(all.checks, name)) throw Error("no check named " + name);
  const held = jobs(200).filter((j) => j.repo === repo && ["queued", "running", "needs-cloud"].includes(j.state)).map((j) => readJob(j.id)).find((j) => j.check === name);
  if (held) throw Error(`the job "${held.goal}" still uses the check ${name}; stop it first`);
  delete all.checks[name];
  save(checksFile(repo), all);
}

// ---- a job ---------------------------------------------------------------------------------------------------
function inside(repo, path) {
  if (typeof path !== "string" || !path || isAbsolute(path)) throw Error("Paths are relative to the repository: " + path);
  const full = resolve(repo, path);
  const rel = relative(repo, full);
  if (rel.startsWith("..") || isAbsolute(rel)) throw Error("Path leaves the repository: " + path);
  // A path through a link that points outside the repository is refused as well.
  let probe = full;
  while (!existsSync(probe)) probe = dirname(probe);
  const real = relative(realpathSync(repo), realpathSync(probe));
  if (real.startsWith("..") || isAbsolute(real)) throw Error("Path leaves the repository through a link: " + path);
  return full;
}
// A path a job may write. The commands the person allowed are not for a job to change, or kuron would run what a model
// chose. The file is told by what it is, not by how its path is written: the disk may take capitals for small letters,
// and a link leads to the same file.
function writable(repo, path) {
  const full = inside(repo, path);
  if (existsSync(full)) {
    const a = statSync(full),
      b = statSync(checksFile(repo));
    if (a.dev === b.dev && a.ino === b.ino) throw Error(path + " holds the commands the person allowed; only the person changes them (in the app's settings, or with `kuron delegate allow`)");
  }
  return full;
}
const text = (v, max, what) => {
  if (typeof v !== "string" || !v.trim()) throw Error(what + " is required");
  if (v.length > max) throw Error(what + " is longer than " + max + " characters");
  return v;
};

const noWriter = (model) => "model: " + model + " cannot write a job; name a Claude model (through Claude Code) or a model on this Mac (Ollama)";

// `base` holds the files as they were when the job began (for a revision, while a candidate may be on disk).
export function validate(spec, base = null) {
  const repo = typeof spec.repo === "string" && isAbsolute(spec.repo) && existsSync(spec.repo) && statSync(spec.repo).isDirectory() ? realpathSync(spec.repo) : null;
  if (!repo) throw Error("repo: an absolute path to an existing directory");
  const checks = readChecks(repo);
  if (!checks[spec.check]) throw Error("check: one of the checks configured for this repository (" + (Object.keys(checks).join(", ") || "none yet — a person adds one with `kuron delegate allow " + repo + " <name> \"<command>\"`") + ")");
  // "auto": the measured model that writes best (kuron models bench; lib/models.js), else the default
  const model = spec.model === "auto" ? bestFor("writer") ?? "inkling-2-mini" : typeof spec.model === "string" && spec.model.trim() ? cleanName(spec.model) : "inkling-2-mini";
  if (!usable("implementer", model)) throw Error(noWriter(model));
  const limit = limitsFor(model),
    writer = placeOf(model) === "claude-code" ? model : "the local model";
  if (!Array.isArray(spec.files) || !spec.files.length || spec.files.length > LIMIT.files) throw Error("files: 1 to " + LIMIT.files + " entries {path, lines?, replace?, create?}");
  let back = 0; // characters to write back
  const files = spec.files.map((f) => {
    const full = writable(repo, f.path);
    const exists = base && f.path in base ? base[f.path] !== null : existsSync(full);
    if (f.create) {
      if (exists) throw Error(f.path + " already exists; leave out create to rewrite it, or give replace");
      return { path: f.path, mode: "new-file" };
    }
    if (!exists) throw Error(f.path + " does not exist; set create: true for a new file");
    const now = base && f.path in base ? base[f.path] : readFileSync(full, "utf8");
    // only the region goes to the model, so a region may come from a large file; whole files are limited below
    if (now.length > LIMIT.fileBytes) throw Error(f.path + " is " + (now.length / 1e6).toFixed(1) + " MB, larger than kuron edits (" + LIMIT.fileBytes / 1e6 + " MB)");
    // A region by its line numbers, as Read shows them: the designer names it instead of copying the code out.
    if (f.lines !== undefined) {
      const m = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(Array.isArray(f.lines) ? f.lines.join("-") : String(f.lines));
      if (!m) throw Error(f.path + ': lines is "first-last", such as "120-160" (line numbers as Read shows them)');
      const starts = [0];
      for (let i = 0; i < now.length; i++) if (now[i] === "\n") starts.push(i + 1);
      const count = now.endsWith("\n") ? starts.length - 1 : starts.length;
      const a = +m[1],
        b = +m[2];
      if (a < 1 || b < a || b > count) throw Error(f.path + ": lines " + a + "-" + b + " are outside the file's lines 1-" + count);
      const region = now.slice(starts[a - 1], b < starts.length ? starts[b] : now.length);
      if (!region.trim()) throw Error(f.path + ": lines " + a + "-" + b + " are empty");
      if (region.length > limit.region) throw Error(f.path + ": lines " + a + "-" + b + " come to " + region.length + " characters; give a smaller range (up to " + limit.region + "), such as the function to change");
      if (now.indexOf(region) !== starts[a - 1] || now.indexOf(region, starts[a - 1] + 1) >= 0) throw Error(f.path + ": the text of lines " + a + "-" + b + " also appears elsewhere in the file; widen the range so that it is unique");
      back += region.length;
      return { path: f.path, mode: "region", region, lines: [a, b] };
    }
    if (f.replace !== undefined) {
      text(f.replace, limit.region, "replace (the region " + writer + " rewrites; pick a smaller one, such as the function to change)");
      const at = now.indexOf(f.replace);
      if (at < 0 || now.indexOf(f.replace, at + 1) >= 0) throw Error(f.path + ": replace must occur exactly once in the file");
      back += f.replace.length;
      return { path: f.path, mode: "region", region: f.replace };
    }
    if (now.length > limit.wholeFile)
      throw Error(f.path + " is " + Math.round(now.length / 1000) + " KB, too long for " + writer + " to write back whole; give lines: \"first-last\", the range to change as Read numbers it (a function or a block), and it rewrites only that");
    back += now.length;
    return { path: f.path, mode: "whole-file" };
  });
  if (back > limit.reply) throw Error("files: " + back + " characters in all to write back, more than the " + limit.reply + " that fit one reply of " + writer + "; give the lines that change instead of whole files, or split the job");
  const tests = spec.tests === undefined || spec.tests === null ? [] : spec.tests;
  if (!Array.isArray(tests) || tests.length > 6) throw Error("tests: up to 6 entries {path, content}, test files you write");
  const testFiles = tests.map((t, i) => {
    const full = writable(repo, t.path);
    text(t.content, 12000, "tests[" + i + "].content");
    const exists = base && t.path in base ? base[t.path] !== null : existsSync(full);
    if (exists) throw Error(t.path + " already exists; a test file is new, so give another path");
    return { path: t.path, content: t.content };
  });
  if (new Set([...files.map((f) => f.path), ...testFiles.map((t) => t.path)]).size !== files.length + testFiles.length) throw Error("files: a path appears twice");
  const command = checks[spec.check].run;
  if (typeof command === "string" && command.includes("{tests}") && testFiles.length === 0) throw Error("check " + spec.check + " runs the job's own tests ({tests}); give tests, or pick another check");
  const context = (spec.context ?? []).map((c) => {
    const m = /^(.*?)(?::(\d+)-(\d+))?$/.exec(String(c));
    inside(repo, m[1]);
    return m[2] ? { path: m[1], from: +m[2], to: +m[3] } : { path: m[1] };
  });
  if (context.length > limit.context) throw Error("context: " + context.length + " entries, more than the " + limit.context + " that " + writer + " is given to read; leave out what this job does not need, or split it");
  const { cut } = material(repo, context, model);
  const parts = spec.parts === undefined || spec.parts === null ? [] : spec.parts;
  if (!Array.isArray(parts) || parts.length > 6 || parts.some((p) => typeof p !== "string")) throw Error("parts: up to 6 catalog part names, each id{axis=option}@version");
  const partNames = parts.map((p) => {
    try {
      named(catalog(), p);
    } catch (e) {
      throw Error("parts: " + e.message);
    }
    return p;
  });
  if (spec.effort != null && !cleanEffort(spec.effort)) throw Error("effort: one of " + EFFORTS.join(", "));
  return {
    repo,
    goal: text(spec.goal, LIMIT.goal, "goal"),
    spec: text(spec.spec, limit.spec, "spec"),
    files,
    tests: testFiles,
    context,
    // what of the context a model on this Mac will not get, for the designer to hear
    contextCut: cut.length ? cut : null,
    check: spec.check,
    parts: partNames.map(String),
    attempts: Math.max(1, Math.min(LIMIT.attempts, +spec.attempts || 3)),
    candidates: Math.max(1, Math.min(LIMIT.candidates, Math.round(+spec.candidates || +process.env.KURON_DELEGATE_CANDIDATES || 1))),
    model,
    // how deep a Claude writer thinks; none: the default of lib/delegate-claude.js. A model on this Mac does not use it
    effort: cleanEffort(spec.effort),
    parallel: spec.parallel === true,
    // the person let the implementer search the web (lib/web.js)
    web: spec.web === true,
  };
}

const jobPath = (id, name) => {
  if (!/^[0-9a-f]{12}$/.test(id)) throw Error("Unknown job " + id);
  return join(jobsDir(), id, name);
};
export const readJob = (id) => {
  const j = json(jobPath(id, "job.json"), null);
  if (!j) throw Error("Unknown job " + id);
  // until 2026-12-22 a job that passed kept the result of the goal check in the place of its goal (null when there was no
  // such check); what it was for is still in its earlier revision, or in its first event
  if (typeof j.goal !== "string") Object.assign(j, { goalCheck: j.goal, goal: j.revisions?.at(-1)?.goal ?? events(id)[0]?.goal ?? "" });
  return j;
};
const writeJob = (job) => save(jobPath(job.id, "job.json"), job);
// Whoever hosts the jobs (the desktop app) can listen, so a screen follows every step as it happens.
const listeners = new Set();
export const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const event = (job, phase, detail = {}) => {
  const e = { at: new Date().toISOString(), revision: job.revision, phase, ...detail };
  appendFileSync(jobPath(job.id, "events.jsonl"), JSON.stringify(e) + "\n");
  for (const fn of listeners) {
    try {
      fn({ id: job.id, repo: job.repo, ...e });
    } catch {}
  }
};
// What the writer or the check of a job prints while it works goes to the listeners as it comes (phase "sign"), and is not kept.
const live = (job, work) => heard.run((line) => { for (const fn of listeners) try { fn({ id: job.id, repo: job.repo, phase: "sign", line }) } catch {} }, work);
export const events = (id) => (existsSync(jobPath(id, "events.jsonl")) ? readFileSync(jobPath(id, "events.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

export function createJob(spec) {
  const v = validate(spec);
  const id = randomBytes(6).toString("hex");
  const job = { id, revision: 1, state: "queued", created: new Date().toISOString(), ...v, attempt: 0, calls: 0, tokens: { in: 0, out: 0 }, history: [] };
  // The files as they were, so a failed or abandoned change never stays behind.
  const backup = Object.fromEntries([
    ...v.files.map((f) => [f.path, f.mode === "new-file" ? null : readFileSync(join(v.repo, f.path), "utf8")]),
    ...v.tests.map((t) => [t.path, null]),
  ]);
  save(jobPath(id, "backup.json"), backup);
  writeJob(job);
  event(job, "created", { goal: job.goal });
  return job;
}

// A new revision of the specification. A running job notices within a second, stops the local model and the check where they are, and starts again from the files as they were.
export function updateJob(id, patch = {}) {
  const job = readJob(id);
  if (FINAL.has(job.state) && job.state !== "needs-cloud") throw Error("Job " + id + " has ended (" + job.state + ")");
  if (job.revision >= limitsFor(job.model).revisions) throw Error("Job " + id + " has been revised " + (job.revision - 1) + " times, the most Kuron accepts; stop it with delegate_stop and tell the person what still fails");
  const backup = json(jobPath(id, "backup.json"), {});
  const files = patch.files ?? job.files.map((f) => ({ path: f.path, ...(f.mode === "region" ? { replace: f.region } : {}), ...(f.mode === "new-file" ? { create: true } : {}) }));
  const tests = patch.tests ?? job.tests ?? [];
  const context = patch.context ?? (job.context ?? []).map((c) => (c.from != null && c.to != null ? `${c.path}:${c.from}-${c.to}` : c.path));
  const next = validate({ ...job, ...patch, files, tests, context }, backup);
  if (next.repo !== job.repo) throw Error("A job stays in its repository");
  // out of time twice over with the same writer at the same depth: what comes next is the person's to say, not the
  // designer's, or a job that a revision does not make quicker would take the longest limit there is ten times more
  const late = job.history.filter((h) => h.timedOut !== undefined && h.model === next.model && (next.effort == null || h.effort === next.effort));
  if (late.length >= 2) throw Error("Job " + id + " ran past its time limit twice, the last time after " + late.at(-1).timedOut + " s with " + next.model + " at thinking depth " + late.at(-1).effort + ", and would most likely do so again. Ask the person to choose another implementer or another thinking depth for it, or stop the job with delegate_stop and hand its work over in smaller ones");
  // The earlier specifications stay with the job, so a screen can show what each revision changed.
  const revisions = [...(job.revisions ?? []), { revision: job.revision, goal: job.goal, spec: job.spec, note: job.note ?? null }].slice(-10);
  // Extend the backup in two separate loops, so that a test file is never read from disk (it does not exist yet).
  let added = false;
  for (const f of next.files) {
    if (!(f.path in backup)) {
      backup[f.path] = f.mode === "new-file" ? null : readFileSync(join(next.repo, f.path), "utf8");
      added = true;
    }
  }
  for (const t of next.tests) {
    if (!(t.path in backup)) {
      backup[t.path] = null;
      added = true;
    }
  }
  if (added) save(jobPath(id, "backup.json"), backup);
  Object.assign(job, next, { revisions, revision: job.revision + 1, state: job.state === "needs-cloud" ? "queued" : job.state, note: patch.note ?? null, attempt: 0, blocked: null, gap: null });
  writeJob(job);
  event(job, "revised", { note: job.note });
  return job;
}

// ---- what the local model reads ------------------------------------------------------------------------------
export const protocol =
  "You make one change in a software repository. You are given the goal, the specification, the current text of each region or file you may change (files), read-only context (it may hold pages of the stage the person approved, .kuron/stage/*.html: what you build must match their markup, wording, classes and styles), tests the designer wrote (tests, when there are any), verified catalog parts the job uses (parts, when there are any: each with what it does and its answers for sample arguments), and after a failed attempt the output of the check that decides. Follow every rule in the specification, including those no test checks. In JavaScript, Kuron adds each part's verified code to the file named by the part's inFile, as the function the part's function gives: call that function where the job uses the part, and never write it, or another function of that name, yourself. In another language, translate the part's referenceJavaScript so that it gives the same answers. Reply with a JSON object {\"files\":[{\"path\":\"...\",\"content\":\"...\"}]}: one entry for every entry of files, content being the complete new text of that region (or of the whole file, or the new file). Change nothing outside those regions, and never return the designer's tests: they are fixed. Write real code in the language of the file, with no commentary around it. If the job cannot be done from what you were given — something is missing, unclear or contradicts itself — reply {\"blocked\":\"what is missing\"} instead of guessing. A note, when there is one, is what the designer says about this revision. previous with fromEarlierRevision is your last answer under the earlier specification and what the check said of it: the specification has changed since, so follow the new one and keep only what still fits.";

function excerpt(repo, c) {
  const full = join(repo, c.path);
  if (!existsSync(full)) return { path: c.path, missing: true };
  let lines = readFileSync(full, "utf8").split("\n");
  if (c.from) lines = lines.slice(c.from - 1, c.to);
  return { path: c.path, ...(c.from ? { lines: c.from + "-" + c.to } : {}), text: lines.join("\n") };
}
// What a job gives its writer to read. A model on this Mac gets as much as it can take: the rest is cut, with a mark it
// sees, and `cut` says what was, for the designer. A Claude writer never works from a part without anyone knowing: what
// is more than it takes is refused in words, when the job is handed over, or (a file grew since) when it is written.
function material(repo, context, model) {
  const { contextBytes } = limitsFor(model),
    entries = context.map((c) => excerpt(repo, c)),
    size = entries.reduce((n, e) => n + (e.text?.length ?? 0), 0),
    cut = [];
  if (placeOf(model) === "claude-code" && size > contextBytes) throw Error("context: " + size + " characters in all, more than the " + contextBytes + " that " + model + " is given to read; give ranges (\"path:10-80\") or fewer files, or split the job");
  let left = contextBytes;
  for (const e of entries) {
    if (e.text === undefined) continue;
    const room = Math.max(500, left);
    if (e.text.length > room) {
      cut.push(e.path + (e.lines ? ":" + e.lines : "") + ": the first " + room + " of " + e.text.length + " characters");
      e.text = e.text.slice(0, room) + "\n… (cut)";
    }
    left -= e.text.length;
  }
  return { entries, cut };
}
async function partCards(refs, blocks = null) {
  if (!refs.length) return [];
  const { catalog } = await import("./modules/catalog.js");
  const { job, named } = await import("./modules/practice.js");
  const { specialize } = await import("./modules/families.js");
  const { answers } = await import("./modules/proof.js");
  const c = catalog();
  return refs.map((ref) => {
    const { F, choice } = named(c, ref);
    const card = job(F, choice);
    const got = answers(F, choice);
    // A verified reference in JavaScript and its answers: translating a checked part is easier than inventing it.
    const base = { part: card.part, title: card.title, summary: card.summary, params: card.params, returns: card.returns, decisions: card.decisions.map((d) => d.question + " → " + d.chosen + (d.meaning ? " (" + d.meaning + ")" : "")), answers: F.cases.slice(0, 12).map((args, i) => ({ args, result: got[i].value ?? null })) };
    if (blocks) {
      const p = blocks.parts.find((x) => x.ref === ref);
      return { ...base, function: p.fn + "(" + p.params.join(", ") + ")", inFile: blocks.target };
    }
    return { ...base, referenceJavaScript: specialize(F, choice) };
  });
}
export async function packet(job, previous = null) {
  const backup = json(jobPath(job.id, "backup.json"), {});
  return {
    goal: job.goal,
    spec: job.spec,
    ...(job.note ? { note: job.note } : {}),
    files: job.files.map((f) => ({ path: f.path, mode: f.mode, current: f.mode === "region" ? f.region : f.mode === "new-file" ? "" : backup[f.path] })),
    context: material(job.repo, job.context, job.model).entries,
    ...(job.tests && job.tests.length ? { tests: job.tests } : {}),
    parts: await partCards(job.parts, partBlocks(job)),
    check: job.check + ": " + readChecks(job.repo)[job.check].run,
    ...(previous ? { previous } : {}),
  };
}

// The reply is streamed over plain HTTP: fetch gives up when the first byte takes more than five minutes, and a long
// answer from a local model can take longer than that. The job's signal (a revision, a stop) ends it at once; so does
// the per-call limit, with an error that says so.
export async function ollamaWrite(model, p, signal, { temperature = 0, seed = null } = {}) {
  const url = new URL(HOST);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw Error("Delegation runs only against a local Ollama");
  const limit = AbortSignal.timeout(CALL_MS());
  const body = JSON.stringify({
    model,
    stream: true,
    think: false,
    format: { type: "object", properties: { files: { type: "array", items: { type: "object", required: ["path", "content"], properties: { path: { type: "string" }, content: { type: "string" } } } }, blocked: { type: "string" } } },
    messages: [
      { role: "system", content: protocol },
      { role: "user", content: JSON.stringify(p) },
    ],
    options: { temperature, ...(seed !== null ? { seed } : {}), num_ctx: +(process.env.KURON_DELEGATE_CTX || 32768), num_predict: 8192 },
  });
  let content = "",
    last = {},
    failed = null;
  try {
    // Nothing is thrown from inside the stream's handler; an error line is kept and raised once the reply has ended.
    await postLines(new URL("/api/chat", url).href, body, AbortSignal.any([signal ?? new AbortController().signal, limit]), (line) => {
      let part;
      try {
        part = JSON.parse(line);
      } catch {
        return;
      }
      if (part.error) failed = "Ollama: " + part.error;
      content += part.message?.content ?? "";
      last = part;
    });
  } catch (e) {
    if (limit.aborted && !signal?.aborted) throw Error("the local model took longer than " + Math.round(CALL_MS() / 60000) + " minutes");
    throw e;
  }
  if (failed) throw Error(failed);
  const models = last.model ? [last.model] : [];
  if (last.done_reason === "length") {
    return { reply: null, cut: true, tokens: { in: last.prompt_eval_count ?? 0, out: last.eval_count ?? 0 }, models };
  }
  let reply = null;
  try {
    reply = JSON.parse(content);
  } catch {}
  return { reply, tokens: { in: last.prompt_eval_count ?? 0, out: last.eval_count ?? 0 }, models };
}

// ---- a fresh reading of the code against the specification ---------------------------------------------------
// Tests only see the rules somebody wrote a test for. A model that wrote neither the specification nor the code reads
// both, the specification by its line numbers, and lists the rules the code does not follow. It is a second opinion
// for the designer to weigh, never a verdict: Kuron keeps or drops nothing because of it.
export const reviewProtocol =
  "You check code against a specification, reading both fresh: you wrote neither. The specification comes with its line numbers. Go through it line by line, and for every rule it states (a behaviour, an order, a tie-break, an edge case, a limit, an error, a format, a value to return) decide from the code whether the code follows it. Reply with a JSON object {\"gaps\":[{\"line\":<the specification's line number>,\"rule\":\"the rule, in a few words\",\"where\":\"file and function, or missing\",\"why\":\"what the code does instead\"}]}, listing only the rules the code breaks or does not handle, and an empty list when it follows them all. Report no style and no rule the specification does not state.";
const REVIEW_REPLY = { type: "object", required: ["gaps"], properties: { gaps: { type: "array", items: { type: "object", required: ["line", "rule", "why"], properties: { line: { type: "number" }, rule: { type: "string" }, where: { type: "string" }, why: { type: "string" } } } } } };
const numbered = (body, from = 1) => body.split("\n").map((l, i) => String(from + i).padStart(4) + "| " + l).join("\n");
export async function review({ repo, spec, code, model }, { ask = null, signal = null } = {}) {
  const root = typeof repo === "string" && isAbsolute(repo) && existsSync(repo) ? realpathSync(repo) : null;
  if (!root) throw Error("repo: an absolute path to an existing directory");
  const who = model || process.env.KURON_DELEGATE_REVIEWER || "inkling-2-mini",
    limit = limitsFor(who);
  const refs = (list, what) => {
    if (!Array.isArray(list) || !list.length || list.length > limit.context) throw Error(what + ': 1 to ' + limit.context + ' entries, "path" or "path:10-80"');
    return list.map((c) => {
      const m = /^(.*?)(?::(\d+)-(\d+))?$/.exec(String(c));
      const full = inside(root, m[1]);
      if (!existsSync(full)) throw Error(what + ": " + m[1] + " does not exist");
      let lines = readFileSync(full, "utf8").split("\n");
      const from = m[2] ? +m[2] : 1;
      if (m[2]) lines = lines.slice(from - 1, +m[3]);
      return { path: m[1], from, text: lines.join("\n") };
    });
  };
  const specs = refs(spec, "spec"),
    codes = refs(code, "code");
  const size = [...specs, ...codes].reduce((n, x) => n + x.text.length, 0);
  if (size > limit.contextBytes * 2) throw Error("spec and code come to " + Math.round(size / 1000) + " thousand characters, more than one reading takes (" + (limit.contextBytes * 2) / 1000 + "); give ranges or fewer files");
  const user = specs.map((s) => "SPECIFICATION " + s.path + "\n" + numbered(s.text, s.from)).join("\n\n") + "\n\n" + codes.map((c) => "CODE " + c.path + (c.from > 1 ? " (from line " + c.from + ")" : "") + "\n" + c.text).join("\n\n");
  const started = Date.now();
  const { chat } = ask ? { chat: ask } : await import("./llm.js");
  const think = process.env.KURON_DELEGATE_REVIEW_THINK;
  const r = await chat({ model: who, system: reviewProtocol, user, schema: REVIEW_REPLY, temperature: 0, timeoutMs: CALL_MS(), ...(think ? { think } : {}), ...(signal ? { signal } : {}) });
  const gaps = (Array.isArray(r?.value?.gaps) ? r.value.gaps : []).slice(0, 30).map((g) => ({ line: g.line, rule: String(g.rule ?? "").slice(0, 200), ...(g.where ? { where: String(g.where).slice(0, 120) } : {}), why: String(g.why ?? "").slice(0, 300) }));
  return { model: who, seconds: Math.round((Date.now() - started) / 1000), gaps };
}

// ---- running a check -------------------------------------------------------------------------------------------
// Which line of a check's output tells what went wrong first. FAILED: a test marked as failed, or an error with its
// message; a count of them all at the end (eslint's "✖ 1 problem (1 error, 0 warnings)") is none. MAYBE: a line with a
// word for it, taken only when no line is plainly a failure. PASSED: a test that passed or is only named, whatever it is
// called ("ok 3 - rejects errors"); the output of a passing test comes before the failure.
const FAILED = /^\s*(not ok\b|[✖✗✘✕×](?! \d+ problems? \())|\bFAIL(ED|URE)?\b|([Ee]rror|ERROR|[Ee]xception)( ?\[\w+\])?:|^Traceback/;
const MAYBE = /error|fail|assert|exception|traceback/i;
const PASSED = /^\s*(ok\b|[✔✓√]|PASS\b|# Subtest\b)/;
// The most characters of one check's output that are kept: a program that prints without end must not fill the disk.
const LOG_MOST = 50_000_000;
// A check's output, read as it comes: all of it goes to the file `log` (when one is given), its last `tail` characters
// are for the writer, and the first failure is looked for in the whole of it, not in what is left of it at the end.
function readOutput({ log, tail }) {
  let file = null,
    kept = 0,
    beyond = 0,
    end = "",
    line = "",
    last = "",
    failed = null,
    maybe = null;
  // a log that cannot be written (a full disk) does not change what the check says
  const write = (s) => {
    try {
      if (file !== null) writeSync(file, s);
    } catch {
      closeSync(file);
      file = null;
    }
  };
  try {
    if (log) file = openSync(log, "w");
  } catch {}
  const see = (l) => {
    if (l.trim()) last = l;
    if (failed !== null || PASSED.test(l)) return;
    if (FAILED.test(l)) failed = l;
    else if (maybe === null && MAYBE.test(l)) maybe = l;
  };
  return {
    take(s) {
      end = (end + s).slice(-tail);
      if (kept < LOG_MOST) write(s);
      else beyond += s.length;
      kept += s.length;
      const lines = (line + s).split("\n");
      line = lines.pop().slice(0, 10_000);
      lines.forEach(see);
    },
    done() {
      see(line);
      if (beyond) write("\n[kuron] " + beyond + " more characters came after this and are not kept; the end of them:\n" + end);
      if (file !== null) closeSync(file);
      return { output: end, firstError: (failed ?? maybe ?? last).trim().slice(0, 200) };
    },
  };
}
export function runCheck(repo, check, signal, tests = [], { log = null, tail = LIMIT.tail } = {}) {
  return new Promise((done) => {
    const started = Date.now();
    const quoted = tests.map((t) => "'" + t.replace(/'/g, "'\\''") + "'").join(" ");
    const run = check.run.includes("{tests}") ? check.run.split("{tests}").join(quoted) : check.run;
    const child = spawn("/bin/sh", ["-c", run], { cwd: repo, detached: true, env: { ...process.env, KURON_DELEGATE: "1" } });
    const out = readOutput({ log, tail });
    const hear = heard.getStore();
    for (const s of [child.stdout, child.stderr]) s.setEncoding("utf8").on("data", (d) => (hear?.({ type: "piece" }), out.take(d))); // a character can arrive in two halves
    const kill = () => {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {}
    };
    const timer = setTimeout(() => (out.take("\n[kuron] the check ran past " + check.timeoutSec + " s and was stopped"), kill()), check.timeoutSec * 1000);
    signal?.addEventListener("abort", kill, { once: true });
    child.on("close", (code, sig) => {
      clearTimeout(timer);
      done({ exit: code ?? (sig ? 128 : 1), seconds: Math.round((Date.now() - started) / 100) / 10, ...out.done() });
    });
  });
}

// ---- the loop ----------------------------------------------------------------------------------------------------
const current = (job, path) => (existsSync(join(job.repo, path)) ? readFileSync(join(job.repo, path), "utf8") : null);
// What Kuron last wrote into the files, kept on disk so any process can tell its own writing from somebody else's.
const readWritten = (job) => json(jobPath(job.id, "written.json"), {});
const saveWritten = (job, written) => save(jobPath(job.id, "written.json"), written);
// Put the files back — but only those that still hold what Kuron wrote. A file somebody edited in the meantime is
// left alone and reported, never overwritten.
function restore(job, backup, written = readWritten(job)) {
  const foreign = [];
  for (const [path, was] of Object.entries(backup)) {
    const now = current(job, path);
    if (now === was) continue;
    if (path in written && now !== written[path]) {
      foreign.push(path);
      continue;
    }
    if (!(path in written) && now !== was) {
      foreign.push(path);
      continue;
    }
    if (was === null) rmSync(join(job.repo, path), { force: true });
    else writeFileSync(join(job.repo, path), was);
  }
  saveWritten(job, Object.fromEntries(Object.entries(written).filter(([p]) => foreign.includes(p))));
  return foreign;
}
export function partBlocks(job) {
  if (!job.parts || job.parts.length === 0) return null;
  const jsFiles = (job.files ?? []).filter((f) => /\.(js|mjs|cjs|jsx|ts|tsx)$/.test(f.path));
  if (jsFiles.length === 0) return null;
  const target = jsFiles[0].path;
  const used = new Set();
  const parts = [];
  for (const name of job.parts) {
    const { F, choice } = named(catalog(), name);
    const pieces = F.id.split(/[.-]/);
    let fn = pieces[0] + pieces.slice(1).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
    fn = fn.replace(/[^A-Za-z0-9_$]/g, "");
    const base = fn;
    let n = 2;
    while (used.has(fn)) {
      fn = base + n++;
    }
    used.add(fn);
    const params = F.params.map((p) => p.name);
    const block = "// kuron part " + name + " \u2014 verified by Kuron, do not edit\n" + "function " + fn + "(" + params.join(", ") + ") {\n  return " + specialize(F, choice) + ";\n}\n" + "// end of kuron part " + name + "\n";
    parts.push({ ref: name, fn, params, block });
  }
  return { target, parts };
}

function apply(job, backup, reply) {
  const problems = [],
    written = {};
  for (const f of job.files) {
    const got = (reply.files ?? []).find((x) => x.path === f.path);
    if (!got || typeof got.content !== "string") problems.push("no content was given for " + f.path);
  }
  if (problems.length) return { problems, written };
  for (const f of job.files) {
    const got = reply.files.find((x) => x.path === f.path);
    let next = got.content;
    if (f.mode === "region") {
      const was = backup[f.path];
      const at = was.indexOf(f.region);
      // A region that ended a line keeps its line break, even when the reply leaves it off.
      const content = f.region.endsWith("\n") && !got.content.endsWith("\n") ? got.content + "\n" : got.content;
      next = was.slice(0, at) + content + was.slice(at + f.region.length);
    }
    written[f.path] = next;
  }
  const blocks = partBlocks(job);
  if (blocks) {
    for (const p of blocks.parts) {
      if (!written[blocks.target].includes("// kuron part " + p.ref + " \u2014")) {
        let text = written[blocks.target];
        if (!text.endsWith("\n")) text += "\n";
        text += "\n" + p.block;
        written[blocks.target] = text;
      }
    }
  }
  for (const t of job.tests ?? []) {
    written[t.path] = t.content;
  }
  // Recorded before the files are touched, so even a crash in between leaves a way back.
  saveWritten(job, written);
  for (const [path, next] of Object.entries(written)) {
    mkdirSync(dirname(join(job.repo, path)), { recursive: true });
    writeFileSync(join(job.repo, path), next);
  }
  return { problems, written };
}
// Somebody else changed a file the job owns: stop rather than write over it.
function untouched(job, backup) {
  return Object.entries(backup).every(([path, was]) => {
    const full = join(job.repo, path);
    return was === null ? !existsSync(full) : existsSync(full) && readFileSync(full, "utf8") === was;
  });
}
// The lock files of one repository: one per running job, in .kuron/delegate-locks/<id>.json.
const lockDir = (job) => join(job.repo, ".kuron", "delegate-locks");
const writes = (job) => [...job.files.map((f) => f.path), ...(job.tests ?? []).map((t) => t.path)];
function holders(job) {
  const dir = lockDir(job);
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    const path = join(dir, name);
    let h;
    try {
      h = JSON.parse(readFileSync(path, "utf8"));
    } catch (e) {
      continue;
    }
    if (h.job === job.id) continue;
    if (!alive(h.pid)) {
      rmSync(path, { force: true });
      continue;
    }
    out.push(h);
  }
  return out;
}
function lockRepo(job) {
  const mine = writes(job);
  const others = holders(job);
  if (job.parallel === true) {
    if (others.some((h) => h.parallel !== true || (h.files ?? []).some((p) => mine.includes(p)))) return false;
  } else {
    for (const other of jobs(200)) {
      if (other.repo !== job.repo) continue;
      if (other.id === job.id) continue;
      if (!(other.created < job.created)) continue;
      const oj = readJob(other.id);
      if (!oj) continue;
      if (oj.state === "needs-cloud") {
        if (typeof oj.gap?.at === "string" && job.created < oj.gap.at) return false;
        continue;
      }
      if (oj.state !== "queued") continue;
      if (!oj.pid) continue;
      if (!alive(oj.pid)) continue;
      return false;
    }
    if (others.length > 0) return false;
  }
  save(join(lockDir(job), job.id + ".json"), { pid: process.pid, job: job.id, parallel: job.parallel === true, files: mine });
  return true;
}
const unlockRepo = (job) => rmSync(join(lockDir(job), job.id + ".json"), { force: true });

// The runner owns a few fields of the job; the specification and revision belong to whoever revises it, and a stop
// request always wins. Every write merges with what is on disk.
const RUNNER = ["state", "attempt", "calls", "tokens", "cost", "models", "other", "history", "lastCheck", "gap", "files_changed", "pid", "goalCheck", "carried"];
// The models that wrote a job, over all its answers, and those of them that are not the one it was given to. With the web
// allowed, a name beside the writer's own may be the small model that reads pages for it, which answers nothing.
function keepModels(runner, job, models = []) {
  const add = (list, more) => [...new Set([...(list ?? []), ...more])], other = otherModels(job.model, models);
  runner.models = add(runner.models, models);
  runner.other = add(runner.other, job.web && other.length < models.length ? [] : other);
}
// The person's goal check (allowCheck with goal), run after a job passes, on the repository as it now is. The job's own
// check says this piece works; this one says how far the whole work is, in the person's terms.
// When the person also named what they asked for (allow --goal --spec SPEC.md) and the goal check passes, a fresh
// reading of the code changed by the repository's passed jobs against that document goes with it (review above).
async function goalState(job) {
  const checks = readChecks(job.repo);
  const name = Object.keys(checks).find((n) => checks[n].goal);
  if (!name) return null;
  let passing = true,
    out = {};
  if (name !== job.check || (job.tests ?? []).length) {
    const r = await runCheck(job.repo, checks[name], null, [], { log: jobPath(job.id, "check-goal.log") });
    passing = r.exit === 0;
    if (!passing) out = { firstError: r.firstError, tail: r.output.slice(-800) };
  }
  const spec = checks[name].spec;
  if (passing && Array.isArray(spec) && spec.length) {
    const reader = process.env.KURON_DELEGATE_REVIEWER || job.model;
    const code = [...new Set([...jobs(200).filter((j) => j.repo === job.repo && j.state === "passed").flatMap((j) => readJob(j.id).files.map((f) => f.path)), ...job.files.map((f) => f.path)])].filter((p) => existsSync(join(job.repo, p))).slice(0, limitsFor(reader).context);
    try {
      out.review = await review({ repo: job.repo, spec, code, model: reader });
    } catch (e) {
      out.review = { error: String(e.message || e).slice(0, 300) };
    }
  }
  return { check: name, passing, ...out };
}
function persist(id, mine) {
  const disk = readJob(id);
  const merged = { ...disk, ...Object.fromEntries(RUNNER.filter((k) => k in mine).map((k) => [k, mine[k]])) };
  if (disk.state === "stopped") merged.state = "stopped";
  writeJob(merged);
  return merged;
}
const abortError = () => Object.assign(Error("revised"), { name: "AbortError" });
// A claude-* model writes through Claude Code on this computer's own login (lib/delegate-claude.js), with the
// protocol above as its system prompt; that file is loaded only when such a job runs.
async function claudeWriter(model, p, signal, { web = false, effort = null } = {}) {
  const { claudeWrite } = await import("./delegate-claude.js");
  return claudeWrite(model, p, signal, { system: protocol, web, ...(effort ? { effort } : {}) });
}
// Who writes a job: the write given to runJob (tests), else claudeWriter for a Claude model, else the local Ollama model
// (ollamaWrite). A name that runs elsewhere has no writer, and is not tried on Ollama.
const writerFor = (model, write) => {
  if (write) return write;
  if (!usable("implementer", model)) throw Error(noWriter(model));
  return placeOf(model) === "claude-code" ? claudeWriter : ollamaWrite;
};

// Runs a job to its end. `write` replaces the writer (tests); without it the job's model picks one (writerFor). The job is re-read from disk every
// `poll` ms while the model or the check runs, so a new revision or a stop from any process interrupts the work.
export async function runJob(id, { write = null, poll = 1000 } = {}) {
  const backup = json(jobPath(id, "backup.json"), {});
  const runner = { ...readJob(id), state: "queued", pid: process.pid };
  persist(id, runner);
  while (!lockRepo(runner)) {
    await new Promise((r) => setTimeout(r, 2000));
    if (FINAL.has(readJob(id).state)) return readJob(id);
  }
  const end = (state, gap = null, extra = {}) => {
    const gapWithAt = gap ? { ...gap, at: new Date().toISOString() } : null;
    const j = persist(id, { ...runner, state, gap: gapWithAt, ...extra });
    event(j, j.state, gapWithAt ?? {});
    return j;
  };
  // The last failed answer and what the check said of it outlive a revision: the writer of the next revision sees what
  // it tried before, instead of starting blind. Kept in the job, since a job answered after needs-cloud runs again in
  // a new runJob.
  let carried = runner.carried ?? null;
  try {
    for (;;) {
      const job = readJob(id);
      if (job.state === "stopped") return job;
      const revision = job.revision;
      let previous = carried ? { ...carried, fromEarlierRevision: true } : null,
        result = null;
      attempts: for (runner.attempt = 1; runner.attempt <= job.attempts; runner.attempt++) {
        if (readJob(id).revision !== revision || readJob(id).state === "stopped") {
          result = { kind: "revised" };
          break;
        }
        if (!untouched(job, backup)) return end("stopped", { reason: "a file this job owns was changed outside the job; nothing was written over it" });
        runner.state = "running";
        persist(id, runner);
        const ctl = new AbortController();
        const watch = setInterval(() => {
          const now = json(jobPath(id, "job.json"), null);
          if (!now || now.revision !== revision || now.state === "stopped") ctl.abort();
        }, poll);
        // The first attempt asks once, as plainly as it can (temperature 0). A later attempt may draw several
        // answers to the same failure (candidates); every draw after the first is drawn with some randomness, so
        // the draws differ, and the first that passes the check is kept.
        const draws = runner.attempt === 1 ? 1 : job.candidates ?? 1;
        const failed = previous;
        try {
         for (let draw = 1; draw <= draws; draw++) {
          const pick = draw === 1 ? { temperature: 0 } : { temperature: DRAW_TEMPERATURE(), seed: runner.attempt * 100 + draw };
          event(job, "writing", { attempt: runner.attempt, ...(draws > 1 ? { draw } : {}) });
          const sent = await packet(job, failed);
          // the web, when the person allowed it: a Claude model searches by itself while it writes; a local model
          // looks up what it needs first (once per revision), and its notes go with the job
          if (job.web && !write && placeOf(job.model) === "ollama") {
            const kept = json(jobPath(id, "research.json"), null);
            let notes = kept?.revision === revision ? kept.notes : null;
            if (notes === null) {
              event(job, "researching", { attempt: runner.attempt });
              const { localResearch } = await import("./web.js");
              notes = await localResearch(job.model, sent, ctl.signal).catch((e) => (e.name === "AbortError" || ctl.signal.aborted ? Promise.reject(e) : ""));
              save(jobPath(id, "research.json"), { revision, notes });
            }
            if (notes) sent.research = "Notes looked up on the web for this job before you write (use them where they apply):\n" + notes;
          }
          let got;
          try {
            got = await live(job, () => writerFor(job.model, write)(job.model, sent, ctl.signal, { web: !!job.web, effort: job.effort ?? null, ...pick }));
          } catch (e) {
            if (e.name === "AbortError" || ctl.signal.aborted) throw e;
            // The model did not answer at all (too slow, or not reachable). Asking it the same again would not
            // help: the cloud model hears it, with the size of what was sent, so it can hand over less. A Claude writer
            // past its time limit was still thinking, which says nothing about the size of the job.
            if (e.timedOut) runner.history = [...runner.history, { revision, attempt: runner.attempt, timedOut: Math.round(e.timedOut / 1000), model: job.model, effort: e.effort }];
            result = e.timedOut ? { kind: "timeout", seconds: Math.round(e.timedOut / 1000), effort: e.effort } : { kind: "unanswered", reason: String(e.message || e).slice(0, 300), size: JSON.stringify(sent).length };
            break attempts;
          }
          runner.calls++;
          runner.tokens = { in: runner.tokens.in + got.tokens.in, out: runner.tokens.out + got.tokens.out };
          runner.cost = (runner.cost ?? 0) + (Number(got.cost) || 0);
          keepModels(runner, job, got.models);
          if (ctl.signal.aborted) throw abortError();
          if (got.cut) {
            // one of several draws ran out of room: the others may still fit
            if (draw < draws) continue;
            result = { kind: "cut", out: got.tokens.out };
            break attempts;
          }
          if (got.reply?.blocked) {
            result = { kind: "blocked", reason: String(got.reply.blocked).slice(0, 600) };
            break attempts;
          }
          const { problems } = got.reply ? apply(job, backup, got.reply) : { problems: ["the reply was not the JSON object that was asked for"] };
          if (problems.length) {
            previous = { problems };
            runner.history = [...runner.history, { revision, attempt: runner.attempt, ...(draws > 1 ? { draw } : {}), problems }];
            event(job, "unusable", { attempt: runner.attempt, problems });
            continue;
          }
          event(job, "checking", { attempt: runner.attempt });
          // all that the check says stays with the job, also when it passes: check-<revision>-<attempt>.log
          const log = "check-" + [revision, runner.attempt, ...(draws > 1 ? [draw] : [])].join("-") + ".log";
          const check = await live(job, () => runCheck(job.repo, readChecks(job.repo)[job.check], ctl.signal, (job.tests ?? []).map((t) => t.path), { log: jobPath(id, log), tail: limitsFor(job.model).tail }));
          if (ctl.signal.aborted) throw abortError();
          runner.lastCheck = { exit: check.exit, seconds: check.seconds, firstError: check.exit ? check.firstError : null, tail: check.exit ? check.output.slice(-1500) : null };
          runner.history = [...runner.history, { revision, attempt: runner.attempt, ...(draws > 1 ? { draw } : {}), exit: check.exit, firstError: runner.lastCheck.firstError, log }];
          if (check.exit === 0) {
            result = { kind: "passed" };
            break attempts;
          }
          event(job, "check-failed", { attempt: runner.attempt, exit: check.exit, firstError: runner.lastCheck.firstError });
          previous = carried = runner.carried = { files: got.reply.files, check: { exit: check.exit, output: check.output } };
          const foreign = restore(job, backup);
          if (foreign.length) return end("stopped", { reason: "changed outside the job while it ran, left as they are: " + foreign.join(", ") });
         }
        } catch (e) {
          if (e.name !== "AbortError") throw e;
          result = { kind: "revised" };
          break;
        } finally {
          clearInterval(watch);
        }
      }
      if (result?.kind === "revised") {
        const foreign = restore(job, backup);
        if (foreign.length) return end("stopped", { reason: "changed outside the job while it ran, left as they are: " + foreign.join(", ") });
        if (readJob(id).state === "stopped") return end("stopped", { reason: "stopped on request; the files were put back" });
        event(readJob(id), "restarted");
        continue;
      }
      if (result?.kind === "passed") {
        saveWritten(job, readWritten(job));
        return end("passed", null, { files_changed: diffStat(job, backup), goalCheck: await goalState(job) });
      }
      // Blocked, or the check still fails: the files go back as they were and the job waits for the cloud model.
      restore(job, backup);
      runner.attempt = Math.min(runner.attempt, job.attempts);
      return end(
        "needs-cloud",
        result?.kind === "cut"
          ? { reason: "the local model's reply reached its output limit (" + result.out + " tokens) before it was complete; split the job into smaller ones (one file and about 300 lines of new code each) or give smaller regions" }
          : result?.kind === "blocked"
            ? { reason: "the local model says: " + result.reason }
            : result?.kind === "timeout"
              ? { reason: "the implementer " + job.model + " ran past its time limit: more than " + result.seconds + " s at thinking depth " + result.effort + ". It was still at work, so this does not mean the job is too large; but as it is, it may well take as long again. Ask the person whether to choose another thinking depth or another implementer (in the app, under Settings; delegate_update then hands the job over again with what is set there)" }
            : result?.kind === "unanswered"
              ? { reason: "the local model did not answer (" + result.reason + "). What it was sent came to about " + Math.round(result.size / 1000) + " thousand characters; smaller regions, a shorter spec or less context make it faster, or split the work into smaller jobs" }
              : { reason: "the check still fails after " + job.attempts + " attempts; the end of its last output:\n" + (runner.lastCheck?.tail ?? ""), lastError: runner.lastCheck?.firstError ?? null, attempts: runner.history.filter((h) => h.revision === revision).map((h) => h.firstError ?? (h.problems ?? []).join("; ")) },
      );
    }
  } catch (e) {
    restore(readJob(id), backup);
    return end("failed", { reason: String(e.message || e).slice(0, 600) });
  } finally {
    unlockRepo(runner);
  }
}

// ---- what the cloud model reads ----------------------------------------------------------------------------------
function diffStat(job, backup) {
  return job.files.map((f) => {
    const was = (backup[f.path] ?? "").split("\n"),
      now = existsSync(join(job.repo, f.path)) ? readFileSync(join(job.repo, f.path), "utf8").split("\n") : [];
    const a = new Set(was),
      b = new Set(now);
    return { path: f.path, added: now.filter((l) => !a.has(l)).length, removed: was.filter((l) => !b.has(l)).length };
  });
}
function goalSays(g) {
  if (!g.passing) return { ...g, says: "this job passed, but the person's goal check does not pass yet: the whole work is not done" };
  const gaps = g.review?.gaps ?? [];
  if (g.review?.error) return { check: g.check, passing: true, review: g.review, says: "the person's goal check passes; the fresh reading of their document could not run" };
  if (!g.review) return { check: g.check, passing: true, says: "the person's goal check passes: the whole work is done unless something they asked for is not yet covered by it" };
  if (!gaps.length) return { check: g.check, passing: true, review: g.review, says: "the person's goal check passes, and a fresh reading of their document against the code found no rule left out" };
  return { check: g.check, passing: true, review: g.review, says: "the person's goal check passes, but a fresh reading of their document found " + gaps.length + " rule(s) the code may not follow (gaps, by the document's line). It can be wrong: read each line yourself, and for each real one start a job that cites the line and gives a test for it" };
}
export function status(id) {
  const j = readJob(id);
  return {
    id: j.id,
    state: j.state,
    revision: j.revision,
    goal: j.goal,
    check: j.check,
    attempt: j.attempt + "/" + j.attempts,
    ...(j.state === "passed" ? { changed: j.files_changed } : {}),
    ...(j.state === "passed" && j.goalCheck ? { goalCheck: goalSays(j.goalCheck) } : {}),
    ...(j.lastCheck && j.state !== "passed" ? { lastCheck: j.lastCheck } : {}),
    ...(j.gap ? { needs: j.gap } : {}),
    // a model on this Mac reads only so much: what of the context it does not get
    ...(j.contextCut ? { contextCut: j.contextCut } : {}),
    ...(j.stoppedBy ? { stoppedBy: j.stoppedBy } : {}),
    // who wrote it: the model it was given to, how deep that one was to think (Claude models only), the models that
    // answered, and those of them that are not the one asked for (other)
    local: { model: j.model, ...(j.effort && placeOf(j.model) === "claude-code" ? { effort: j.effort } : {}), ...(j.models?.length ? { models: j.models } : {}), ...(j.other?.length ? { other: j.other } : {}), calls: j.calls, tokens: j.tokens, cost: j.cost ?? 0 },
    ...(FINAL.has(j.state) ? {} : { running: j.pid ? alive(j.pid) : false }),
  };
}
export async function waitFor(id, seconds = 120) {
  const until = Date.now() + Math.min(600, Math.max(1, seconds)) * 1000;
  while (Date.now() < until) {
    if (FINAL.has(readJob(id).state)) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return status(id);
}
// The change itself, for when the cloud model or a person wants to review it.
// The last run of a job's check as it was printed, kept whole beside the job: what "passed" rests on. most: characters,
// from the end.
export function checkLog(id, most = 60000) {
  const j = readJob(id), h = (j.history || []).findLast((x) => x.log);
  if (!h) return null;
  let said = "";
  try { said = readFileSync(jobPath(id, basename(h.log)), "utf8") } catch { return null }
  return { check: j.check, run: readChecks(j.repo)[j.check]?.run ?? null, revision: h.revision, attempt: h.attempt, exit: h.exit ?? null, cut: Math.max(0, said.length - most), text: said.slice(-most) };
}
export function diff(id) {
  const j = readJob(id);
  const backup = json(jobPath(id, "backup.json"), {});
  return j.files
    .map((f) => {
      const was = join(jobsDir(), id, "was-" + f.path.replace(/[^a-zA-Z0-9.-]/g, "_"));
      writeFileSync(was, backup[f.path] ?? "");
      const now = join(j.repo, f.path);
      try {
        execFileSync("diff", ["-u", "--label", "a/" + f.path, "--label", "b/" + f.path, was, existsSync(now) ? now : "/dev/null"], { encoding: "utf8", maxBuffer: 1 << 26 });
        return "";
      } catch (e) {
        return e.stdout || "";
      }
    })
    .join("");
}
export function undo(id) {
  const j = readJob(id);
  if (j.state !== "passed") throw Error("Only a passed change stays in the files; this job is " + j.state);
  const foreign = restore(j, json(jobPath(id, "backup.json"), {}));
  if (foreign.length) throw Error("Edited since the job passed, so left as they are: " + foreign.join(", "));
  j.state = "undone";
  writeJob(j);
  event(j, "undone");
  return status(id);
}
// by: who asked, when the host knows ("person", "designer"); it stays with the job.
export function stop(id, by = null) {
  const j = readJob(id);
  if (j.state === "passed" || j.state === "failed" || j.state === "stopped" || j.state === "undone") return status(id);
  j.state = "stopped";
  if (by) j.stoppedBy = by;
  writeJob(j);
  event(j, "stopped", { by: "request" });
  return status(id);
}
export function jobs(limit = 20) {
  if (!existsSync(jobsDir())) return [];
  return readdirSync(jobsDir())
    .filter((d) => /^[0-9a-f]{12}$/.test(d) && existsSync(join(jobsDir(), d, "job.json")))
    .map((d) => readJob(d))
    .sort((a, b) => (a.created < b.created ? 1 : -1))
    .slice(0, limit)
    .map((j) => ({ id: j.id, state: j.state, goal: j.goal, repo: j.repo, created: j.created }));
}

// A job left running by a process that is gone: put the files back and say so.
export function recover() {
  for (const { id } of jobs(200)) {
    const j = readJob(id);
    if ((j.state === "running" || j.state === "queued") && j.pid && !alive(j.pid)) {
      restore(j, json(jobPath(id, "backup.json"), {}));
      j.state = "stopped";
      j.gap = { reason: "the process running this job ended; the files were put back" };
      writeJob(j);
      event(j, "stopped", j.gap);
      unlockRepo(j);
    }
  }
}

// ---- keeping a designer on the goal (a Claude Code Stop hook) ------------------------------------------------------
// A designer that ends its turn while the person's goal check still fails is sent back to work, with what the check
// says, a few times at most (--max, default 5): a small designer can lose its aim in long thinking and simply stop.
// Install as a Stop hook: {"type":"command","command":"node <kuron>/bin/kuron.js delegate goal-hook"}. With no goal
// check in the folder, or once the check passes, it lets the turn end.
export async function goalHook(args = [], { input = null } = {}) {
  const i = args.indexOf("--max");
  const max = Math.max(1, +(i >= 0 ? args[i + 1] : 5) || 5);
  let hook = input;
  if (!hook) {
    try {
      hook = JSON.parse(readFileSync(0, "utf8") || "{}");
    } catch {
      hook = {};
    }
  }
  const repo = hook.cwd && existsSync(hook.cwd) ? realpathSync(hook.cwd) : process.cwd();
  const checks = readChecks(repo);
  const name = Object.keys(checks).find((n) => checks[n].goal);
  if (!name) return null;
  const countFile = join(delegateDir(), "goal-hook", String(hook.session_id || "session").replace(/[^A-Za-z0-9_-]/g, "_") + ".json");
  const count = json(countFile, { blocks: 0 });
  if (count.blocks >= max) return null;
  const busy = jobs(200).filter((j) => j.repo === repo && (j.state === "queued" || j.state === "running") && readJob(j.id).pid && alive(readJob(j.id).pid));
  const waiting = jobs(200).filter((j) => j.repo === repo && j.state === "needs-cloud");
  let reason;
  if (busy.length) reason = "Jobs are still running (" + busy.map((j) => j.id).join(", ") + "): wait for them with delegate_wait before you end.";
  else {
    const r = await runCheck(repo, checks[name]);
    if (r.exit === 0) return null;
    reason =
      "The person's goal check `" + name + "` does not pass yet, so the work is not done. Its first error: " + r.firstError + "\nThe end of its output:\n" + r.output.slice(-1200) +
      (waiting.length ? "\nJobs waiting for you (needs-cloud): " + waiting.map((j) => j.id + " " + j.goal).join("; ") + " — answer them with delegate_update or stop them." : "") +
      "\nKeep going: hand what is missing to the writer with delegate_start, one job at a time, rather than working it all out in your head.";
  }
  count.blocks++;
  save(countFile, count);
  const out = { decision: "block", reason: reason + " (" + count.blocks + "/" + max + ")" };
  if (!input) console.log(JSON.stringify(out));
  return out;
}

// ---- the command line ------------------------------------------------------------------------------------------
const usage = `kuron delegate — hand one implementation in a real repository to the local model; Kuron checks it

  kuron delegate allow <repo> <name> "<command>" [--timeout 300] [--goal [--spec SPEC.md ...]]
  kuron delegate disallow <repo> <name>
                                                                  a person allows a check (the only way to add one);
                                                                  --goal: the check that says the whole work is done;
                                                                  --spec: what was asked for, read against the code
                                                                  once the goal check passes
  kuron delegate checks <repo>                                    the checks allowed there
  kuron delegate start <job.json>                                 {repo, goal, spec, files, context?, check, parts?, attempts?, model?}
                                                                  prints the id, runs the job here, then prints its status
  kuron delegate status <id> | wait <id> [seconds] | diff <id> | undo <id> | stop <id> | list
  kuron delegate update <id> <patch.json>                         a new revision; a running job restarts on it
  kuron delegate mcp                                              the delegate tools for an MCP client (also in \`kuron modules mcp\`)
  kuron delegate goal-hook [--max 5]                              a Claude Code Stop hook: sends the designer back to work
                                                                  while the goal check fails (a few times at most)`;
export async function delegateCLI(args) {
  const [cmd, ...rest] = args;
  const print = (v) => console.log(typeof v === "string" ? v : JSON.stringify(v, null, 2));
  if (cmd === "allow" && rest.length >= 3) {
    const t = rest.indexOf("--timeout");
    const timeout = t >= 0 ? +rest[t + 1] : 300;
    const specs = rest.flatMap((a, i) => (a === "--spec" && rest[i + 1] ? [rest[i + 1]] : []));
    return print(allowCheck(realpathSync(rest[0]), rest[1], rest[2], timeout, { goal: rest.includes("--goal"), spec: specs }));
  }
  if (cmd === "checks" && rest[0]) return print(readChecks(realpathSync(rest[0])));
  if (cmd === "disallow" && rest[1]) return dropCheck(realpathSync(rest[0]), rest[1]), print(readChecks(realpathSync(rest[0])));
  if (cmd === "start" && rest[0]) {
    recover();
    const job = createJob(JSON.parse(readFileSync(rest[0], "utf8")));
    // The job runs in this process until it ends; the id comes first so another shell can follow, revise or stop it.
    print({ id: job.id });
    await runJob(job.id);
    return print(status(job.id));
  }
  if (cmd === "status" && rest[0]) return print(status(rest[0]));
  if (cmd === "wait" && rest[0]) return print(await waitFor(rest[0], +(rest[1] ?? 600)));
  if (cmd === "diff" && rest[0]) return print(diff(rest[0]) || "(no change)");
  if (cmd === "undo" && rest[0]) return print(undo(rest[0]));
  if (cmd === "stop" && rest[0]) return print(stop(rest[0]));
  if (cmd === "update" && rest[1]) return print(status(updateJob(rest[0], JSON.parse(readFileSync(rest[1], "utf8"))).id));
  if (cmd === "list") return print(jobs());
  if (cmd === "goal-hook") return goalHook(rest);
  if (cmd === "mcp") {
    recover();
    const { serveMcp } = await import("./mcp.js");
    return serveMcp({ name: "kuron-delegate", tools: DELEGATE_TOOLS, call: callDelegate });
  }
  console.log(usage);
}

// ---- tools for a cloud model (MCP) -------------------------------------------------------------------------------
const reply = (o) => ({ content: [{ type: "text", text: typeof o === "string" ? o : JSON.stringify(o) }] });
const running = new Map();
export function start(spec, options = {}) {
  const job = createJob(spec);
  running.set(job.id, runJob(job.id, options).finally(() => running.delete(job.id)));
  return status(job.id);
}
// A job answered by a new revision after it stopped for the cloud model runs again in this process.
export function resume(id, options = {}) {
  if (!running.has(id) && readJob(id).state === "queued") running.set(id, runJob(id, options).finally(() => running.delete(id)));
  return status(id);
}
export const isRunning = (id) => running.has(id);
export const DELEGATE_TOOLS = [
  {
    name: "delegate_checks",
    description: "The checks a person allowed for a repository (name and command). A delegated job must name one of them; models cannot add checks.",
    input: { type: "object", properties: { repo: { type: "string", description: "absolute path" } }, required: ["repo"] },
    run: (a) => reply(readChecks(realpathSync(a.repo))),
  },
  {
    name: "delegate_start",
    description:
      'Hand one implementation to the local model through Kuron instead of writing it yourself. Give the goal; the catalog parts the job uses (parts: id{axis=option}@version, up to 6; in JavaScript, Kuron adds their verified code to the first JavaScript file of the job as functions that the local model calls, and in another language the local model translates it, so name each part and say how its result is used instead of restating its rules); a specification in English (every other rule this job must satisfy, one line each, never only "as the spec says"; the decisions that the tests and the code do not already show; never restate code); the files that may change — each {path, lines?: "120-160", the lines to rewrite as Read numbers them (preferred), replace?: the exact existing text of the region, create?: true for a new file}; read-only context ("path" or "path:10-80", such as the test that checks it); and the name of a check from delegate_checks. Optional tests: [{path, content}], short test files you write for the rules the existing tests do not check; Kuron writes them as given, the local model reads them and never changes them, and a check whose command holds {tests} runs exactly these files. Give the smallest ranges that must change. When one check covers the whole change and it fits in one reply of the local model (about 300 lines), make it one job with all its files and ranges. Split larger work into jobs of one file each, in the order they build on each other: jobs in one repository run one at a time, in the order they were started, and a job whose check needs an unfinished job cannot pass, so give each job a check that covers only what is finished by then (such as its own tests). Jobs that build on no unfinished job and write files of their own can run at the same time instead: give each of them parallel: true and start them all before you wait; each runs beside the other parallel jobs whose files it does not share. model picks who writes: a local Ollama model (default inkling-2-mini), or a Claude model such as claude-haiku-5-5, which writes through Claude Code with the Claude login of this computer; the status gives what its replies cost (local.cost, in dollars). A Claude model is not bound to the size of one local reply: it takes a whole change in one job (files and ranges of up to ' + CLAUDE_LIMIT.reply + ' characters in all, a spec of ' + CLAUDE_LIMIT.spec + ', ' + CLAUDE_LIMIT.context + ' context entries with ' + CLAUDE_LIMIT.contextBytes + ' characters in all). Kuron runs the local model, applies the change, runs the check, hands failures back (up to attempts, default 3) and keeps the change only when the check passes. Returns at once with a job id; then call delegate_wait. You get a short status, not the code.',
    input: {
      type: "object",
      properties: {
        repo: { type: "string" },
        goal: { type: "string" },
        spec: { type: "string" },
        files: { type: "array", items: { type: "object", properties: { path: { type: "string" }, lines: { type: "string", description: 'the lines to rewrite, "first-last" as Read numbers them' }, replace: { type: "string" }, create: { type: "boolean" } }, required: ["path"] } },
        context: { type: "array", items: { type: "string" } },
        check: { type: "string" },
        parts: { type: "array", items: { type: "string" } },
        attempts: { type: "number" },
        candidates: { type: "number", description: "after a failed attempt, how many different answers the writer draws at once (1-5, default 1 or the person's setting); the first that passes is kept. Worth more than 1 for a local model, whose calls cost only time" },
        model: { type: "string", description: "who writes: a local Ollama model (default inkling-2-mini), a Claude model such as claude-haiku-5-5 through Claude Code with the Claude login of this computer, or auto: the model that measured best as a writer (kuron models bench)" },
        parallel: { type: "boolean", description: "true when this job builds on no unfinished job and writes files of its own: it runs beside the other parallel jobs without waiting for its turn" },
        tests: { type: "array", items: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
      },
      required: ["repo", "goal", "spec", "files", "check"],
    },
    run: (a) => reply(start(a)),
  },
  {
    name: "delegate_wait",
    description: "Wait until a delegated job ends or the given seconds pass (default 120, at most 600), then return its short status: passed (with lines changed, and goalCheck: whether the person's goal check passes on the whole repository now, when they marked one), needs-cloud (what the local model is missing, or the error the check still reports), stopped or failed.",
    input: { type: "object", properties: { id: { type: "string" }, seconds: { type: "number" } }, required: ["id"] },
    run: async (a) => reply(await waitFor(a.id, a.seconds ?? 120)),
  },
  {
    name: "delegate_update",
    description: "Change a job's specification, goal, context, regions, parts or tests (a new revision); a revision may also add files and tests. A running job notices within a second: the local model and the check are stopped where they are, the files go back as they were, and the work starts again on the new revision. Also the way to answer a job that needs-cloud. Kuron takes three revisions of a job at most (ten when a Claude model writes it); after that, stop the job and say what still fails.",
    input: { type: "object", properties: { id: { type: "string" }, spec: { type: "string" }, goal: { type: "string" }, context: { type: "array", items: { type: "string" } }, files: { type: "array", items: { type: "object" } }, parts: { type: "array", items: { type: "string" } }, note: { type: "string" }, tests: { type: "array", items: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } } }, required: ["id"] },
    run: (a) => {
      const { id, ...patch } = a;
      const job = updateJob(id, patch);
      if (!running.has(id) && job.state === "queued") running.set(id, runJob(id).finally(() => running.delete(id)));
      return reply(status(id));
    },
  },
  {
    name: "delegate_review",
    description: "A fresh reading of code against a specification by a model that wrote neither (default: the reviewer the person set, or the local model): it reads the specification by its line numbers and lists the rules the code breaks or does not handle (gaps: line, rule, where, why). Tests only see rules somebody wrote a test for; use this before you call the work done. It can be wrong: read each cited line yourself before you act on it.",
    input: { type: "object", properties: { repo: { type: "string" }, spec: { type: "array", items: { type: "string" }, description: '"path" or "path:10-80", such as SPEC.md' }, code: { type: "array", items: { type: "string" }, description: "the code files to read" }, model: { type: "string" } }, required: ["repo", "spec", "code"] },
    run: async (a) => reply(await review(a)),
  },
  {
    name: "delegate_diff",
    description: "The change a job made, as a unified diff — only when you need to review the code.",
    input: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    run: (a) => reply(diff(a.id) || "(no change)"),
  },
  {
    name: "delegate_undo",
    description: "Put back the files of a passed job as they were before it.",
    input: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    run: (a) => reply(undo(a.id)),
  },
  {
    name: "delegate_stop",
    description: "Stop a job that is still running; its files go back as they were.",
    input: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    run: (a) => reply(stop(a.id)),
  },
];
export async function callDelegate(name, args) {
  const tool = DELEGATE_TOOLS.find((t) => t.name === name);
  if (!tool) return { content: [{ type: "text", text: "unknown tool " + name }], isError: true };
  try {
    return await tool.run(args ?? {});
  } catch (e) {
    return { content: [{ type: "text", text: String(e.message || e) }], isError: true };
  }
}
