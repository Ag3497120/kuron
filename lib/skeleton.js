// The skeleton (2026-12-08): within seconds of the person's first words, a small model lays the stage out roughly —
// the screens, what is on each and the main presses — so there is a shape to look at and correct while the designer
// builds the real stage. Every part says where it came from (said: / added:, lib/provenance.js). The skeleton is
// data put on the stage through the same screens as everything else; the designer keeps what fits and replaces it.
export const SKELETON_PROMPT = `You lay out the first rough shape of a system someone just described, in a few seconds, before the full design.
Give its name, the language of what the person sees (a code such as ja or en), and its screens: one per device or role that the idea needs, each with what it runs on (device, in words), how it is drawn (frame: phone, website, desktop, panel, watch, terminal or iot), and at most 8 parts from top to bottom. Parts: heading, text, metric, input, select, button, list, table, badge, image, divider. A button carries the intent its press means, in plain words. Use short placeholder text, no made-up data. Every part says where it comes from: "said: " and the person's own words, quoted exactly, or "added: " and why you added it. Reply with the JSON only.`;

export const SKELETON_SCHEMA = { type: "object", required: ["name", "screens"], properties: {
  name: { type: "string" }, lang: { type: "string" },
  screens: { type: "array", items: { type: "object", required: ["name", "device", "frame", "parts"], properties: {
    name: { type: "string" }, device: { type: "string" }, frame: { type: "string" },
    parts: { type: "array", items: { type: "object", required: ["kind"], properties: { kind: { type: "string" }, text: { type: "string" }, label: { type: "string" }, intent: { type: "string" }, from: { type: "string" } } } },
  } } },
} };

const KINDS = ["heading", "text", "metric", "input", "select", "button", "list", "table", "badge", "image", "divider"];
const FRAMES = ["website", "phone", "desktop", "iot", "terminal", "watch", "panel"];
const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");

// keep only what the stage can draw; mark every part as the skeleton's
export function normalize(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.screens)) return null;
  const screens = raw.screens.slice(0, 6).flatMap((s, i) => {
    if (!s || typeof s !== "object") return [];
    const parts = (Array.isArray(s.parts) ? s.parts : []).filter((p) => p && KINDS.includes(p.kind)).slice(0, 8).map((p) => {
      const q = { kind: p.kind, skeleton: true };
      for (const k of ["text", "label", "intent", "from"]) { const v = str(p[k], k === "from" ? 300 : 120); if (v) q[k] = v; }
      if (p.kind === "button" && !q.text) q.text = q.label || q.intent || "";
      if (p.kind === "button" && !q.intent) q.intent = q.label || q.text || "press";
      if ((p.kind === "list" || p.kind === "table") && !q.text) q.text = q.label || "";
      if (p.kind === "input" || p.kind === "select") q.name = (q.label || "field").replace(/\W+/g, "_").toLowerCase().slice(0, 30) || "field";
      if (p.kind === "select") q.options = ["…"];
      return q;
    });
    if (!parts.length) return [];
    return [{ name: str(s.name, 60) || "Screen " + (i + 1), device: str(s.device, 60) || "phone", frame: FRAMES.includes(s.frame) ? s.frame : "phone", parts }];
  });
  if (!screens.length) return null;
  return { name: str(raw.name, 80), lang: str(raw.lang, 8), screens };
}

// whether the stage is still empty (a skeleton is only for the first shape)
export const emptyStage = (data) => !(data.screens || []).length && !Object.values(data.values || {}).some((v) => typeof v === "string" && /<\w/.test(v));
