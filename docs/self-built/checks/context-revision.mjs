// Check: a revision keeps the job's read-only context. A revision that gave no context (delegate_update with only a
// new spec, say) used to turn each context entry into "[object Object]", so the local model got it as missing; a
// revision that gives context replaces it. Found on 2026-12-04 in the Haiku comparison: every revised job had lost
// SPEC.md and its tests.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { repo } from "./lib.mjs";

const D = await import("../../lib/delegate.js");
const { d, cleanup } = repo();
try {
  D.allowCheck(d, "unit", "node check.mjs", 30);
  writeFileSync(join(d, "SPEC.md"), "# spec\nadd returns the sum\n");
  writeFileSync(join(d, "notes.md"), "one\ntwo\nthree\nfour\n");
  const j = D.createJob({ repo: d, goal: "add", spec: "add returns a + b", files: [{ path: "src/calc.mjs" }], context: ["SPEC.md", "notes.md:2-3"], check: "unit" });
  const want = [{ path: "SPEC.md" }, { path: "notes.md", from: 2, to: 3 }];
  assert.deepEqual(D.readJob(j.id).context, want, "as made");

  D.updateJob(j.id, { spec: "add returns a + b, for numbers" });
  assert.deepEqual(D.readJob(j.id).context, want, "a revision that gives no context keeps it");
  const p = await D.packet(D.readJob(j.id));
  assert.deepEqual(p.context, [{ path: "SPEC.md", text: "# spec\nadd returns the sum\n" }, { path: "notes.md", lines: "2-3", text: "two\nthree" }], "the local model still gets the context after the revision");

  D.updateJob(j.id, { context: ["notes.md:1-1"] });
  assert.deepEqual(D.readJob(j.id).context, [{ path: "notes.md", from: 1, to: 1 }], "a revision that gives context replaces it");
  D.updateJob(j.id, { goal: "add two numbers" });
  assert.deepEqual(D.readJob(j.id).context, [{ path: "notes.md", from: 1, to: 1 }], "and the next revision keeps that");

  const none = D.createJob({ repo: d, goal: "none", spec: "s", files: [{ path: "src/other.mjs", create: true }], check: "unit" });
  D.updateJob(none.id, { spec: "s2" });
  assert.deepEqual(D.readJob(none.id).context, [], "a job without context stays without");
  console.log("context-revision: ok");
} finally {
  cleanup();
}
