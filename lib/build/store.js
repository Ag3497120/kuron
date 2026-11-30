import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { digest } from "./contract.js";

export const json = (path) => JSON.parse(readFileSync(path, "utf8"));
export function save(path, data) {
  const tmp = path + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(tmp, typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n");
    renameSync(tmp, path);
  } finally {
    rmSync(tmp, { force: true });
  }
}
export function readDesign(dir) {
  const revision = json(join(dir, "current.json")).revision;
  const d = json(join(dir, "revisions", revision + ".json"));
  if (digest(d) !== revision) throw Error("Saved design checksum mismatch");
  return { revision, design: d };
}

export const protocol =
  "Implement this single Kuron action as a pure synchronous JavaScript function BODY. Arguments: state, inputs, target, screen. Return the entire next state object on every path. Preserve unrelated fields. Implement the rule for unseen inputs. No imports, outer function, exports, markdown or commentary. Return a JSON object with a body string with only statements inside body. The runtime already wraps those statements as function(state,inputs,target,screen). A function declaration alone returns undefined.";

export function saveJob(dir, packet) {
  mkdirSync(join(dir, "jobs"), { recursive: true });
  const id = digest(packet);
  save(join(dir, "jobs", id + ".json"), packet);
  return { dir, id };
}

// The local transport accepts a saved Kuron reference, never a prompt or a chat turn.
export function readJob({ dir, id }) {
  if (!/^[0-9a-f]{64}$/.test(id)) throw Error("Invalid Kuron job reference");
  const job = json(join(dir, "jobs", id + ".json"));
  if (digest(job) !== id || job.revision !== readDesign(dir).revision) throw Error("Stale or modified Kuron job");
  return job;
}

export async function locked(dir, work) {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "build.lock");
  try {
    writeFileSync(path, String(process.pid), { flag: "wx" });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    throw Error("Build locked by PID " + readFileSync(path, "utf8") + ". If it has exited, remove " + path);
  }
  try {
    return await work();
  } finally {
    rmSync(path, { force: true });
  }
}
export const optional = (path, fallback) => (existsSync(path) ? json(path) : fallback);
