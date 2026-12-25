// Playing a declared move (write_moves) without a model: which way a press takes, and what it changes. Shared by the
// fast mode (lib/app/fast.js) and by replay (lib/replay.js), so a press played live and the same press replayed on
// another machine come out the same.
//
// - A way's if (an expression) decides whether it can be taken. When exactly one way's if holds, or exactly one way is
//   open at all, that way is taken: the designer's condition decides, no model is asked.
// - Changes are played in order, each against the state the earlier ones left, so "add the entry, then recompute every
//   account" works. A change {op: "each", collection, where?, set} updates every item of the collection (row.… names the
//   item; where is an optional condition). values and the reply are computed after the changes.
// - (2026-12-25) Three more steps, so a long computation need not be written out step by step or split over presses:
//   {op: "repeat", times, until?, changes} plays its changes again and again, at most times, stopping after a pass when
//   until holds (local.pass is the pass's number, from 1); {op: "call", move} plays another declared move's changes and
//   values here, as part of this press; {op: "temp", collection, rows} makes a working list that lives only during this
//   press. One press takes at most STEP_LIMIT steps in all.
// - A way the fast mode learned from a press is a candidate only where nobody declared a rule: beside a declared way it
//   is not considered at all, so a press that once went to the playing model cannot unsettle a rule.
// - now is the press's time and tz the stage's time zone, never the machine's clock or zone.
import { evaluate } from "./expr.js";
import { WorldCore } from "./world-core.js";

const pick = (ctx, a, b) => b.split(".").reduce((o, k) => (o != null && Object.hasOwn(o, k) ? o[k] : undefined), ctx[a]);
// A value copied into a row or a named value is a snapshot, not an alias of the source row.
const snapshot = (x) => x && typeof x === "object" ? structuredClone(x) : x;

// {item.x}, {inputs.x}, {values.x}, {row.x} filled from the press; a string that is only one of them keeps its type;
// a string starting with = is an expression
export function fillMove(v, ctx) {
  if (typeof v === "string" && v.startsWith("=")) {
    let x;
    try { x = evaluate(v.slice(1), ctx) } catch (e) { throw Error("no " + v + " (" + e.message + ")") }
    if (x === undefined || (typeof x === "number" && !Number.isFinite(x))) throw Error("no value for " + v);
    return snapshot(x);
  }
  if (typeof v === "string") {
    const one = /^\{(item|inputs|values|row|local)\.([^{}]+)\}$/.exec(v);
    if (one) { const x = pick(ctx, one[1], one[2]); if (x === undefined) throw Error("no " + v); return snapshot(x) }
    return v.replace(/\{(item|inputs|values|row|local)\.([^{}]+)\}/g, (m, a, b) => { const x = pick(ctx, a, b); if (x === undefined) throw Error("no " + m); return x && typeof x === "object" ? JSON.stringify(x) : String(x) });
  }
  if (Array.isArray(v)) return v.map((x) => fillMove(x, ctx));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillMove(x, ctx)]));
  return v;
}

const guarded = (w) => typeof w.if === "string" && !!w.if.trim();
const learnedWay = (w) => !!w && typeof w === "object" && w.source === "learned";
export const STEP_LIMIT = 1000000, REPEAT_LIMIT = 10000, CALL_DEPTH = 8;

// the ways open for this press, and the one the conditions alone decide (null when a judgement is needed)
export function chooseWay(ways, ctx) {
  if (Array.isArray(ways) && ways.some(learnedWay) && !ways.every(learnedWay)) ways = ways.filter((w) => !learnedWay(w));
  const open = [];
  for (const w of ways || []) {
    // A broken condition is not a false condition. Do not silently choose its alternative.
    if (!w || typeof w !== "object" || (w.if != null && typeof w.if !== "string"))
      return { open: [], way: null, problem: "a way needs an optional string condition" };
    try {
      if (!guarded(w) || evaluate(w.if.trim().replace(/^=/, ""), ctx)) open.push(w);
    } catch (e) {
      return { open: [], way: null, problem: "if for " + w.name + ": " + e.message };
    }
  }
  const g = open.filter(guarded);
  // a way learned from an earlier press has no condition of its own: it is never taken without the decision model
  const way = g.length === 1 ? g[0] : open.length === 1 ? open[0] : null;
  return { open, way: way?.source === "learned" ? null : way };
}

// the press's context: what was pressed and typed, the state now, the press's time and the stage's zone
export function pressContext(data, ev, now = Date.now()) {
  return { item: ev.item || {}, inputs: ev.inputs || {}, values: data.values || {}, collections: data.collections || {}, now, tz: data.tz || undefined };
}

// The browser and replay have no local decision model. A missing, ambiguous or unsuccessful rule
// leaves the original world ready for the caller's fallback.
export function playDeclared(world, ev, now) {
  const entry = world.data.moves?.[String(ev.intent || "").trim()];
  if (ev.hadImages || ev.images?.length || !Array.isArray(entry?.ways)) return {};
  const ctx = pressContext(world.data, ev, now);
  const { way, problem } = chooseWay(entry.ways, ctx);
  if (!way) return { problem };
  const r = playWay(world, way, ctx);
  return r.problem ? r : { way: way.name, reply: r.reply };
}

