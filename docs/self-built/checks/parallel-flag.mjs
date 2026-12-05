// Check: a job can be marked parallel: true when it is made (it may then run beside the repository's other parallel
// jobs whose files it does not share); any other value, or none, is false. A revision keeps the mark.
import assert from "node:assert/strict";
import { repo } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, cleanup } = repo();
try {
  D.allowCheck(d, "unit", "node check.mjs", 30);
  let n = 0;
  const make = (extra) => D.createJob({ repo: d, goal: "job " + ++n, spec: "write anything", files: [{ path: "src/p" + n + ".mjs", create: true }], check: "unit", ...extra });
  const p = make({ parallel: true });
  assert.equal(p.parallel, true);
  assert.equal(D.readJob(p.id).parallel, true, "the mark is kept with the job");
  for (const v of [undefined, false, "true", 1, null, {}]) {
    const j = make(v === undefined ? {} : { parallel: v });
    assert.equal(j.parallel, false, "parallel: " + JSON.stringify(v));
  }
  const revised = D.updateJob(p.id, { spec: "write anything else" });
  assert.equal(revised.parallel, true, "a revision keeps the mark");
  console.log("parallel-flag: ok");
} finally {
  cleanup();
}
