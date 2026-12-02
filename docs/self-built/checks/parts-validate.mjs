// Check: a job's parts are checked when the job is made: each must name a concrete part of the catalog, at most 6.
import assert from "node:assert/strict";
import { repo, stub } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, cleanup } = repo();
try {
  D.allowCheck(d, "unit", "node check.mjs", 30);
  const spec = { repo: d, goal: "g", spec: "s", files: [{ path: "src/calc.mjs", replace: stub }], check: "unit" };
  const good = "num.proportional-split{negative=floor-zero,allZero=reject,tie=first}@1";
  const other = "k.bill.tier-rate{rate=graduated,negative=reject,quantity=none,empty=reject,round=half-even,failure=error}@1";
  const job = D.createJob({ ...spec, parts: [good, other] });
  assert.deepEqual(D.readJob(job.id).parts, [good, other]);
  assert.deepEqual(D.readJob(D.createJob(spec).id).parts, [], "no parts: an empty list");
  assert.deepEqual(D.readJob(D.createJob({ ...spec, parts: null }).id).parts, [], "null: an empty list");
  const bad = good.replaceAll(",", ";");
  assert.throws(() => D.createJob({ ...spec, parts: [good, bad] }), (e) => e.message.startsWith("parts: No concrete part " + bad));
  const many = "parts: up to 6 catalog part names, each id{axis=option}@version";
  assert.throws(() => D.createJob({ ...spec, parts: Array(7).fill(good) }), { message: many });
  assert.throws(() => D.createJob({ ...spec, parts: good }), { message: many });
  assert.throws(() => D.createJob({ ...spec, parts: [42] }), { message: many });
  // A revision's parts are checked the same way.
  assert.throws(() => D.updateJob(job.id, { parts: [bad] }), (e) => e.message.startsWith("parts: No concrete part " + bad));
  D.updateJob(job.id, { parts: [other] });
  assert.deepEqual(D.readJob(job.id).parts, [other]);
  console.log("parts-validate: ok");
} finally {
  cleanup();
}
