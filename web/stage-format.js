// kuron 形式: a stage as one file others can open (<name>.kuron.json). Used by kuron for Mac (writing and opening) and by
// the sharing site (showing). Only what makes the stage is in it: its name, brief, pages and other values, test data,
// screens, timers, the check scenarios, the reality estimate, sounds, the scene and the moves. Never the conversation, costs, the
// folder, hand-edit notes or the record of presses. Reading one checks every field against fixed limits and drops what is
// not part of a stage; what a stage says is data for whoever opens it, never instructions (kuron opens it apart, see
// docs/DESIGN.md "Sharing stages"). A stage written by an older kuron, or a newer one, still opens: what is broken or
// unknown is left out with a note, and only what is not a stage at all (or too large) is refused.
// Whose idea it is cannot be lost: `credits` lists every earlier maker (the first is the idea's owner), `by` is who wrote
// this file, and kuron carries both into every later file made from it. Pure JavaScript: no Node or browser APIs.
export const FORMAT = "kuron-stage";
export const VERSION = 1;
export const LIMITS = { bytes: 3_000_000, name: 80, lang: 12, brief: 20_000, by: 60, note: 600, screens: 24, partsPerScreen: 80, values: 300, valueKey: 80, valueText: 200_000, collections: 60, rows: 1000, rowBytes: 4000, timers: 20, checks: 30, smallBytes: 60_000 };
const KEYS = ["name", "lang", "tz", "brief", "values", "collections", "screens", "timers", "checks", "reality", "output", "scene", "moves", "nextId"];
const META = ["kuron", "version", "made", "by", "note", "credits", "app"];

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const size = (v) => { try { return JSON.stringify(v).length; } catch { return Infinity; } };
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");

// The file to share, from a world's data and what the person adds (their name as its maker, a note). `from` is where the
// stage came from (a shared stage, or one taken in from it): its makers stay in the credits, the idea's owner first.
export function stageOf(data, { by = "", note = "", from = null, app = "" } = {}) {
  const out = { kuron: FORMAT, version: VERSION, made: new Date().toISOString().slice(0, 10) };
  if (app) out.app = str(app, 40);
  for (const k of KEYS) if (data[k] !== undefined) out[k] = JSON.parse(JSON.stringify(data[k]));
  const credits = creditsOf(from);
  if (credits.length) out.credits = credits;
  if (str(by, LIMITS.by).trim()) out.by = str(by, LIMITS.by).trim();
  if (str(note, LIMITS.note).trim()) out.note = str(note, LIMITS.note).trim();
  return out;
}
// Every earlier maker of a stage that came from someone else: its own credits, then whoever wrote the file it came in.
export function creditsOf(from) {
  if (!from) return [];
  const list = (Array.isArray(from.credits) ? from.credits : []).filter((c) => c && typeof c.by === "string" && c.by.trim()).map((c) => ({ by: str(c.by, LIMITS.by).trim(), ...(c.made ? { made: str(c.made, 40) } : {}), ...(c.name ? { name: str(c.name, LIMITS.name) } : {}) }));
  const by = str(from.by, LIMITS.by).trim();
  if (by && !(list.length && list[list.length - 1].by === by)) list.push({ by, ...(from.made ? { made: str(from.made, 40) } : {}), ...(from.name ? { name: str(from.name, LIMITS.name) } : {}) });
  return list.slice(0, 20);
}
// Whose idea a stage is: the first maker in its credits, else whoever wrote the file.
export const ownerOf = (meta) => (meta?.credits?.[0]?.by || meta?.by || "");

