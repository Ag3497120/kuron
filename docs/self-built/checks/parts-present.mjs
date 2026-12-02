// Check: in a JavaScript job, the verified JavaScript of each part the job names must be in the change. A reply that
// writes its own version instead is handed back before the check runs, saying so; a reply that copies the part
// (wrapped as a function with the part's parameters) goes on to the check and passes. In another language the part
// is translated, so its JavaScript is not looked for.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { repo } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { catalog } = await import("../../lib/modules/catalog.js");
const { named } = await import("../../lib/modules/practice.js");
const { specialize } = await import("../../lib/modules/families.js");
const P = "num.proportional-split{negative=floor-zero,allZero=reject,tie=first}@1";
const { F, choice } = named(catalog(), P);
const js = specialize(F, choice);
const own = "export function split(total, weights) {\n  const s = weights.reduce((a, b) => a + b, 0);\n  return weights.map((w) => Math.floor((total * w) / s));\n}\n";
const copied = "export function split(total, weights) {\n  return " + js + ";\n}\n";
const { d, cleanup } = repo();
try {
  writeFileSync(join(d, "check-split.mjs"), 'import { split } from "./src/split.mjs";\nconst got = JSON.stringify(split(100, [2, 1]));\nif (got !== "[67,33]") { console.error("AssertionError: split(100, [2, 1]) gave " + got); process.exit(1); }\n');
  D.allowCheck(d, "split", "node check-split.mjs", 30);
  const job = D.createJob({ repo: d, goal: "split", spec: "split(total, weights) gives the proportional integer split.", files: [{ path: "src/split.mjs", create: true }], check: "split", parts: [P] });
  const sent = [];
  await D.runJob(job.id, { write: async (m, p) => (sent.push(p), { reply: { files: [{ path: "src/split.mjs", content: p.previous ? copied : own }] }, tokens: { in: 10, out: 5 } }), poll: 20 });
  const s = D.status(job.id);
  assert.equal(s.state, "passed", JSON.stringify(s));
  assert.equal(s.attempt, "2/3", "the first reply was handed back, the second passed");
  const first = D.readJob(job.id).history[0];
  assert.ok(Array.isArray(first.problems) && first.problems.length === 1, "the first attempt is a problem, not a check: " + JSON.stringify(first));
  assert.ok(first.problems[0].startsWith("the verified JavaScript of part " + P + " is not in the change"), first.problems[0]);
  assert.deepEqual(sent[1].previous.problems, first.problems, "the local model is told");

  // Another language: the part is translated, so its JavaScript is not looked for.
  D.allowCheck(d, "yes", "true", 30);
  const c = D.createJob({ repo: d, goal: "split in C", spec: "split", files: [{ path: "src/split.c", create: true }], check: "yes", parts: [P] });
  await D.runJob(c.id, { write: async () => ({ reply: { files: [{ path: "src/split.c", content: "int split(void) { return 0; }\n" }] }, tokens: { in: 10, out: 5 } }), poll: 20 });
  assert.equal(D.status(c.id).state, "passed");
  assert.equal(D.status(c.id).attempt, "1/3", "no part check outside JavaScript");

  // A job without parts is not touched by the rule.
  const n = D.createJob({ repo: d, goal: "split", spec: "s", files: [{ path: "src/other.mjs", create: true }], check: "yes" });
  await D.runJob(n.id, { write: async () => ({ reply: { files: [{ path: "src/other.mjs", content: own }] }, tokens: { in: 10, out: 5 } }), poll: 20 });
  assert.equal(D.status(n.id).attempt, "1/3");
  console.log("parts-present: ok");
} finally {
  cleanup();
}
