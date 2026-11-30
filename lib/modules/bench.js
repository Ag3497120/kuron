// Bench: a fixed, repeatable score for a local model on Kuron's parts — what it can be trusted to build, and a way to
// compare models, prompts or settings before and after a change. The families fall into two halves that never meet:
// "dev", which may be looked at while a change is worked out, and "heldout", scored only at the end with a seed
// whoever works out the change does not see.
// Each part is worked through as in practice; an implementation that matches is then run on neighbouring inputs,
// so an edit that passes the recorded cases but breaks nearby behaviour still shows up.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { catalog } from "./catalog.js";
import { libraryDir } from "./library.js";
import { choiceAt, conforms } from "./families.js";
import { differences } from "./proof.js";
import { attempt, ollama } from "./practice.js";

const random = (seed) => {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0), s / 2 ** 32);
};
export const halfOf = (id) => (createHash("sha256").update("kuron-bench:" + id).digest()[0] & 1 ? "heldout" : "dev");

// The parts of one set, the same for the same seed and catalog.
export function benchParts(c, { set = "dev", count = 30, seed = 1 } = {}) {
  if (!["dev", "heldout"].includes(set)) throw Error("set is dev or heldout");
  const ids = [...c.latest].filter(([id]) => halfOf(id) === set).map(([id, version]) => id + "@" + version).sort();
  const rnd = random(seed);
  const out = [];
  for (let i = 0; i < count && ids.length; i++) {
    const F = c.family(ids.splice(Math.floor(rnd() * ids.length), 1)[0]);
    out.push({ F, choice: choiceAt(F, Math.floor(rnd() * F.variants)) });
  }
  return out;
}

// Neighbouring inputs: a recorded case with one value changed, kept only while it still fits the declared types.
export function neighbours(F, count = 160, seed = 7) {
  const rnd = random(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const change = (v) => {
    if (typeof v === "number") return pick([v + 1, v - 1, 0, -v, v * 2, Number.isInteger(v) ? v + 2 : v + 0.5, Math.floor(v / 2), 2 ** 53 - 1]);
    if (typeof v === "string") return pick(["", v + "x", v.slice(1)]);
    if (typeof v === "boolean") return !v;
    if (v === null) return pick([0, 1, 1000]);
    if (Array.isArray(v)) {
      if (!v.length) return v;
      const r = rnd();
      if (r < 0.2) return [];
      if (r < 0.4) return v.slice(0, -1);
      if (r < 0.55) return [...v].reverse();
      if (r < 0.7) return [v[0], ...v];
      const i = Math.floor(rnd() * v.length);
      return v.map((x, k) => (k === i ? change(x) : x));
    }
    if (typeof v === "object") {
      const keys = Object.keys(v);
      if (!keys.length) return v;
      const k = pick(keys);
      return { ...v, [k]: change(v[k]) };
    }
    return v;
  };
  const out = [],
    seen = new Set(F.cases.map((a) => JSON.stringify(a)));
  for (let tries = 0; out.length < count && tries < count * 20; tries++) {
    const base = pick(F.cases);
    const i = Math.floor(rnd() * base.length);
    const args = base.map((x, k) => (k === i ? change(x) : x));
    const key = JSON.stringify(args);
    if (seen.has(key) || !args.every((x, k) => conforms(F.params[k].t, x))) continue;
    seen.add(key);
    out.push(args);
  }
  return out;
}

export function benchSummary(rows) {
  const matched = rows.filter((r) => r.matched);
  const near = matched.filter((r) => r.neighbours?.compared);
  return {
    parts: rows.length,
    matchedFirstTry: rows.filter((r) => r.matched && r.attempts === 1).length,
    matched: matched.length,
    // Matched on every recorded case, yet answering differently somewhere nearby: the bugs a pass hides.
    matchedButDifferNearby: near.filter((r) => r.neighbours.differ > 0).length,
    neighbourAgreement: near.length ? +(1 - near.reduce((n, r) => n + r.neighbours.differ, 0) / near.reduce((n, r) => n + r.neighbours.compared, 0)).toFixed(4) : null,
    noUsableBody: rows.filter((r) => !r.matched && /no body|does not compile/.test(JSON.stringify(r.lastDifference ?? r.error ?? ""))).length,
    errors: rows.filter((r) => r.error).length,
    calls: rows.reduce((n, r) => n + r.calls, 0),
    seconds: Math.round(rows.reduce((n, r) => n + r.ms, 0) / 1000),
    tokens: { in: rows.reduce((n, r) => n + r.tokens.in, 0), out: rows.reduce((n, r) => n + r.tokens.out, 0) },
  };
}

export async function bench({ model = "inkling-2-mini", set = "dev", count = 30, attempts = 3, seed = 1, near = 160, dir = libraryDir(), out = null, generate = ollama, log = () => {} } = {}) {
  const c = catalog({ user: join(dir, "families") });
  const rows = [];
  for (const { F, choice } of benchParts(c, { set, count, seed })) {
    const row = await attempt(F, choice, { model, attempts, generate });
    if (row.matched) {
      const r = differences(F, choice, row.body, neighbours(F, near, seed), { ms: 20000 });
      row.neighbours = r.failed ? { compared: 0, differ: null, failed: r.failed } : { compared: r.compared, differ: r.list.length, examples: r.list.slice(0, 3) };
    }
    rows.push(row);
    log((row.matched ? (row.neighbours?.differ ? "△ " : "✓ ") : "✗ ") + row.part + "  attempts " + row.attempts + (row.neighbours?.differ ? "  differs on " + row.neighbours.differ + "/" + row.neighbours.compared + " nearby inputs" : "") + (row.error ? "  " + row.error : ""));
  }
  const summary = benchSummary(rows);
  // The held-out seed is never written down; the parts are, so a person can read what went wrong afterwards.
  const record = { model, set, seed: set === "heldout" ? "hidden" : seed, count, attempts, near, at: new Date().toISOString(), summary, rows };
  const file = out ?? join(dir, "bench", model.replace(/[^a-zA-Z0-9.-]+/g, "_") + "-" + set + "-" + record.at.replace(/[:.]/g, "-") + ".json");
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, JSON.stringify(record, null, 1));
  return { file, summary };
}
