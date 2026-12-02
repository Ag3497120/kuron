// Check: runCheck(repo, check, signal, tests) puts the job's test paths where the command says {tests}, each in single
// quotes, separated by spaces; a command without {tests} runs as written.
import assert from "node:assert/strict";
import { repo } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, cleanup } = repo();
try {
  const a = await D.runCheck(d, { run: "printf '%s|' {tests}", timeoutSec: 10 }, undefined, ["test/a b.js", "test/it's.js"]);
  assert.equal(a.exit, 0);
  assert.equal(a.output, "test/a b.js|test/it's.js|");
  const b = await D.runCheck(d, { run: "printf '%s|' {tests} {tests}", timeoutSec: 10 }, undefined, ["x.js"]);
  assert.equal(b.output, "x.js|x.js|");
  const c = await D.runCheck(d, { run: "echo hi", timeoutSec: 10 });
  assert.equal(c.output, "hi\n");
  const e = await D.runCheck(d, { run: "exit 3", timeoutSec: 10 }, undefined, ["x.js"]);
  assert.equal(e.exit, 3);
  console.log("runcheck: ok");
} finally {
  cleanup();
}
