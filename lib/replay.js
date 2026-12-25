// Replay: a list of presses played again on a stage, with no model, so the same stage and the same presses give the
// same data on any machine (the second of the structure's requirements, drafts 2026-12-11). Each press goes:
// - "rule": a declared move whose conditions leave one way (lib/moves.js), played at the press's own time;
// - "recorded": no rule decides it, and the press's record says what the state was after it, which is taken as is
//   (only with { recorded: true });
// - "model": neither; a model would have to play it, so the replay leaves the state as it was and says so.
import { createHash } from "node:crypto";
import { WorldCore } from "./world-core.js";
import { playDeclared } from "./moves.js";

// the part of the state a press can change, written with sorted keys, hashed
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
export const stateHash = (data) => createHash("sha256").update(JSON.stringify(canon({ values: data.values || {}, collections: data.collections || {}, nextId: data.nextId }))).digest("hex").slice(0, 16);

// a press record's "after" is the face's view: values and collections side by side; split it by the stage's collections
export function splitView(view, data, collectionNames) {
  const cols = new Set(Array.isArray(collectionNames) ? collectionNames : Object.keys(data.collections || {}));
  const values = {}, collections = {};
  for (const [k, v] of Object.entries(view || {})) { if (k.startsWith("__")) continue; (cols.has(k) && Array.isArray(v) ? collections : values)[k] = v }
  return { values, collections };
}

export function replay(data0, presses, { recorded = false } = {}) {
  // Historical stages may not carry their own zone. The host machine must not decide their replay.
  const world = new WorldCore({ ...data0, tz: data0?.tz || "UTC" });
  const steps = [];
  for (const p of presses) {
    const intent = String(p.intent || "").trim();
    // Records use ISO timestamps. Interpret a timezone-less ISO clock as UTC on every machine.
    const at = typeof p.at === "string" ? p.at.trim() : "";
    const t = typeof p.at === "number" ? p.at : Date.parse(/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(at) ? at + "Z" : at);
    const now = Number.isFinite(t) ? t : 0;
    const { reply, way, problem } = playDeclared(world, p, now);
    let how = reply !== undefined ? "rule" : "model";
    if (how === "model" && recorded && p.after) {
      const s = splitView(structuredClone(p.after), world.data, p.collectionNames);
      if (Number.isSafeInteger(p.nextId) && p.nextId >= 1) world.data.nextId = p.nextId;
      world.data.values = { ...world.data.values, ...s.values };
      for (const [k, v] of Object.entries(s.collections)) world.data.collections[k] = v;
      how = "recorded";
    }
    steps.push({ intent, how, ...(way ? { way } : {}), ...(problem ? { problem } : {}), hash: stateHash(world.data) });
  }
  return { data: world.data, steps, hash: stateHash(world.data) };
}
