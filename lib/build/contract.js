// A scene follows Kuron's golden-example convention. In a sequence, the previous
// step's expected state is the input state for the next step.
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

export const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (x) => typeof x === "string" && x.trim().length > 0;
const list = (x) => Array.isArray(x) && x.length > 0;
const parts = new Set([
  "heading",
  "text",
  "metric",
  "input",
  "select",
  "button",
  "list",
  "table",
  "badge",
  "chart",
  "divider",
]);

export function examples(design) {
  return design.scenes.flatMap((scene) => {
    let before = scene.before ?? design.initial;
    return scene.steps.map((step, index) => {
      const example = { scene: scene.name, step: index + 1, before, ...step };
      before = step.after;
      return example;
    });
  });
}

export function validate(d) {
  if (
    !object(d) ||
    !text(d.name) ||
    !text(d.brief) ||
    !object(d.initial) ||
    !Array.isArray(d.actions) ||
    !list(d.screens) ||
    !Array.isArray(d.scenes)
  )
    throw Error("Expected name, brief, initial, actions, screens and scenes.");
  const names = new Set();
  for (const a of d.actions) {
    if (!text(a.intent) || !text(a.rule) || names.has(a.intent))
      throw Error("Each action needs a unique intent and a rule.");
    names.add(a.intent);
  }
  const controls = new Set();
  function part(p) {
    if (!object(p) || !parts.has(p.kind)) throw Error("Unsupported screen part: " + p?.kind);
    if (p.intent) {
      if (!names.has(p.intent)) throw Error("Undefined screen intent: " + p.intent);
      controls.add(p.intent);
    }
    if (["input", "select"].includes(p.kind) && !text(p.name)) throw Error("Input needs a name");
    if (p.row) p.row.forEach(part);
  }
  const screens = new Set();
  for (const s of d.screens) {
    if (!text(s.name) || !text(s.device) || !list(s.parts)) throw Error("Incomplete screen");
    if (screens.has(s.name)) throw Error("Duplicate screen: " + s.name);
    screens.add(s.name);
    s.parts.forEach(part);
  }
  for (const s of d.scenes) {
    if (!text(s.name) || !list(s.steps) || (s.before !== undefined && !object(s.before)))
      throw Error("Incomplete scene");
    for (const step of s.steps) {
      if (
        !names.has(step.action) ||
        !object(step.inputs) ||
        !object(step.after) ||
        (step.target != null && !object(step.target))
      )
        throw Error("Invalid step in " + s.name);
    }
  }
  const seen = new Map();
  for (const e of examples(d)) {
    const key = JSON.stringify([e.action, e.before, e.inputs, e.target ?? null, e.screen ?? null], (_, v) =>
      object(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v,
    );
    if (seen.has(key) && !isDeepStrictEqual(seen.get(key), e.after))
      throw Error("Conflicting expectations in " + e.scene);
    seen.set(key, e.after);
  }
  for (const intent of names) {
    if (!controls.has(intent)) throw Error("Missing button for " + intent);
  }
  return d;
}
