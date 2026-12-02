// Check: when a job's check keeps failing, the cloud model is handed the end of the check's last output, not only
// the first line that looks like an error (with the spec reporter that line was a passing test whose name held
// "errors", 12-01 cloud-compute).
//   node tail.mjs [1]   1: only that lastCheck keeps the tail of a failed check's output
import assert from "node:assert/strict";
import { repo, stub, answer } from "./lib.mjs";

const onlyFirst = process.argv[2] === "1";
const D = await import("../../lib/delegate.js");
const { d, cleanup } = repo();
try {
  D.allowCheck(d, "loud", "node -e \"for (let i = 0; i < 300; i++) console.log('ok passing line ' + i + ' rejects errors'); console.log('MARKER-FAILURE: expected 5, got 1'); process.exit(1)\"", 30);
  const job = D.createJob({ repo: d, goal: "add", spec: "add(a, b) returns a + b", files: [{ path: "src/calc.mjs", replace: stub }], check: "loud" });
  await D.runJob(job.id, { write: async () => answer("return a + b;"), poll: 20 });
  const s = D.status(job.id);
  assert.equal(s.state, "needs-cloud");
  assert.ok(typeof s.lastCheck.tail === "string" && s.lastCheck.tail.endsWith("MARKER-FAILURE: expected 5, got 1\n"), "lastCheck keeps the end of the failed check's output");
  assert.ok(s.lastCheck.tail.length <= 1500 && s.lastCheck.tail.length >= 1400, "about the last 1,500 characters: " + s.lastCheck.tail.length);
  if (!onlyFirst) {
    const head = "the check still fails after 3 attempts; the end of its last output:\n";
    assert.ok(s.needs.reason.startsWith(head), "reason: " + s.needs.reason.slice(0, 120));
    assert.equal(s.needs.reason.slice(head.length), s.lastCheck.tail);
    assert.ok("lastError" in s.needs && Array.isArray(s.needs.attempts), "lastError and attempts stay");
  }
  // A check that passes keeps no tail.
  D.allowCheck(d, "unit", "node check.mjs", 30);
  const ok = D.createJob({ repo: d, goal: "add", spec: "add(a, b) returns a + b", files: [{ path: "src/calc.mjs", replace: stub }], check: "unit" });
  await D.runJob(ok.id, { write: async () => answer("return a + b;"), poll: 20 });
  assert.equal(D.readJob(ok.id).lastCheck.tail ?? null, null);
  console.log("tail: ok" + (onlyFirst ? " (lastCheck only)" : ""));
} finally {
  cleanup();
}
