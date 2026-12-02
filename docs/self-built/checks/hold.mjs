// Check: a job that needs the cloud model holds the jobs created after it in the same repository, as long as they
// were created before it went needs-cloud: they wait until it is revised and passes, or until it is stopped, and stop
// works on a job that needs the cloud model (12-02: the designer "stopped" such a job, stop did nothing, and a later
// job ran before the file it builds on existed). A job created after the failure, a job of another repository, and
// any job behind a needs-cloud job without gap.at (written by an older Kuron) do not wait.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repo, sleep } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, cleanup } = repo();
const d2 = mkdtempSync(join(tmpdir(), "kuron-check-repo2-"));
mkdirSync(join(d2, "src"));
try {
  D.allowCheck(d, "ok", "true", 30);
  D.allowCheck(d, "bad", "false", 30);
  D.allowCheck(d2, "ok", "true", 30);
  const order = [];
  const write = (n, path) => async () => {
    order.push(n);
    return { reply: { files: [{ path, content: "export const n = " + n + ";\n" }] }, tokens: { in: 1, out: 1 } };
  };
  const job = (dir, n, check) => D.createJob({ repo: dir, goal: "job " + n, spec: "write anything", files: [{ path: "src/f" + n + ".mjs", create: true }], check, attempts: 1 });

  // 1. Revised and passing releases the jobs after it.
  const j1 = job(d, 1, "bad");
  await sleep(5);
  const j2 = job(d, 2, "ok");
  await D.runJob(j1.id, { write: write(1, "src/f1.mjs"), poll: 20 });
  assert.equal(D.status(j1.id).state, "needs-cloud");
  const r2 = D.runJob(j2.id, { write: write(2, "src/f2.mjs"), poll: 20 });
  await sleep(500);
  assert.deepEqual(order, [1], "job 2 waits while job 1 needs the cloud model");
  assert.equal(D.status(j2.id).state, "queued");
  D.updateJob(j1.id, { check: "ok" });
  await D.runJob(j1.id, { write: write(1, "src/f1.mjs"), poll: 20 });
  assert.equal(D.status(j1.id).state, "passed");
  await r2;
  assert.equal(D.status(j2.id).state, "passed");
  assert.deepEqual(order, [1, 1, 2], "job 2 runs once job 1 has passed");

  // 2. Stopping a job that needs the cloud model releases the jobs after it; another repository never waits.
  const j3 = job(d, 3, "bad");
  await sleep(5);
  const j4 = job(d, 4, "ok");
  await D.runJob(j3.id, { write: write(3, "src/f3.mjs"), poll: 20 });
  assert.equal(D.status(j3.id).state, "needs-cloud");
  const r4 = D.runJob(j4.id, { write: write(4, "src/f4.mjs"), poll: 20 });
  const j5 = job(d2, 5, "ok");
  await D.runJob(j5.id, { write: write(5, "src/f5.mjs"), poll: 20 });
  assert.equal(D.status(j5.id).state, "passed", "a job of another repository does not wait");
  await sleep(500);
  assert.deepEqual(order, [1, 1, 2, 3, 5], "job 4 waits while job 3 needs the cloud model");
  assert.equal(D.stop(j3.id).state, "stopped", "stop works on a job that needs the cloud model");
  await r4;
  assert.equal(D.status(j4.id).state, "passed");
  assert.deepEqual(order, [1, 1, 2, 3, 5, 4]);

  // 3. A job created after an older job went needs-cloud does not wait for it (the designer knew of the failure and
  // made a new plan; the old job may be left behind), and neither does a needs-cloud job without gap.at (older Kuron).
  const j6 = job(d, 6, "bad");
  await D.runJob(j6.id, { write: write(6, "src/f6.mjs"), poll: 20 });
  assert.equal(D.status(j6.id).state, "needs-cloud");
  await sleep(5);
  const j7 = job(d, 7, "ok");
  await D.runJob(j7.id, { write: write(7, "src/f7.mjs"), poll: 20 });
  assert.equal(D.status(j7.id).state, "passed", "a job made after the failure does not wait for the job left behind");
  const j8 = job(d, 8, "ok");
  const left = D.readJob(j6.id);
  // A needs-cloud job written by an older Kuron has no gap.at.
  writeFileSync(join(D.delegateDir(), "jobs", j6.id, "job.json"), JSON.stringify({ ...left, gap: { reason: left.gap.reason }, created: "2000-01-01T00:00:00.000Z" }, null, 1));
  await D.runJob(j8.id, { write: write(8, "src/f8.mjs"), poll: 20 });
  assert.equal(D.status(j8.id).state, "passed", "a needs-cloud job without gap.at holds nobody");
  assert.deepEqual(order, [1, 1, 2, 3, 5, 4, 6, 7, 8]);
  console.log("hold: ok");
} finally {
  cleanup();
  rmSync(d2, { recursive: true, force: true });
}
process.exit(0);
