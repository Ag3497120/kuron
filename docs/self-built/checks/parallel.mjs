// Check: jobs of one repository take turns through lock files in .kuron/delegate-locks/, one per running job. A job
// made with parallel: true runs beside other parallel jobs whose files it does not share, without waiting for its
// turn or for an older job that waits for the cloud model; a job without the mark runs alone, as before. A lock left
// by a process that is gone does not hold anyone up and is removed, and every job removes its own lock when it ends.
import assert from "node:assert/strict";
import { existsSync, readdirSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { repo, sleep } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, cleanup } = repo();
const locks = join(d, ".kuron", "delegate-locks");
const runs = []; // when each job's writer was busy
const writer = (name, path, ms) => async () => {
  const s = Date.now();
  await sleep(ms);
  runs.push({ name, s, e: Date.now() });
  return { reply: { files: [{ path, content: "export const name = " + JSON.stringify(name) + ";\n" }] }, tokens: { in: 1, out: 1 } };
};
const span = (name) => runs.find((r) => r.name === name);
const overlap = (a, b) => span(a).s < span(b).e && span(b).s < span(a).e;
const make = (name, path, extra = {}) => D.createJob({ repo: d, goal: name, spec: "write anything", files: [{ path, create: true }], check: "ok", ...extra });
const run = (job, name, path, ms) => D.runJob(job.id, { write: writer(name, path, ms), poll: 20 });

try {
  D.allowCheck(d, "ok", "true", 30);

  // 1. Parallel jobs with files of their own run at the same time.
  {
    const a = make("p1", "src/p1.mjs", { parallel: true });
    const b = make("p2", "src/p2.mjs", { parallel: true });
    const c = make("p3", "src/p3.mjs", { parallel: true });
    await Promise.all([run(a, "p1", "src/p1.mjs", 600), run(b, "p2", "src/p2.mjs", 600), run(c, "p3", "src/p3.mjs", 600)]);
    for (const j of [a, b, c]) assert.equal(D.readJob(j.id).state, "passed");
    assert.ok(overlap("p1", "p2") && overlap("p2", "p3") && overlap("p1", "p3"), "parallel jobs with their own files ran together: " + JSON.stringify(runs));
  }

  // 2. Two parallel jobs that write the same file never run at the same time.
  {
    const a = make("q1", "src/q.mjs", { parallel: true });
    const b = make("q2", "src/q.mjs", { parallel: true });
    const r1 = run(a, "q1", "src/q.mjs", 500);
    const r2 = run(b, "q2", "src/q.mjs", 50);
    await Promise.all([r1, r2]);
    assert.equal(D.readJob(a.id).state, "passed");
    assert.ok(!span("q2") || !overlap("q1", "q2"), "jobs that share a file did not run together");
    assert.equal(readFileSync(join(d, "src/q.mjs"), "utf8"), 'export const name = "q1";\n', "the first job's file was not written over");
  }

  // 3. A job without the mark waits for a running parallel job, and a parallel job waits for a running job without it.
  {
    const a = make("r1", "src/r1.mjs", { parallel: true });
    const b = make("s2", "src/s2.mjs");
    const r1 = run(a, "r1", "src/r1.mjs", 600);
    const r2 = run(b, "s2", "src/s2.mjs", 50);
    await Promise.all([r1, r2]);
    assert.ok(!overlap("r1", "s2") && span("s2").s >= span("r1").e, "a job without the mark ran after the parallel one");
    const c = make("s3", "src/s3.mjs");
    const e = make("p4", "src/p4.mjs", { parallel: true });
    const r3 = run(c, "s3", "src/s3.mjs", 600);
    const r4 = run(e, "p4", "src/p4.mjs", 50);
    await Promise.all([r3, r4]);
    assert.ok(!overlap("s3", "p4") && span("p4").s >= span("s3").e, "a parallel job ran after the job without the mark");
    for (const j of [a, b, c, e]) assert.equal(D.readJob(j.id).state, "passed");
  }

  // 4. A parallel job made before an older job went to the cloud model does not wait for that job.
  {
    const n = make("n1", "src/n1.mjs");
    const p = make("p5", "src/p5.mjs", { parallel: true });
    await sleep(5);
    await D.runJob(n.id, { write: async () => ({ reply: { blocked: "the rule is not given" }, tokens: { in: 1, out: 1 } }), poll: 20 });
    assert.equal(D.readJob(n.id).state, "needs-cloud");
    assert.ok(D.readJob(n.id).gap.at > p.created);
    const done = await Promise.race([run(p, "p5", "src/p5.mjs", 10).then(() => "done"), sleep(1500).then(() => "waiting")]);
    assert.equal(done, "done", "the parallel job ran without waiting for the older needs-cloud job");
    assert.equal(D.readJob(p.id).state, "passed");
    D.stop(n.id);
  }

  // 5. A lock left by a process that is gone holds nobody up, and it is removed.
  {
    const gone = spawnSync(process.execPath, ["-e", ""]).pid;
    mkdirSync(locks, { recursive: true });
    writeFileSync(join(locks, "aaaaaaaaaaaa.json"), JSON.stringify({ pid: gone, job: "aaaaaaaaaaaa", parallel: false, files: ["src/s7.mjs"] }));
    const s = make("s7", "src/s7.mjs");
    const done = await Promise.race([run(s, "s7", "src/s7.mjs", 10).then(() => "done"), sleep(1500).then(() => "waiting")]);
    assert.equal(done, "done", "a lock of a process that is gone did not hold the job up");
    assert.ok(!existsSync(join(locks, "aaaaaaaaaaaa.json")), "that lock was removed");
  }

  // 6. Every job removed its own lock; the old single lock file is not used.
  assert.deepEqual(existsSync(locks) ? readdirSync(locks) : [], [], "no lock is left behind");
  assert.ok(!existsSync(join(d, ".kuron", "delegate.lock")), "the old .kuron/delegate.lock is not used");
  console.log("parallel: ok");
} finally {
  cleanup();
}
