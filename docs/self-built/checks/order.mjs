// Check: jobs in one repository run one at a time in the order they were created, even when a newer job starts
// waiting for the lock first.
import assert from "node:assert/strict";
import { repo, sleep } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, cleanup } = repo();
try {
  D.allowCheck(d, "ok", "true", 30);
  const made = [];
  for (const n of [1, 2, 3]) {
    made.push(D.createJob({ repo: d, goal: "job " + n, spec: "write anything", files: [{ path: "src/f" + n + ".mjs", create: true }], check: "ok" }));
    await sleep(5);
  }
  const order = [];
  const write = (n) => async () => {
    order.push(n);
    await sleep(n === 1 ? 300 : 10);
    return { reply: { files: [{ path: "src/f" + n + ".mjs", content: "export const n = " + n + ";\n" }] }, tokens: { in: 1, out: 1 } };
  };
  const [a, b, c] = made;
  const r1 = D.runJob(a.id, { write: write(1), poll: 20 });
  const r3 = D.runJob(c.id, { write: write(3), poll: 20 }); // starts waiting before job 2
  const r2 = D.runJob(b.id, { write: write(2), poll: 20 });
  await Promise.all([r1, r2, r3]);
  assert.deepEqual(order, [1, 2, 3], "jobs of one repository run in the order they were created");
  for (const j of made) assert.equal(D.status(j.id).state, "passed");
  console.log("order: ok");
} finally {
  cleanup();
}
