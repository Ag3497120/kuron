// Each event is durable before the UI hears about it. A run never mixes revisions.
import { mkdirSync, appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { save, optional } from "./store.js";
export function startSubmissions(dir, revision, notify) {
  const run = randomUUID(),
    folder = join(dir, "runs", run);
  mkdirSync(folder, { recursive: true });
  save(join(dir, "live.json"), { run, revision });
  let sequence = 0;
  const publish = (event) => {
    const record = { sequence: ++sequence, at: new Date().toISOString(), ...event };
    appendFileSync(join(folder, "events.jsonl"), JSON.stringify(record) + "\n");
    notify?.({ run, revision, sequence, unit: event.unit, phase: event.phase });
  };
  return {
    publish,
    preview: (html) => save(join(folder, "preview.html"), html),
    finish: (report) => save(join(folder, "report.json"), report),
  };
}
export function readSubmissions(dir, revision) {
  const live = optional(join(dir, "live.json"), null);
  if (!live || live.revision !== revision) return null;
  let lines;
  try {
    lines = readFileSync(join(dir, "runs", live.run, "events.jsonl"), "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return { ...live, events: [] };
    throw e;
  }
  return { ...live, events: lines.trim().split("\n").filter(Boolean).slice(-40).map(JSON.parse) };
}
