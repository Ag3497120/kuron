// Check: a reply cut at the local model's output limit is not asked again; the job goes to the cloud model at once
// and says why, and the files stay as they were.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repo, stub } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, cleanup } = repo();
try {
  D.allowCheck(d, "unit", "node check.mjs", 30);
  const job = D.createJob({ repo: d, goal: "add", spec: "add(a, b) returns a + b", files: [{ path: "src/calc.mjs", replace: stub }], check: "unit" });
  let calls = 0;
  await D.runJob(job.id, { write: async () => (calls++, { reply: null, cut: true, tokens: { in: 10, out: 8192 } }), poll: 20 });
  const s = D.status(job.id);
  assert.equal(s.state, "needs-cloud");
  assert.equal(calls, 1, "a reply cut at the limit is not asked again");
  assert.equal(s.needs.reason, "the local model's reply reached its output limit (8192 tokens) before it was complete; split the job into smaller ones (one file and about 300 lines of new code each) or give smaller regions");
  assert.deepEqual(s.local.tokens, { in: 10, out: 8192 });
  assert.equal(readFileSync(join(d, "src", "calc.mjs"), "utf8"), "// calculator\n" + stub);
  console.log("cut: ok");
} finally {
  cleanup();
}
