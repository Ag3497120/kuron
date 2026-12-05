// Check: delegate_start tells how to run jobs at the same time (parallel: true) and that a Claude model can write a
// job. Stage 1 (node tools-parallel.mjs 1) is the description only; stage 2 (the default) also has the new model and
// parallel properties. Every other tool, and the rest of delegate_start, reads exactly as before (the snapshot).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shape } from "./lib.mjs";

const stage = +(process.argv[2] || 2);
const D = await import("../../lib/delegate.js");
const want = JSON.parse(readFileSync(new URL("./snap-tools-parallel.json", import.meta.url), "utf8"));
const start = want.find((t) => t.name === "delegate_start");
const OLD = "so give each job a check that covers only what is finished by then (such as its own tests).";
const ADDED =
  " Jobs that build on no unfinished job and write files of their own can run at the same time instead: give each of them parallel: true and start them all before you wait; each runs beside the other parallel jobs whose files it does not share. model picks who writes: a local Ollama model (default inkling-2-mini), or a Claude model such as claude-haiku-5-5, which writes through Claude Code with the Claude login of this computer; the status gives what its replies cost (local.cost, in dollars).";
assert.equal(start.description.split(OLD).length, 2, "the snapshot has the sentence once");
start.description = start.description.replace(OLD, OLD + ADDED);
if (stage >= 2) {
  start.input.properties.model = { type: "string", description: "who writes: a local Ollama model (default inkling-2-mini), or a Claude model such as claude-haiku-5-5 through Claude Code with the Claude login of this computer" };
  start.input.properties.parallel = { type: "boolean", description: "true when this job builds on no unfinished job and writes files of its own: it runs beside the other parallel jobs without waiting for its turn" };
}
assert.deepEqual(shape(D.DELEGATE_TOOLS), want);
console.log("tools-parallel " + stage + ": ok");
