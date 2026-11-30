import { isClaude, runClaude, chat, readJson } from "../llm.js";
import { library, libraryDir, install, signatures } from "./library.js";
import { digest, object } from "../build/contract.js";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { save, optional, locked } from "../build/store.js";
import { compileAssembly } from "./assembly.js";
import { familyGuide as authorGuide } from "./guide.js";

const expressionGuide =
  'Expressions are JSON: a primitive constant, {"literal":any JSON}, a parameter {"param":"name"} in a module, {"state":"field"}, {"input":"field"}, {"target":"field"} in an action, or ["module.id@version",arg1,...]. Every module call has positional arguments. Never write executable code.';
// Families are too many to list. The design model sees the ones closest to the rehearsal, each with its decision points.
const familyGuide =
  ' catalog.families lists part families as id@version(name:type,...)->result {axis:option|option; ...} — meaning. A family is called with every decision stated in its name: ["id{axis=option,axis=option}@version",arg1,...]; an axis you leave out takes its first option. Families listed with axis names only ({a,b}) may be used with their first options by leaving the braces out. Choose the options that match what the rehearsal did on edge inputs. Prefer one family that states the behaviour over a hand-built chain of primitives.';
async function ask(model, system, packet) {
  const user = JSON.stringify(packet);
  if (isClaude(model)) {
    const result = await runClaude(
      [
        "-p",
        "--model",
        model,
        "--tools",
        "",
        "--strict-mcp-config",
        "--setting-sources",
        "",
        "--disable-slash-commands",
        "--no-session-persistence",
        "--output-format",
        "json",
        "--effort",
        "low",
        "--system-prompt",
        system,
      ],
      user,
    );
    if (result.code) throw Error("Planner: " + (result.err || result.out).slice(-400));
    const r = JSON.parse(result.out);
    if (r.is_error) throw Error("Planner: " + String(r.result).slice(-400));
    return { value: readJson(r.result), usage: r.modelUsage };
  }
  // A local model writing a whole family needs minutes, not seconds.
  const r = await chat({ model, system, user, timeoutMs: 1200000 });
  return { value: readJson(r.value), usage: { elapsedMs: r.ms } };
}
function shortSignatures(db, focus = "") {
  const all = signatures(db),
    words = focus
      .toLowerCase()
      .split(/[^a-z0-9.-]+/)
      .filter((s) => s.length > 1);
  // Keep access to primitive vocabulary and prioritize explicitly named families for large libraries.
  const ranked = all.map((s, i) => ({ s, i, score: words.filter((w) => s.includes(w)).length }));
  ranked.sort((a, b) => b.score - a.score || a.i - b.i);
  const selected = [];
  let bytes = 0;
  for (const { s } of ranked) {
    bytes += Buffer.byteLength(s) + 3;
    if (bytes > 6500) break;
    selected.push(s);
  }
  return { signatures: selected, total: all.length };
}
function checkMemory(value) {
  if (
    !object(value) ||
    typeof value.intent !== "string" ||
    !Array.isArray(value.decisions) ||
    !Array.isArray(value.open) ||
    [...value.decisions, ...value.open].some((x) => typeof x !== "string")
  )
    throw Error("Invalid design memory");
  const memory = { intent: value.intent, decisions: value.decisions, open: value.open };
  if (Buffer.byteLength(JSON.stringify(memory)) > 4096) throw Error("Design memory exceeds 4 KiB");
  return memory;
}
export async function planModules({
  model,
  world,
  records,
  previous,
  feedback,
  focus = "",
  request = ask,
  db = library(),
  onUsage = () => {},
  onDraft = () => {},
}) {
  const system =
    'You operate the Kuron design simulator. Return JSON {prompt,memory:{intent,decisions:[strings],open:[strings]},assembly:{actions:{INTENT:{set:{FIELD:expression},probes:[{before:fullState,inputs:{}}]}},screens:{SCREEN_NAME:[partExpression,...]}}}. Use the exact names and GUI part fields you see. For metric the second argument is the binding string, e.g. "{count}". Use only catalog signatures. Build as much as faithfully expressible, omit units requiring new implementation. For actions add a small boundary or unseen-input probe. Describe unresolved needs in memory.open. Keep memory compact (<4 KiB), preserve prior decisions unless the rehearsal changes them. Write prompt and memory in the rehearsal language. ' +
    expressionGuide +
    familyGuide;
  const packet = {
    name: world.name,
    brief: world.brief,
    lang: world.lang,
    memory: previous?.memory ?? null,
    previousRevision: previous?.id ?? null,
    catalog: {
      ...shortSignatures(db, focus + " " + world.brief + " " + (previous?.parts ?? []).join(" ")),
      families: db.parts?.cards([focus, world.name, world.brief, ...(previous?.parts ?? [])].join(" "), { budget: 9000 }) ?? [],
      familiesTotal: db.parts?.latest.size ?? 0,
    },
    screens: world.screens,
    state: { ...world.values, ...world.collections },
    examples: [],
    feedback: [],
  };
  // Keep full evidence locally. Oversized screens/state use explicit summaries, never an invalid truncated JSON fragment.
  const limit = 32000;
  if (Buffer.byteLength(JSON.stringify(packet)) > limit) {
    packet.state = { fields: Object.keys(packet.state).slice(0, 128) };
    packet.screens = world.screens.map((s) => ({
      name: s.name,
      parts: s.parts.map((p) => ({ kind: p.kind, intent: p.intent })),
    }));
    packet.detailOmitted = true;
  }
  const append = (key, item) => {
    packet[key].push(item);
    if (Buffer.byteLength(JSON.stringify(packet)) > limit) packet[key].pop();
  };
  for (const item of (feedback || []).slice(0, 4)) append("feedback", item);
  for (const r of records.slice(-16).reverse())
    append("examples", { action: r.action, inputs: r.inputs, before: r.before, after: r.after, target: r.target });
  if (Buffer.byteLength(JSON.stringify(packet)) > limit)
    throw Error("Design brief exceeds the 32 KB planning budget; narrow the rehearsal.");
  const { value, usage } = await request(model, system, packet);
  onUsage({ modelUsage: usage, inputBytes: Buffer.byteLength(system + JSON.stringify(packet)) });
  onDraft(value);
  return preparePlan(value, world, records, db);
}
export async function preparePlan(value, world, records, db = library()) {
  if (!value || typeof value.prompt !== "string" || !value.prompt.trim()) throw Error("Missing reverse prompt");
  if (typeof value.prompt !== "string" || Buffer.byteLength(value.prompt) > 16000)
    throw Error("Implementation prompt exceeds 16 KB");
  const memory = checkMemory(value.memory),
    compiled = await compileAssembly(value.assembly, world, records, db);
  return {
    prompt: value.prompt,
    memory,
    compiled,
    id: digest([value.prompt, memory, compiled]),
    parts: Object.keys(compiled.pins),
  };
}
export async function evolve({ goal, base, model, dir = libraryDir(), request = ask }) {
  if (typeof goal !== "string" || !goal.trim() || Buffer.byteLength(goal) > 4000)
    throw Error("Describe the module change in up to 4 KB");
  const db = library(dir),
    old = base ? db.get(base) : null;
  if (base && (!old || old.body)) throw Error("Updating requires a registered derived module ID and version");
  const system =
    'Design reusable parameterized modules. Return JSON {"modules":[{"id":"family.name","base":0,"params":["x"],"expr":expression,"tests":[{"args":[example],"expected":expected}]}]}. Supply normal and boundary examples. For an update return the same id with base set to the previous version. New modules depend only on existing pinned IDs or an earlier module in this batch. ' +
    expressionGuide;
  mkdirSync(dir, { recursive: true });
  const log = (e) =>
    appendFileSync(
      join(dir, "evolution.jsonl"),
      JSON.stringify({ at: new Date().toISOString(), model, ...e }) + "\n",
    );
  const requestDir = join(dir, "requests", digest([goal, base ?? null, model]));
  return locked(requestDir, async () => {
    const receipt = join(requestDir, "registered.json"),
      prior = optional(receipt, null);
    if (prior && prior.every((key) => library(dir).has(key))) return prior;
    log({ phase: "start", base: base ?? null, request: digest(goal) });
    try {
      const packet = { goal, previous: old, available: shortSignatures(db, goal + " " + (base || "")) };
      if (Buffer.byteLength(JSON.stringify(packet)) > 32000)
        throw Error("Module change exceeds 32 KB; narrow the definition or examples");
      const { value, usage } = await request(model, system, packet);
      log({ phase: "response", usage });
      const batch = value?.modules;
      if (batch) {
        const drafts = join(dir, "proposals");
        mkdirSync(drafts, { recursive: true });
        save(join(drafts, digest(batch) + ".json"), batch);
      }
      if (
        !Array.isArray(batch) ||
        !batch.length ||
        batch.some((m) => (m.base ?? 0) !== 0 && (!old || m.id !== old.id || m.base !== old.version)) ||
        (old && !batch.some((m) => m.id === old.id && m.base === old.version))
      )
        throw Error("Unexpected module update");
      const added = await install(batch, dir);
      save(receipt, added);
      log({ phase: "registered", added });
      return added;
    } catch (e) {
      log({ phase: "failed", error: e.message });
      throw e;
    }
  });
}

