// Check: a job's status tells what its replies cost (local.cost, in dollars, added up over the job's replies; 0 when
// none was paid for, such as the local model's).
import assert from "node:assert/strict";
import { repo, stub, answer } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const cleanups = [];
const job = () => {
  const { d, cleanup } = repo();
  cleanups.push(cleanup);
  D.allowCheck(d, "unit", "node check.mjs", 30);
  return D.createJob({ repo: d, goal: "add two numbers", spec: "add(a, b) returns a + b", files: [{ path: "src/calc.mjs", replace: stub }], check: "unit" });
};
try {
  const a = job();
  assert.equal(D.status(a.id).local.cost, 0, "nothing is paid for before the first reply");
  let n = 0;
  await D.runJob(a.id, { poll: 20, write: async () => ({ ...answer(n++ ? "return a + b;" : "return a - b;"), cost: 0.25 }) });
  const s = D.status(a.id);
  assert.equal(s.state, "passed");
  assert.deepEqual(s.local, { model: "inkling-2-mini", calls: 2, tokens: { in: 20, out: 10 }, cost: 0.5 });
  const b = job();
  await D.runJob(b.id, { poll: 20, write: async () => answer("return a + b;") });
  assert.deepEqual(D.status(b.id).local, { model: "inkling-2-mini", calls: 1, tokens: { in: 10, out: 5 }, cost: 0 });
  console.log("status-cost: ok");
} finally {
  for (const c of cleanups) c();
}
