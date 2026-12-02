// Check: a revision may add files and tests, whose backup is taken when they are added; a revision that is refused
// adds nothing; a job is revised three times at most (revision 4 is the last).
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { repo, stub } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, jobs, cleanup } = repo();
try {
  D.allowCheck(d, "unit", "node check.mjs", 30);
  writeFileSync(join(d, "src", "other.mjs"), "export const x = 1;\n");
  const backupOf = (id) => JSON.parse(readFileSync(join(jobs, "jobs", id, "backup.json"), "utf8"));
  const calc = { path: "src/calc.mjs", replace: stub };
  const job = D.createJob({ repo: d, goal: "g", spec: "s", files: [calc], check: "unit" });
  assert.deepEqual(backupOf(job.id), { "src/calc.mjs": "// calculator\n" + stub });

  // 1. An existing file added in a revision: its backup is its text at that moment.
  D.updateJob(job.id, { files: [calc, { path: "src/other.mjs" }] });
  assert.equal(D.readJob(job.id).revision, 2);
  assert.deepEqual(D.readJob(job.id).files.map((f) => f.path), ["src/calc.mjs", "src/other.mjs"]);
  assert.equal(backupOf(job.id)["src/other.mjs"], "export const x = 1;\n");

  // 2. A new file (create: true) and a new test: their backup is null; what the backup held stays.
  D.updateJob(job.id, { files: [calc, { path: "src/new.mjs", create: true }], tests: [{ path: "test/n.test.js", content: "// n\n" }] });
  assert.equal(D.readJob(job.id).revision, 3);
  assert.deepEqual(backupOf(job.id), { "src/calc.mjs": "// calculator\n" + stub, "src/other.mjs": "export const x = 1;\n", "src/new.mjs": null, "test/n.test.js": null });
  assert.deepEqual(D.readJob(job.id).tests, [{ path: "test/n.test.js", content: "// n\n" }]);

  // 3. A revision that is refused (a file that does not exist and is not created) adds nothing.
  assert.throws(() => D.updateJob(job.id, { files: [calc, { path: "src/missing.mjs" }] }));
  assert.equal("src/missing.mjs" in backupOf(job.id), false);
  assert.equal(D.readJob(job.id).revision, 3);

  // 4. Three revisions at most.
  D.updateJob(job.id, { spec: "s4" });
  assert.equal(D.readJob(job.id).revision, 4);
  assert.throws(() => D.updateJob(job.id, { spec: "s5" }), { message: "Job " + job.id + " has been revised 3 times, the most Kuron accepts; stop it with delegate_stop and tell the person what still fails" });
  assert.equal(D.readJob(job.id).revision, 4);
  assert.equal(D.readJob(job.id).spec, "s4");

  // 5. A job that has ended still says so first.
  const done = D.createJob({ repo: d, goal: "g", spec: "s", files: [calc], check: "unit" });
  const p = join(jobs, "jobs", done.id, "job.json");
  writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, "utf8")), state: "passed" }));
  assert.throws(() => D.updateJob(done.id, { spec: "x" }), { message: "Job " + done.id + " has ended (passed)" });
  console.log("update-files: ok");
} finally {
  cleanup();
}
