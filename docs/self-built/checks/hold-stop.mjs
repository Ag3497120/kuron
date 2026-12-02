// Check: stop works on a job that needs the cloud model (it becomes stopped and says so), and a job that has passed
// stays passed when stopped.
import assert from "node:assert/strict";
import { repo } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, cleanup } = repo();
try {
  D.allowCheck(d, "ok", "true", 30);
  D.allowCheck(d, "bad", "false", 30);
  const write = (path) => async () => ({ reply: { files: [{ path, content: "export const n = 1;\n" }] }, tokens: { in: 1, out: 1 } });
  const a = D.createJob({ repo: d, goal: "a", spec: "write anything", files: [{ path: "src/a.mjs", create: true }], check: "bad", attempts: 1 });
  await D.runJob(a.id, { write: write("src/a.mjs"), poll: 20 });
  assert.equal(D.status(a.id).state, "needs-cloud");
  assert.equal(D.stop(a.id).state, "stopped", "a job that needs the cloud model can be stopped");
  assert.equal(D.readJob(a.id).state, "stopped");
  const b = D.createJob({ repo: d, goal: "b", spec: "write anything", files: [{ path: "src/b.mjs", create: true }], check: "ok", attempts: 1 });
  await D.runJob(b.id, { write: write("src/b.mjs"), poll: 20 });
  assert.equal(D.stop(b.id).state, "passed", "a passed job stays passed");
  console.log("hold-stop: ok");
} finally {
  cleanup();
}
process.exit(0);
