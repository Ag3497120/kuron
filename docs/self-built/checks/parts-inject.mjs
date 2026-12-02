// Check: in a JavaScript job, Kuron itself adds each part's verified code to the job's first JavaScript file, as a
// function between marker lines, and tells the local model only the function's name, its parameters and the file.
// The local model calls it and never writes it (12-02: a local model asked to copy a long part kept rewriting it).
// In another language the part's JavaScript is still given to translate, and nothing is added.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { repo } from "./lib.mjs";

// "apply" checks only what is written to the files (the part cards may still be the old ones).
const ONLY_APPLY = process.argv[2] === "apply";
const D = await import("../../lib/delegate.js");
const { catalog } = await import("../../lib/modules/catalog.js");
const { named } = await import("../../lib/modules/practice.js");
const { specialize } = await import("../../lib/modules/families.js");
const P = "num.proportional-split{negative=floor-zero,allZero=reject,tie=first}@1";
const { F, choice } = named(catalog(), P);
const block = "// kuron part " + P + " — verified by Kuron, do not edit\nfunction numProportionalSplit(total, weights) {\n  return " + specialize(F, choice) + ";\n}\n// end of kuron part " + P + "\n";
const calling = "export function split(total, weights) {\n  return numProportionalSplit(total, weights);\n}\n";
const { d, cleanup } = repo();
try {
  writeFileSync(join(d, "check-split.mjs"), 'import { split } from "./src/split.mjs";\nconst got = JSON.stringify(split(100, [2, 1]));\nif (got !== "[67,33]") { console.error("AssertionError: split(100, [2, 1]) gave " + got); process.exit(1); }\n');
  D.allowCheck(d, "split", "node check-split.mjs", 30);

  // 1. The local model only calls the part; Kuron adds it, after the region, and the check passes at once.
  const job = D.createJob({ repo: d, goal: "split", spec: "split(total, weights) gives the proportional integer split.", files: [{ path: "src/split.mjs", create: true }], check: "split", parts: [P] });
  const sent = [];
  await D.runJob(job.id, { write: async (m, p) => (sent.push(p), { reply: { files: [{ path: "src/split.mjs", content: calling }] }, tokens: { in: 10, out: 5 } }), poll: 20 });
  const s = D.status(job.id);
  assert.equal(s.state, "passed", JSON.stringify(s));
  assert.equal(s.attempt, "1/3");
  assert.equal(readFileSync(join(d, "src", "split.mjs"), "utf8"), calling + "\n" + block, "the part is added after the local model's code, once");
  const card = sent[0].parts[0];
  if (!ONLY_APPLY) {
  assert.equal(card.function, "numProportionalSplit(total, weights)", "the card gives the function to call");
  assert.equal(card.inFile, "src/split.mjs", "and the file it is in");
  assert.ok(!("referenceJavaScript" in card), "the code itself is not handed to the local model to copy");
  assert.ok(Array.isArray(card.answers) && card.answers.length > 0, "the answers still come with the card");
  }

  // 2. A reply that already holds the block keeps one copy.
  D.allowCheck(d, "yes", "true", 30);
  const again = D.createJob({ repo: d, goal: "split", spec: "s", files: [{ path: "src/split2.mjs", create: true }], check: "yes", parts: [P] });
  await D.runJob(again.id, { write: async () => ({ reply: { files: [{ path: "src/split2.mjs", content: calling + "\n" + block }] }, tokens: { in: 10, out: 5 } }), poll: 20 });
  assert.equal(readFileSync(join(d, "src", "split2.mjs"), "utf8").split("// kuron part " + P).length - 1, 1, "no second copy");

  // 3. Another language: nothing is added, and the JavaScript is there to translate.
  const c = D.createJob({ repo: d, goal: "split in C", spec: "split", files: [{ path: "src/split.c", create: true }], check: "yes", parts: [P] });
  const csent = [];
  await D.runJob(c.id, { write: async (m, p) => (csent.push(p), { reply: { files: [{ path: "src/split.c", content: "int split(void) { return 0; }\n" }] }, tokens: { in: 10, out: 5 } }), poll: 20 });
  assert.equal(D.status(c.id).state, "passed");
  assert.equal(readFileSync(join(d, "src", "split.c"), "utf8"), "int split(void) { return 0; }\n", "nothing added to a C file");
  assert.equal(typeof csent[0].parts[0].referenceJavaScript, "string", "a C job still gets the JavaScript to translate");

  // 4. A job without parts is untouched.
  const n = D.createJob({ repo: d, goal: "plain", spec: "s", files: [{ path: "src/plain.mjs", create: true }], check: "yes" });
  await D.runJob(n.id, { write: async () => ({ reply: { files: [{ path: "src/plain.mjs", content: "export const x = 1;\n" }] }, tokens: { in: 10, out: 5 } }), poll: 20 });
  assert.equal(readFileSync(join(d, "src", "plain.mjs"), "utf8"), "export const x = 1;\n");
  console.log("parts-inject: ok");
} finally {
  cleanup();
}
