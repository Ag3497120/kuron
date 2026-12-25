import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const temp = (t, name) => {
  const d = mkdtempSync(join(tmpdir(), "kuron-" + name + "-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
};
const stub = "export function add(a, b) {\n  return 0;\n}\n";
// A small repository with one function to write and a check a person allowed.
async function repo(t, check = "node check.mjs") {
  process.env.KURON_DELEGATE_DIR = temp(t, "jobs");
  const d = temp(t, "repo");
  mkdirSync(join(d, "src"));
  writeFileSync(join(d, "src", "calc.mjs"), "// calculator\n" + stub);
  writeFileSync(join(d, "check.mjs"), 'import { add } from "./src/calc.mjs";\nif (add(2, 3) !== 5) { console.error("AssertionError: add(2, 3) gave " + add(2, 3) + ", expected 5"); process.exit(1); }\n');
  const D = await import("../lib/delegate.js");
  D.allowCheck(d, "unit", check, 30);
  return { d, D, spec: { repo: d, goal: "add two numbers", spec: "add(a, b) returns a + b", files: [{ path: "src/calc.mjs", replace: stub }], check: "unit" } };
}
const answer = (body) => ({ reply: { files: [{ path: "src/calc.mjs", content: "export function add(a, b) {\n  " + body + "\n}\n" }] }, tokens: { in: 10, out: 5 } });

test("a delegated change is kept only when the allowed check passes, after the check's output goes back to the local model", async (t) => {
  const { d, D, spec } = await repo(t);
  const seen = [];
  const write = async (model, p) => {
    seen.push(p);
    return answer(p.previous ? "return a + b;" : "return a - b;");
  };
  const job = D.createJob(spec);
  await D.runJob(job.id, { write, poll: 20 });
  const s = D.status(job.id);
  assert.equal(s.state, "passed");
  assert.equal(s.attempt, "2/3");
  assert.match(readFileSync(join(d, "src", "calc.mjs"), "utf8"), /^\/\/ calculator\nexport function add\(a, b\) \{\n  return a \+ b;/);
  // The second attempt was told what the check said, and saw the region it may change — never the whole repository.
  assert.match(seen[1].previous.check.output, /expected 5/);
  assert.equal(seen[0].files[0].current, stub);
  assert.match(D.diff(job.id), /-  return 0;\n\+  return a \+ b;/);
  D.undo(job.id);
  assert.equal(readFileSync(join(d, "src", "calc.mjs"), "utf8"), "// calculator\n" + stub);
});

test("the local model can say it is blocked; the files go back and the job waits for the cloud model", async (t) => {
  const { d, D, spec } = await repo(t);
  const job = D.createJob(spec);
  await D.runJob(job.id, { write: async () => ({ reply: { blocked: "the rounding rule is not given" }, tokens: { in: 1, out: 1 } }), poll: 20 });
  const s = D.status(job.id);
  assert.equal(s.state, "needs-cloud");
  assert.match(s.needs.reason, /rounding rule/);
  assert.equal(readFileSync(join(d, "src", "calc.mjs"), "utf8"), "// calculator\n" + stub);
  // The cloud model answers with a new revision, and the work resumes.
  D.updateJob(job.id, { spec: "add(a, b) returns a + b; no rounding" });
  await D.runJob(job.id, { write: async () => answer("return a + b;"), poll: 20 });
  assert.equal(D.status(job.id).state, "passed");
  assert.equal(D.status(job.id).revision, 2);
});

test("a new revision stops the local model mid-way and the work starts again on it", async (t) => {
  const { D, spec } = await repo(t);
  const job = D.createJob(spec);
  const revisions = [];
  const write = (model, p, signal) =>
    new Promise((resolve, reject) => {
      revisions.push(p.spec);
      if (p.spec.includes("v2")) return resolve(answer("return a + b;"));
      // The first call would go on for a long time; only the revision ends it.
      signal.addEventListener("abort", () => reject(Object.assign(Error("aborted"), { name: "AbortError" })), { once: true });
    });
  const running = D.runJob(job.id, { write, poll: 20 });
  await new Promise((r) => setTimeout(r, 120));
  D.updateJob(job.id, { spec: "v2: add(a, b) returns a + b" });
  await running;
  assert.equal(D.status(job.id).state, "passed");
  assert.deepEqual(revisions, ["add(a, b) returns a + b", "v2: add(a, b) returns a + b"]);
});

test("only checks a person allowed can run, and paths stay inside the repository", async (t) => {
  const { D, spec } = await repo(t);
  assert.throws(() => D.createJob({ ...spec, check: "rm" }), /one of the checks configured/);
  assert.throws(() => D.createJob({ ...spec, files: [{ path: "../outside.mjs", create: true }] }), /leaves the repository/);
  assert.throws(() => D.createJob({ ...spec, files: [{ path: "src/calc.mjs", replace: "not there" }] }), /exactly once/);
  assert.ok(!D.DELEGATE_TOOLS.some((tool) => /allow/.test(tool.name)), "models get no tool to add a check");
});

test("a file edited by somebody else while the job runs is never written over", async (t) => {
  // The check stands in for a person editing the file at the same moment, then fails.
  const { d, D, spec } = await repo(t, "node -e \"require('fs').writeFileSync('src/calc.mjs','// edited by hand\\n')\" && exit 1");
  const job = D.createJob(spec);
  await D.runJob(job.id, { write: async () => answer("return a + b;"), poll: 20 });
  assert.equal(D.status(job.id).state, "stopped");
  assert.equal(readFileSync(join(d, "src", "calc.mjs"), "utf8"), "// edited by hand\n");
});

test("a large file is never handed over whole, and a local model that does not answer hands the job back to the cloud", async (t) => {
  const { d, D, spec } = await repo(t);
  // Measured on VXRuntime: a 40 KB file asked back whole never returned. The designer is told to give a region.
  writeFileSync(join(d, "src", "big.mjs"), "// filler\n".repeat(2000));
  assert.throws(() => D.createJob({ ...spec, files: [{ path: "src/big.mjs" }] }), /src\/big\.mjs is 20 KB, too long for the local model to write back whole; give lines/);
  assert.throws(() => D.createJob({ ...spec, files: [{ path: "src/big.mjs", replace: "// filler\n".repeat(1700) }] }), /replace \(the region the local model rewrites; pick a smaller one/);
  // Not answering is not the local model failing the check: nothing is retried, the files stay, and the cloud hears why.
  const job = D.createJob(spec);
  let calls = 0;
  await D.runJob(job.id, { write: async () => (calls++, Promise.reject(Error("the local model took longer than 15 minutes"))), poll: 20 });
  const s = D.status(job.id);
  assert.equal(s.state, "needs-cloud");
  assert.equal(calls, 1);
  assert.match(s.needs.reason, /did not answer \(the local model took longer than 15 minutes\)\. What it was sent came to about \d+ thousand characters/);
  assert.equal(readFileSync(join(d, "src", "calc.mjs"), "utf8"), "// calculator\n" + stub);
});

test("a region can be named by its line numbers, so the designer never copies code out", async (t) => {
  const { d, D, spec } = await repo(t);
  // src/calc.mjs: line 1 the comment, lines 2-4 the function.
  const job = D.createJob({ ...spec, files: [{ path: "src/calc.mjs", lines: "2-4" }] });
  assert.equal(D.readJob(job.id).files[0].region, stub);
  const seen = [];
  // The reply leaves off the final line break; the region's own break is kept.
  await D.runJob(job.id, { write: async (m, p) => (seen.push(p), { reply: { files: [{ path: "src/calc.mjs", content: "export function add(a, b) {\n  return a + b;\n}" }] }, tokens: { in: 1, out: 1 } }), poll: 20 });
  assert.equal(D.status(job.id).state, "passed");
  assert.equal(seen[0].files[0].current, stub, "the local model sees exactly those lines");
  assert.equal(readFileSync(join(d, "src", "calc.mjs"), "utf8"), "// calculator\nexport function add(a, b) {\n  return a + b;\n}\n");
  assert.throws(() => D.createJob({ ...spec, files: [{ path: "src/calc.mjs", lines: "3-9" }] }), /lines 3-9 are outside the file's lines 1-4/);
  assert.throws(() => D.createJob({ ...spec, files: [{ path: "src/calc.mjs", lines: "two to four" }] }), /lines is "first-last"/);
  writeFileSync(join(d, "src", "twice.mjs"), "x = 1;\nx = 1;\n");
  assert.throws(() => D.createJob({ ...spec, files: [{ path: "src/twice.mjs", lines: "2-2" }] }), /also appears elsewhere in the file; widen the range/);
});

test("after a failed attempt the writer may draw several answers; the first that passes is kept, and only later draws are random", async (t) => {
  const { d, D, spec } = await repo(t);
  const job = D.createJob({ ...spec, candidates: 3 });
  const asked = [];
  // attempt 1 and the first draw of attempt 2 are wrong; the second draw of attempt 2 is right
  const write = async (m, p, s, o) => (asked.push(o), answer(asked.length === 3 ? "return a + b;" : "return a - b;"));
  await D.runJob(job.id, { write, poll: 20 });
  const s = D.status(job.id);
  assert.equal(s.state, "passed");
  assert.equal(s.attempt, "2/3");
  assert.equal(asked.length, 3, "the third draw was never asked for");
  assert.deepEqual(asked.map((o) => o.temperature > 0), [false, false, true]);
  assert.ok(asked[2].seed != null);
  assert.match(readFileSync(join(d, "src", "calc.mjs"), "utf8"), /return a \+ b;/);
  // without candidates, one answer per attempt, all at temperature 0, as before
  const { D: D2, spec: spec2 } = await repo(t);
  const plain = D2.createJob(spec2);
  const seen = [];
  await D2.runJob(plain.id, { write: async (m, p, s, o) => (seen.push(o), answer("return a - b;")), poll: 20 });
  assert.equal(D2.status(plain.id).state, "needs-cloud");
  assert.deepEqual(seen.map((o) => o.temperature), [0, 0, 0]);
});

test("a revision hands the writer its last failed answer and the designer's note", async (t) => {
  const { D, spec } = await repo(t);
  const job = D.createJob(spec);
  await D.runJob(job.id, { write: async () => answer("return a - b;"), poll: 20 });
  assert.equal(D.status(job.id).state, "needs-cloud");
  D.updateJob(job.id, { spec: "add(a, b) returns a + b (the sum, not the difference)", note: "you subtracted" });
  const seen = [];
  await D.runJob(job.id, { write: async (m, p) => (seen.push(p), answer("return a + b;")), poll: 20 });
  assert.equal(D.status(job.id).state, "passed");
  assert.equal(seen[0].note, "you subtracted");
  assert.equal(seen[0].previous.fromEarlierRevision, true);
  assert.match(seen[0].previous.files[0].content, /a - b/);
  assert.match(seen[0].previous.check.output, /expected 5/);
});

test("a passed job keeps its goal, and reports the person's goal check on the whole repository beside it", async (t) => {
  const { d, D, spec } = await repo(t);
  writeFileSync(join(d, "goal.mjs"), 'import { add } from "./src/calc.mjs";\nimport { existsSync } from "node:fs";\nif (!existsSync("./src/mul.mjs")) { console.error("Error: src/mul.mjs is missing"); process.exit(1); }\n');
  D.allowCheck(d, "goal", "node goal.mjs", 30, { goal: true });
  const job = D.createJob(spec);
  await D.runJob(job.id, { write: async () => answer("return a + b;"), poll: 20 });
  const s = D.status(job.id);
  assert.equal(s.state, "passed");
  assert.equal(s.goal, "add two numbers");
  assert.equal(D.jobs()[0].goal, "add two numbers");
  assert.equal(s.goalCheck.check, "goal");
  assert.equal(s.goalCheck.passing, false);
  assert.match(s.goalCheck.firstError, /mul\.mjs is missing/);
  assert.match(s.goalCheck.says, /not done/);
  // one goal per repository: marking another moves the mark
  D.allowCheck(d, "unit", "node check.mjs", 30, { goal: true });
  assert.deepEqual(Object.entries(D.readChecks(d)).filter(([, c]) => c.goal).map(([n]) => n), ["unit"]);
});

test("a fresh reading lists the rules the code breaks, by the specification's line, and goes with a passing goal check", async (t) => {
  const { d, D, spec } = await repo(t);
  writeFileSync(join(d, "SPEC.md"), "# add\nadd(a, b) returns a + b.\nadd of two negative numbers returns 0.\n");
  const seen = [];
  const ask = async (o) => (seen.push(o), { value: { gaps: [{ line: 3, rule: "two negatives give 0", where: "src/calc.mjs add", why: "returns their sum" }] } });
  const r = await D.review({ repo: d, spec: ["SPEC.md"], code: ["src/calc.mjs"], model: "some-model" }, { ask });
  assert.deepEqual(r.gaps.map((g) => g.line), [3]);
  assert.equal(seen[0].model, "some-model");
  assert.match(seen[0].user, /   3\| add of two negative numbers returns 0\./, "the specification goes by its line numbers");
  assert.match(seen[0].user, /CODE src\/calc\.mjs\n\/\/ calculator/);
  assert.throws(() => D.allowCheck(d, "x", "true", 30, { spec: ["SPEC.md"] }), /give --goal too/);
  // a goal check with the person's document: once it passes, the reading runs on the files the passed jobs changed
  D.allowCheck(d, "unit", "node check.mjs", 30, { goal: true, spec: ["SPEC.md"] });
  process.env.KURON_DELEGATE_REVIEWER = "reviewer-model";
  const llm = await import("../lib/llm.js");
  t.after(() => delete process.env.KURON_DELEGATE_REVIEWER);
  const job = D.createJob({ ...spec, tests: [{ path: "test/extra.test.mjs", content: "import test from 'node:test';\ntest('x', () => {});\n" }], check: "unit" });
  // the reviewer is reached through llm.chat; here a stub stands in by failing fast, and the status says the reading could not run
  await D.runJob(job.id, { write: async () => answer("return a + b;"), poll: 20 });
  const s = D.status(job.id);
  assert.equal(s.state, "passed");
  assert.equal(s.goalCheck.passing, true);
  assert.ok(s.goalCheck.review, "a reading was attempted");
  assert.ok(llm);
});

test("the goal hook sends a designer back to work while the goal check fails, a few times at most", async (t) => {
  const { d, D } = await repo(t);
  const input = { cwd: d, session_id: "s1", hook_event_name: "Stop" };
  assert.equal(await D.goalHook([], { input }), null, "no goal check: the turn may end");
  D.allowCheck(d, "unit", "node check.mjs", 30, { goal: true });
  const first = await D.goalHook(["--max", "2"], { input });
  assert.equal(first.decision, "block");
  assert.match(first.reason, /goal check `unit` does not pass yet/);
  assert.match(first.reason, /expected 5/);
  assert.match(first.reason, /\(1\/2\)/);
  assert.equal((await D.goalHook(["--max", "2"], { input })).decision, "block");
  assert.equal(await D.goalHook(["--max", "2"], { input }), null, "after the most it lets the turn end");
  writeFileSync(join(d, "src", "calc.mjs"), "export function add(a, b) {\n  return a + b;\n}\n");
  assert.equal(await D.goalHook([], { input: { ...input, session_id: "s2" } }), null, "a passing goal check lets the turn end");
});
