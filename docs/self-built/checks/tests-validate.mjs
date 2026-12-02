// Check: validate() accepts tests the designer wrote ({path, content}), and a check whose command holds {tests} needs them.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { repo, stub } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, cleanup } = repo();
try {
  D.allowCheck(d, "unit", "node check.mjs", 30);
  D.allowCheck(d, "own", "node --test {tests}", 30);
  const spec = { repo: d, goal: "g", spec: "s", files: [{ path: "src/calc.mjs" }], check: "unit" };
  const t1 = { path: "test/a.test.js", content: "// a\n" };
  assert.deepEqual(D.validate({ ...spec, tests: [t1] }).tests, [t1]);
  assert.deepEqual(D.validate(spec).tests, [], "no tests given: an empty list");
  assert.deepEqual(D.validate({ ...spec, tests: null }).tests, [], "null: no tests");
  assert.deepEqual(D.validate({ ...spec, check: "own", tests: [t1] }).tests, [t1]);
  assert.throws(() => D.validate({ ...spec, tests: "x" }), /tests: up to 6 entries \{path, content\}/);
  assert.throws(() => D.validate({ ...spec, tests: Array.from({ length: 7 }, (_, i) => ({ path: "test/t" + i + ".js", content: "x" })) }), /tests: up to 6 entries \{path, content\}/);
  assert.throws(() => D.validate({ ...spec, tests: [{ path: "../x.js", content: "x" }] }), /leaves the repository/);
  assert.throws(() => D.validate({ ...spec, tests: [{ path: "test/b.js", content: "  " }] }), /is required/);
  assert.throws(() => D.validate({ ...spec, tests: [{ path: "test/b.js", content: "x".repeat(12001) }] }), /is longer than 12000 characters/);
  assert.throws(() => D.validate({ ...spec, tests: [{ path: "check.mjs", content: "x" }] }), /check\.mjs already exists; a test file is new, so give another path/);
  assert.throws(() => D.validate({ ...spec, files: [{ path: "src/new.mjs", create: true }], tests: [{ path: "src/new.mjs", content: "x" }] }), /a path appears twice/);
  assert.throws(() => D.validate({ ...spec, tests: [t1, t1] }), /a path appears twice/);
  assert.throws(() => D.validate({ ...spec, check: "own" }), /check own runs the job's own tests \(\{tests\}\); give tests, or pick another check/);
  // A revision: an attempt left the file on disk, but it was not there when the job began (the base says null).
  writeFileSync(join(d, "test", "a.test.js"), "// a\n");
  const base = { "src/calc.mjs": "// calculator\n" + stub, "test/a.test.js": null };
  assert.deepEqual(D.validate({ ...spec, tests: [t1] }, base).tests, [t1]);
  assert.throws(() => D.validate({ ...spec, tests: [t1] }), /test\/a\.test\.js already exists; a test file is new, so give another path/);
  console.log("tests-validate: ok");
} finally {
  cleanup();
}
