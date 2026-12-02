// Check: when a job ends with a gap (needs-cloud, stopped or failed), the gap carries the time it ended (gap.at, an ISO
// time between the start and the end of the run); a passed job has no gap.
import assert from "node:assert/strict";
import { repo } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, cleanup } = repo();
try {
  D.allowCheck(d, "ok", "true", 30);
  D.allowCheck(d, "bad", "false", 30);
  const write = (path) => async () => ({ reply: { files: [{ path, content: "export const n = 1;\n" }] }, tokens: { in: 1, out: 1 } });
  const a = D.createJob({ repo: d, goal: "a", spec: "write anything", files: [{ path: "src/a.mjs", create: true }], check: "bad", attempts: 1 });
  const t0 = new Date().toISOString();
  await D.runJob(a.id, { write: write("src/a.mjs"), poll: 20 });
  const t1 = new Date().toISOString();
  const j = D.readJob(a.id);
  assert.equal(j.state, "needs-cloud");
  assert.equal(typeof j.gap?.at, "string", "the gap carries at");
  assert.ok(j.gap.at >= t0 && j.gap.at <= t1, "at is the time the job ended: " + j.gap.at);
  assert.ok(j.gap.reason.startsWith("the check still fails"), "the rest of the gap is as before");
  const b = D.createJob({ repo: d, goal: "b", spec: "write anything", files: [{ path: "src/b.mjs", create: true }], check: "ok", attempts: 1 });
  D.stop(a.id);
  await D.runJob(b.id, { write: write("src/b.mjs"), poll: 20 });
  assert.equal(D.readJob(b.id).state, "passed");
  assert.equal(D.readJob(b.id).gap, null, "a passed job has no gap");
  console.log("hold-at: ok");
} finally {
  cleanup();
}
process.exit(0);