// One request to the design model buys a whole new family (hundreds or thousands of concrete parts), or the
// next version of one. It is registered only if every concrete part runs clean; older versions stay usable.
export async function evolveFamily({ goal, base, model, dir = libraryDir(), request = ask }) {
  if (typeof goal !== "string" || !goal.trim() || Buffer.byteLength(goal) > 4000)
    throw Error("Describe the family in up to 4 KB");
  const { register } = await import("./tools.js");
  const db = library(dir),
    old = base ? db.parts.entries.get(base)?.raw : null;
  if (base && !old) throw Error("Updating requires an existing family id@version");
  const system =
    authorGuide() +
    '\nReturn only JSON: {"families":[family,...],"aspects":[optional local aspects]}. For a new part use version 1 and a new id. For an update return the same id with version ' +
    "one higher than the previous one. Leave fields empty unless the request names field ids.";
  mkdirSync(dir, { recursive: true });
  const log = (e) =>
    appendFileSync(join(dir, "evolution.jsonl"), JSON.stringify({ at: new Date().toISOString(), model, kind: "family", ...e }) + "\n");
  const requestDir = join(dir, "requests", digest(["family", goal, base ?? null, model]));
  return locked(requestDir, async () => {
    const receipt = join(requestDir, "registered.json"),
      prior = optional(receipt, null);
    if (prior) return prior;
    log({ phase: "start", base: base ?? null, request: digest(goal) });
    try {
      const packet = { goal, previous: old, similar: db.parts.cards(goal, { budget: 5000, limit: 30 }) };
      const { value, usage } = await request(model, system, packet);
      log({ phase: "response", usage });
      if (!Array.isArray(value?.families) || !value.families.length) throw Error("The model returned no family");
      const drafts = join(dir, "proposals");
      mkdirSync(drafts, { recursive: true });
      save(join(drafts, digest(value) + ".json"), value);
      if (old && !value.families.some((f) => f.id === old.id && f.version === old.version + 1)) throw Error("Unexpected family update");
      const added = await register({ families: value.families, aspects: value.aspects }, { dir });
      save(receipt, added);
      log({ phase: "registered", added });
      return added;
    } catch (e) {
      log({ phase: "failed", error: e.message.slice(0, 2000) });
      throw e;
    }
  });
}

