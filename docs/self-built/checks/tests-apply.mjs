// Check: Kuron writes the designer's tests next to the local model's change, so the check can run them; they stay
// when the job passes, and go back (are removed) when it fails or is undone, like the job's other files.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { repo, stub, answer } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, cleanup } = repo();
try {
  D.allowCheck(d, "has-test", "test -f test/a.test.js && grep -q MARK test/a.test.js && node check.mjs", 30);
  const spec = { repo: d, goal: "add", spec: "add(a, b) returns a + b", files: [{ path: "src/calc.mjs", replace: stub }], check: "has-test", tests: [{ path: "test/a.test.js", content: "// MARK\n" }] };
  const job = D.createJob(spec);
  await D.runJob(job.id, { write: async () => answer("return a + b;"), poll: 20 });
  assert.equal(D.status(job.id).state, "passed", "the check found the test file the job wrote");
  assert.equal(readFileSync(join(d, "test", "a.test.js"), "utf8"), "// MARK\n");
  D.undo(job.id);
  assert.ok(!existsSync(join(d, "test", "a.test.js")), "undo takes the test file away with the change");
  const failing = D.createJob(spec);
  await D.runJob(failing.id, { write: async () => answer("return a - b;"), poll: 20 });
  assert.equal(D.status(failing.id).state, "needs-cloud");
  assert.ok(!existsSync(join(d, "test", "a.test.js")), "a job that does not pass leaves no test file behind");
  assert.equal(readFileSync(join(d, "src", "calc.mjs"), "utf8"), "// calculator\n" + stub);
  console.log("tests-apply: ok");
} finally {
  cleanup();
}
