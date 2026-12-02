// Check: what the local model is sent carries the designer's tests (tests: [{path, content}]) when the job has any,
// and no tests key when it has none (also for a job written before tests existed).
import assert from "node:assert/strict";
import { repo, stub } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, cleanup } = repo();
try {
  D.allowCheck(d, "unit", "node check.mjs", 30);
  const spec = { repo: d, goal: "g", spec: "s", files: [{ path: "src/calc.mjs", replace: stub }], check: "unit" };
  const t1 = { path: "test/a.test.js", content: "// a\n" };
  const job = D.createJob({ ...spec, tests: [t1] });
  const p = await D.packet(D.readJob(job.id));
  assert.deepEqual(p.tests, [t1]);
  assert.equal(p.files[0].current, stub, "the regions are still sent as before");
  assert.match(p.check, /^unit: node check\.mjs$/);
  const plain = await D.packet(D.readJob(D.createJob(spec).id));
  assert.ok(!("tests" in plain), "a job without tests sends no tests key");
  const { tests, ...older } = D.readJob(D.createJob(spec).id);
  assert.ok(!("tests" in (await D.packet(older))), "a job from before tests existed sends no tests key");
  // What the packet already carried still goes: read-only context, parts, and what went wrong before.
  const q = await D.packet(D.readJob(D.createJob({ ...spec, context: ["check.mjs"], tests: [t1] }).id), { problems: ["x"] });
  assert.deepEqual(q.previous, { problems: ["x"] });
  assert.equal(q.context[0].path, "check.mjs");
  assert.match(q.context[0].text, /AssertionError/);
  assert.deepEqual(q.parts, []);
  assert.deepEqual(q.tests, [t1]);
  console.log("tests-packet: ok");
} finally {
  cleanup();
}