// Apply to an isolated draft. Only successful presses reach listeners and persistence, once, after the reply
// has also been evaluated. apply only writes top-level row fields, so pages, scenes and untouched lists stay shared.
export function playWay(world, way, ctx) {
  const draft = new WorldCore();
  const data = draft.data = { ...world.data, values: { ...world.data.values }, collections: { ...world.data.collections } };
  let local = {};
  const live = () => ({ ...ctx, local, values: data.values, collections: data.collections });
  let changed = false, reply, steps = 0;
  const temps = new Set();
  function apply(batch) {
    for (const c of batch.changes || []) {
      const list = data.collections[c.collection];
      if (Array.isArray(list) && list === world.data.collections[c.collection])
        data.collections[c.collection] = list.map((row) => ({ ...row }));
    }
    const r = draft.apply(batch);
    if (r.problems.length) throw Error(r.problems[0]);
    if (r.done.length) changed = true;
  }
  const cond = (x) => x.trim().replace(/^=/, "");
  function run(changes, depth) {
    for (const c of changes || []) {
      if (++steps > STEP_LIMIT) throw Error("the move takes more than " + STEP_LIMIT + " steps");
      if (!c || typeof c !== "object") throw Error("a change must be an object");
      if (c.if != null && typeof c.if !== "string") throw Error("if must be an expression");
      if (c.where != null && (c.op !== "each" || typeof c.where !== "string")) throw Error("where needs an each and an expression");
      if (guarded(c) && !evaluate(cond(c.if), live())) continue;
      if (c.op === "let") {
        if (!c.set || typeof c.set !== "object" || Array.isArray(c.set)) throw Error("let needs a set of local values");
        local = { ...local, ...fillMove(c.set, live()) };
        continue;
      }
      if (c.op === "each") {
        if (!c.set || typeof c.set !== "object" || Array.isArray(c.set)) throw Error("each needs a set of row values");
        const rows = data.collections[c.collection];
        if (!Array.isArray(rows)) throw Error(`no collection "${c.collection}"`);
        const ups = [], base = { ...live(), sums: new WeakMap() };
        for (const row of rows) {
          const rc = { ...base, row };
          if (typeof c.where === "string" && c.where.trim() && !evaluate(cond(c.where), rc)) continue;
          ups.push({ op: "update", collection: c.collection, id: row.id, set: fillMove(c.set || {}, rc) });
        }
        steps += rows.length;
        if (ups.length) apply({ changes: ups });
        continue;
      }
      if (c.op === "repeat") {
        if (!Array.isArray(c.changes)) throw Error("repeat needs changes");
        if (c.until != null && typeof c.until !== "string") throw Error("until must be an expression");
        const n = typeof c.times === "string" ? fillMove("=" + cond(c.times), live()) : c.times;
        if (!Number.isInteger(n) || n < 0 || n > REPEAT_LIMIT) throw Error("repeat needs times: a whole number from 0 to " + REPEAT_LIMIT);
        for (let k = 1; k <= n; k++) {
          local = { ...local, pass: k };
          run(c.changes, depth + 1);
          if (typeof c.until === "string" && c.until.trim() && evaluate(cond(c.until), live())) break;
        }
        continue;
      }
      if (c.op === "call") {
        if (depth >= CALL_DEPTH) throw Error("call goes more than " + CALL_DEPTH + " deep");
        const name = String(c.move ?? "").trim(), entry = world.data.moves?.[name];
        if (!name || !Array.isArray(entry?.ways)) throw Error(`no declared move "${name}"`);
        const chosen = chooseWay(entry.ways, live());
        if (!chosen.way) throw Error(chosen.problem || `the move "${name}" has no single way for this press`);
        run(chosen.way.changes, depth + 1);
        const v = fillMove(chosen.way.values || {}, live());
        if (Object.keys(v).length) apply({ values: v });
        continue;
      }
      if (c.op === "temp") {
        const name = String(c.collection ?? "").trim();
        if (!name) throw Error("temp needs a collection name");
        if (!temps.has(name) && (Object.hasOwn(data.collections, name) || data.values[name] !== undefined)) throw Error(`temp: "${name}" is already a collection or a value; use another name`);
        const rows = typeof c.rows === "string" ? fillMove("=" + cond(c.rows), live()) : fillMove(c.rows ?? [], live());
        if (!Array.isArray(rows) || rows.some((r) => !r || typeof r !== "object" || Array.isArray(r))) throw Error("temp needs rows: a list of objects");
        const seen = new Set();
        data.collections[name] = rows.map((r, k) => {
          const id = r.id == null || r.id === "" ? "t" + (k + 1) : String(r.id);
          if (seen.has(id)) throw Error(`temp: two rows have the id "${id}"`);
          seen.add(id);
          return { ...r, id };
        });
        temps.add(name);
        steps += rows.length;
        continue;
      }
      const { if: condition, ...change } = c;
      apply({ changes: [fillMove(change, live())] });
    }
  }
  try {
    run(way.changes, 0);
    const values = fillMove(way.values || {}, live());
    if (Object.keys(values).length) apply({ values });
    reply = String(fillMove(way.reply || "", live()) ?? "");
  } catch (e) {
    return { problem: String(e.message || e).replace(/^no /, "the press lacks ") };
  }
  for (const name of temps) delete data.collections[name];
  if (changed) {
    Object.assign(world.data, { values: data.values, collections: data.collections, nextId: data.nextId });
    world.changed("state");
  }
  return { reply };
}
