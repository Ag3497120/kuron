// Check: a job's check runs with the job's own test paths, so a command such as "node {tests}" runs the designer's
// test; the first attempt fails it, the second passes.
import assert from "node:assert/strict";
import { repo, stub, answer } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, cleanup } = repo();
try {
  D.allowCheck(d, "own", "node {tests}", 30);
  const own = { path: "test/own.mjs", content: 'import { add } from "../src/calc.mjs";\nif (add(2, 3) !== 5) { console.error("AssertionError: the designer\'s test"); process.exit(1); }\n' };
  const job = D.createJob({ repo: d, goal: "add", spec: "add(a, b) returns a + b", files: [{ path: "src/calc.mjs", replace: stub }], check: "own", tests: [own] });
  await D.runJob(job.id, { write: async (m, p) => answer(p.previous ? "return a + b;" : "return a - b;"), poll: 20 });
  const s = D.status(job.id);
  assert.equal(s.state, "passed", JSON.stringify(s));
  assert.equal(s.attempt, "2/3", "the first attempt failed the designer's test, the second passed");
  console.log("tests-run: ok");
} finally {
  cleanup();
}
