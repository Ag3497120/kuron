// Check: a job keeps its tests; the backup marks each test file as new (null); a revision may rewrite their content
// but not add a test file the job did not start with; a job written before tests existed still revises.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { repo, stub } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, jobs, cleanup } = repo();
try {
  D.allowCheck(d, "unit", "node check.mjs", 30);
  const spec = { repo: d, goal: "g", spec: "s", files: [{ path: "src/calc.mjs", replace: stub }], check: "unit" };
  const t1 = { path: "test/a.test.js", content: "// a\n" };
  const job = D.createJob({ ...spec, tests: [t1] });
  const backup = JSON.parse(readFileSync(join(jobs, "jobs", job.id, "backup.json"), "utf8"));
  assert.deepEqual(backup, { "src/calc.mjs": "// calculator\n" + stub, "test/a.test.js": null }, "a test file is new: its backup is null");
  assert.deepEqual(D.readJob(job.id).tests, [t1]);
  D.updateJob(job.id, { tests: [{ path: "test/a.test.js", content: "// a2\n" }] });
  assert.deepEqual(D.readJob(job.id).tests, [{ path: "test/a.test.js", content: "// a2\n" }]);
  assert.equal(D.readJob(job.id).revision, 2);
  D.updateJob(job.id, { spec: "s2" });
  assert.deepEqual(D.readJob(job.id).tests, [{ path: "test/a.test.js", content: "// a2\n" }], "a revision without tests keeps them");
  // Since 12-02 a revision may add a test file; it is new, so its backup is null.
  D.updateJob(job.id, { tests: [{ path: "test/a.test.js", content: "// a2\n" }, { path: "test/b.test.js", content: "x" }] });
  assert.equal(JSON.parse(readFileSync(join(jobs, "jobs", job.id, "backup.json"), "utf8"))["test/b.test.js"], null, "a test added in a revision is new: its backup is null");
  // A job written before tests existed has no tests in job.json; it can still be revised.
  const old = D.createJob(spec);
  const p = join(jobs, "jobs", old.id, "job.json");
  const j = JSON.parse(readFileSync(p, "utf8"));
  delete j.tests;
  writeFileSync(p, JSON.stringify(j));
  D.updateJob(old.id, { spec: "s3" });
  assert.deepEqual(D.readJob(old.id).tests, []);
  console.log("tests-job: ok");
} finally {
  cleanup();
}