// Growth without a factory: take the fields with the fewest families and ask one model for one new family
// each. With a local model this costs nothing but time; a cloud model spends one request per family.
export async function grow({ model, count = 3, field = null, dir = libraryDir(), request = ask, log = () => {} }) {
  const { fields } = await import("./catalog.js");
  const db = library(dir),
    per = db.parts.coverage();
  const targets = [...fields().byId.values()]
    .filter((f) => !field || f.id === field || f.id.startsWith(field + "."))
    .map((f) => ({ f, n: per.get(f.id).own + per.get(f.id).linked }))
    .sort((a, b) => a.n - b.n || (a.f.id < b.f.id ? -1 : 1))
    .slice(0, count);
  const added = [],
    failed = [];
  for (const { f, n } of targets) {
    const have = db.parts.search("", { field: f.id, limit: 40 }).map((h) => h.family.id + " (" + h.family.en + ")");
    const goal =
      "Field " + f.id + " " + f.name + " (" + f.domainTitle + " › " + f.subdomainTitle + "): " + f.topics.join(" / ") + ". " +
      'Write one new family for this field with "fields": ["' + f.id + '"], a building block its practitioners reuse, with every real decision as an axis. ' +
      (have.length ? "It already has: " + have.join(", ") + ". Write a different one." : "It has no family yet.") + " Round " + n + ".";
    try {
      added.push(...(await evolveFamily({ goal, model, dir, request })));
      log("✓ " + f.id + " " + f.name);
    } catch (e) {
      failed.push({ field: f.id, error: e.message.split("\n")[0].slice(0, 300) });
      log("✗ " + f.id + " " + f.name + " — " + failed.at(-1).error);
    }
  }
  return { added, failed };
}