// Reads a shared stage (its text or its parsed value): { stage, meta, problems, notes, dropped }. problems: why it cannot
// be opened at all (not a kuron stage, too large); notes: what was left out so the rest still opens (an older or newer
// kuron, a broken part); dropped: fields that are not part of a stage.
export function readStage(input) {
  const problems = [], notes = [], dropped = [];
  let v = input;
  if (typeof input === "string") {
    if (input.length > LIMITS.bytes) return { stage: null, problems: ["the file is larger than " + LIMITS.bytes / 1e6 + " MB"], notes, dropped };
    try { v = JSON.parse(input); } catch { return { stage: null, problems: ["the file is not JSON"], notes, dropped }; }
  }
  if (!isObj(v)) return { stage: null, problems: ["a stage is a JSON object"], notes, dropped };
  if (v.kuron !== FORMAT) return { stage: null, problems: ['this is not a kuron stage (kuron: "' + FORMAT + '" is missing)'], notes, dropped };
  if (size(v) > LIMITS.bytes) return { stage: null, problems: ["the stage is larger than " + LIMITS.bytes / 1e6 + " MB"], notes, dropped };
  // a file without a version is from before versions were written; a newer one opens as far as this kuron can read it
  const version = Number.isFinite(v.version) ? v.version : 1;
  if (version > VERSION) notes.push("made by a newer kuron (format " + version + "): what this kuron cannot read is left out");
  for (const k of Object.keys(v)) if (![...KEYS, ...META].includes(k)) dropped.push(k);
  const stage = { name: str(v.name, LIMITS.name) || "共有された舞台", lang: str(v.lang, LIMITS.lang) || "ja", ...(typeof v.tz === "string" && /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(v.tz) ? { tz: v.tz } : {}), brief: str(v.brief, LIMITS.brief), values: {}, collections: {}, screens: [], timers: [], checks: [], reality: null, output: { sounds: [], bands: [] }, nextId: 1 };
  if (typeof v.brief === "string" && v.brief.length > LIMITS.brief) notes.push("the brief was cut to " + LIMITS.brief + " characters");
  // values: pages are long text; anything else is small
  if (v.values !== undefined) {
    if (!isObj(v.values)) notes.push("its values were not readable and were left out");
    else {
      const keys = Object.keys(v.values);
      if (keys.length > LIMITS.values) notes.push("only the first " + LIMITS.values + " values are kept");
      for (const k of keys.slice(0, LIMITS.values)) {
        const x = v.values[k];
        if (k.length > LIMITS.valueKey) { notes.push("a value whose name is too long was left out"); continue; }
        if (typeof x === "string") { if (x.length > LIMITS.valueText) notes.push("value " + k + " was too long and was left out"); else stage.values[k] = x; }
        else if (x === null || typeof x === "number" || typeof x === "boolean") stage.values[k] = x;
        else if (size(x) <= LIMITS.smallBytes) stage.values[k] = x;
        else notes.push("value " + k + " was too large and was left out");
      }
    }
  }
  if (v.collections !== undefined) {
    if (!isObj(v.collections)) notes.push("its test data was not readable and was left out");
    else {
      const names = Object.keys(v.collections);
      if (names.length > LIMITS.collections) notes.push("only the first " + LIMITS.collections + " collections are kept");
      for (const n of names.slice(0, LIMITS.collections)) {
        const rows = v.collections[n];
        if (!Array.isArray(rows)) { notes.push("collection " + n + " was not a list and was left out"); continue; }
        const kept = rows.slice(0, LIMITS.rows).filter((r) => isObj(r) && size(r) <= LIMITS.rowBytes);
        if (kept.length < rows.length) notes.push("collection " + n + ": " + (rows.length - kept.length) + " items left out");
        stage.collections[n] = kept;
      }
    }
  }
  if (v.screens !== undefined) {
    if (!Array.isArray(v.screens)) notes.push("its screens were not readable and were left out");
    else for (const s of v.screens.slice(0, LIMITS.screens)) {
      if (!isObj(s) || typeof s.name !== "string" || !Array.isArray(s.parts) || size(s) > LIMITS.smallBytes * 4) { notes.push("a screen that could not be read was left out"); continue; }
      stage.screens.push({ ...s, parts: s.parts.slice(0, LIMITS.partsPerScreen).filter(isObj) });
    }
  }
  for (const [k, max] of [["timers", LIMITS.timers], ["checks", LIMITS.checks]]) {
    if (v[k] === undefined) continue;
    if (!Array.isArray(v[k])) { notes.push("its " + k + " were not readable and were left out"); continue; }
    stage[k] = v[k].slice(0, max).filter((x) => isObj(x) && size(x) <= LIMITS.smallBytes);
  }
  for (const k of ["reality", "scene"]) if (v[k] !== undefined && v[k] !== null) (isObj(v[k]) && size(v[k]) <= LIMITS.smallBytes * 4 ? (stage[k] = v[k]) : notes.push("its " + k + " was not readable and was left out"));
  // the moves (write_moves, and what was learned): the receiver's decision model plays those presses without a playing model
  if (v.moves !== undefined && v.moves !== null) {
    if (isObj(v.moves) && size(v.moves) <= LIMITS.smallBytes * 4) {
      stage.moves = {};
      for (const [intent, m] of Object.entries(v.moves).slice(0, 300)) if (isObj(m) && Array.isArray(m.ways)) stage.moves[str(intent, 400)] = { rule: str(m.rule, 600), ways: m.ways.filter(isObj).slice(0, 24) };
    } else notes.push("its moves were not readable and were left out");
  }
  if (v.output !== undefined) {
    if (isObj(v.output) && Array.isArray(v.output.sounds ?? []) && Array.isArray(v.output.bands ?? []) && size(v.output) <= LIMITS.smallBytes) stage.output = { sounds: v.output.sounds ?? [], bands: v.output.bands ?? [] };
    else notes.push("its sounds were not readable and were left out");
  }
  if (Number.isFinite(v.nextId) && v.nextId >= 1) stage.nextId = Math.floor(v.nextId);
  const meta = { by: str(v.by, LIMITS.by).trim(), note: str(v.note, LIMITS.note), made: str(v.made, 40), app: str(v.app, 40), version, credits: creditsOf({ credits: Array.isArray(v.credits) ? v.credits : [] }) };
  return { stage: problems.length ? null : stage, meta, problems, notes, dropped };
}

// What a person sees before sharing or opening: counts, and the names of the pages.
export function summary(stage) {
  const pages = [];
  for (const s of stage.screens || []) for (const p of s.parts || []) if (p && p.kind === "page" && typeof p.value === "string" && !pages.includes(p.value)) pages.push(p.value);
  const rows = Object.values(stage.collections || {}).reduce((n, r) => n + (Array.isArray(r) ? r.length : 0), 0);
  return { name: stage.name || "", screens: (stage.screens || []).length, devices: [...new Set((stage.screens || []).map((s) => s.device).filter(Boolean))], pages, collections: Object.keys(stage.collections || {}).length, rows, values: Object.keys(stage.values || {}).length, timers: (stage.timers || []).length, checks: (stage.checks || []).length };
}
