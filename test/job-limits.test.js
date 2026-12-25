// A job's own record and its limits: its goal stays with it, what it may hold depends on who writes it, all that a check
// says is kept, and the commands the person allowed are not for a job to change. No model is called: write stands in.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, linkSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { environment, temp } from "./fixtures/host.mjs";

const CLAUDE = "claude-opus-5-6", LOCAL = "inkling-2-mini";
async function repo(t, run = "true") {
  environment(t, { KURON_DELEGATE_DIR: temp(t, "jobs") });
  const d = temp(t, "repo"), D = await import("../lib/delegate.js");
  writeFileSync(join(d, "a.mjs"), "export const a = 0;\n");
  D.allowCheck(d, "unit", run, 30);
  const spec = { repo: d, goal: "make a one", spec: "a is 1", files: [{ path: "a.mjs" }], check: "unit", model: CLAUDE };
  const write = async () => ({ reply: { files: [{ path: "a.mjs", content: "export const a = 1;\n" }] }, tokens: { in: 1, out: 1 } });
  const kept = (id, name) => join(process.env.KURON_DELEGATE_DIR, "jobs", id, name);
  return { d, D, spec, write, kept, run: async (more = {}, w = write) => { const job = D.createJob({ ...spec, ...more }); await D.runJob(job.id, { write: w, poll: 20 }); return D.status(job.id) } };
}

test("a job keeps its goal when it has passed, with a goal check and without one, and after it was undone", async (t) => {
  const { d, D, run, kept } = await repo(t);
  const plain = await run();
  assert.deepEqual([plain.state, plain.goal, "goalCheck" in plain], ["passed", "make a one", false]);
  D.allowCheck(d, "whole", "echo 'Error: b.mjs is missing'; exit 1", 30, { goal: true });
  writeFileSync(join(d, "a.mjs"), "export const a = 0;\n");
  const s = await run({ goal: "make a one again" });
  assert.deepEqual([s.goal, s.goalCheck.check, s.goalCheck.passing, s.goalCheck.firstError], ["make a one again", "whole", false, "Error: b.mjs is missing"]);
  assert.equal(readFileSync(kept(s.id, "check-goal.log"), "utf8"), "Error: b.mjs is missing\n");
  assert.deepEqual(D.jobs().map((j) => j.goal).sort(), ["make a one", "make a one again"], "in the list as well");
  assert.equal(D.undo(s.id).goal, "make a one again");
});

test("a goal revised while the job runs is not taken back by the run", async (t) => {
  const { D, spec, write } = await repo(t);
  const job = D.createJob(spec);
  let first = true;
  await D.runJob(job.id, { poll: 20, write: async (...a) => { if (first) { first = false; D.updateJob(job.id, { goal: "make a the number one" }); } return write(...a); } });
  assert.deepEqual([D.status(job.id).state, D.status(job.id).revision, D.status(job.id).goal], ["passed", 2, "make a the number one"]);
});

test("a job that lost its goal in an older kuron gets it back from its own record", async (t) => {
  const { D, run, kept } = await repo(t);
  const file = kept((await run()).id, "job.json"), was = JSON.parse(readFileSync(file, "utf8")), id = was.id;
  const as = (more) => (writeFileSync(file, JSON.stringify({ ...was, goalCheck: undefined, ...more })), D.status(id));
  const none = as({ goal: null });
  assert.deepEqual([none.goal, "goalCheck" in none], ["make a one", false]);
  const result = as({ goal: { check: "whole", passing: true } });
  assert.deepEqual([result.goal, result.goalCheck.check, result.goalCheck.passing], ["make a one", "whole", true], "the result it held is read as what it is");
  assert.equal(as({ goal: null, revisions: [{ revision: 1, goal: "make a two", spec: "a is 2" }] }).goal, "make a two");
});

test("what a job may hold depends on who writes it: a model on this Mac as before, a Claude model much more", async (t) => {
  const { d, D, spec } = await repo(t);
  const only = ({ wholeFile, region, context, contextBytes, spec, tail, revisions }) => ({ wholeFile, region, context, contextBytes, spec, tail, revisions });
  const small = { wholeFile: 12_000, region: 16_000, context: 12, contextBytes: 40_000, spec: 12_000, tail: 4_000, revisions: 4 };
  const large = { wholeFile: 200_000, region: 200_000, context: 40, contextBytes: 400_000, spec: 60_000, tail: 40_000, revisions: 11 };
  for (const name of [LOCAL, "qwen4:35b-a3b", undefined]) assert.deepEqual(only(D.limitsFor(name)), small, String(name));
  for (const name of [CLAUDE, "opus", "Claude-Fable-5-2"]) assert.deepEqual(only(D.limitsFor(name)), large, name);
  assert.deepEqual([D.limitsFor(CLAUDE).files, D.limitsFor(CLAUDE).attempts], [D.limitsFor(LOCAL).files, D.limitsFor(LOCAL).attempts], "the rest is the same for both");

  const lines = (n) => Array.from({ length: n / 10 }, (_, i) => String(i).padStart(9, "0") + "\n").join(""); // ten characters each
  for (const [name, n] of [["12k", 12_000], ["13k", 13_000], ["200k", 200_000], ["201k", 201_000]]) writeFileSync(join(d, name), lines(n));
  const job = (model, more) => D.createJob({ ...spec, model, ...more });
  // a whole file, and a range of a larger one
  job(LOCAL, { files: [{ path: "12k" }] });
  assert.throws(() => job(LOCAL, { files: [{ path: "13k" }] }), /13k is 13 KB, too long for the local model to write back whole/);
  job(CLAUDE, { files: [{ path: "200k" }] });
  assert.throws(() => job(CLAUDE, { files: [{ path: "201k" }] }), /201k is 201 KB, too long for claude-opus-5-6 to write back whole/);
  assert.throws(() => job(LOCAL, { files: [{ path: "201k", lines: "1-1601" }] }), /come to 16010 characters; give a smaller range \(up to 16000\)/);
  job(CLAUDE, { files: [{ path: "201k", lines: "1-20000" }] });
  assert.throws(() => job(CLAUDE, { files: [{ path: "201k", lines: "1-20001" }] }), /up to 200000/);
  assert.throws(() => job(LOCAL, { files: [{ path: "201k", replace: lines(17_000) }] }), /replace \(the region the local model rewrites/);
  job(CLAUDE, { files: [{ path: "201k", replace: lines(201_000).slice(1, 200_001) }] });
  // All that a job has written comes back in one reply: a Claude writer is given no more than fits one, in however many
  // files. A model on this Mac is held to each file, as before.
  for (const [name, n] of [["100k", 100_000], ["100k2", 100_000], ["10", 10]]) writeFileSync(join(d, name), lines(n));
  job(CLAUDE, { files: [{ path: "100k" }, { path: "100k2" }, { path: "new", create: true }] });
  assert.throws(() => job(CLAUDE, { files: [{ path: "100k" }, { path: "100k2" }, { path: "10" }] }), /files: 200010 characters in all to write back, more than the 200000 that fit one reply of claude-opus-5-6; give the lines that change instead of whole files, or split the job/);
  assert.throws(() => job(CLAUDE, { files: [{ path: "100k" }, { path: "201k", lines: "1-5001" }, { path: "100k2", replace: lines(100_000).slice(1) }] }), /files: 250009 characters in all/);
  for (const n of [1, 2, 3, 4]) writeFileSync(join(d, "12k" + n), lines(12_000));
  job(LOCAL, { files: ["12k", "12k1", "12k2", "12k3", "12k4"].map((path) => ({ path })) });
  // the specification
  assert.throws(() => job(LOCAL, { spec: "x".repeat(12_001) }), /spec is longer than 12000 characters/);
  job(CLAUDE, { spec: "x".repeat(60_000) });
  assert.throws(() => job(CLAUDE, { spec: "x".repeat(60_001) }), /spec is longer than 60000 characters/);
});

test("the change of the largest file a job can write is given whole", async (t) => {
  const { d, D, spec } = await repo(t), lines = (c) => (c.repeat(39) + "\n").repeat(5000); // 200,000 characters of three bytes each
  writeFileSync(join(d, "big.txt"), lines("前"));
  const job = D.createJob({ ...spec, files: [{ path: "big.txt" }] });
  await D.runJob(job.id, { poll: 20, write: async () => ({ reply: { files: [{ path: "big.txt", content: lines("後") }] }, tokens: { in: 1, out: 1 } }) });
  const diff = D.diff(job.id).split("\n");
  assert.deepEqual([diff.filter((l) => l.startsWith("-前")).length, diff.filter((l) => l.startsWith("+後")).length], [5000, 5000]);
});

test("more to read than the writer is given is refused in words, never left out in silence", async (t) => {
  const { d, D, spec, write } = await repo(t);
  const names = Array.from({ length: 41 }, (_, i) => "c" + i);
  for (const n of names) writeFileSync(join(d, n), n);
  const job = (model, context) => D.createJob({ ...spec, model, context });
  const sent = async (model, context) => { const j = job(model, context); let p; await D.runJob(j.id, { poll: 20, write: async (m, x) => ((p = x), write()) }); return { ...p, status: D.status(j.id) }; };
  // how many places
  assert.equal((await sent(LOCAL, names.slice(0, 12))).context.length, 12);
  assert.throws(() => job(LOCAL, names.slice(0, 13)), /context: 13 entries, more than the 12 that the local model is given to read/);
  assert.deepEqual((await sent(CLAUDE, names.slice(0, 40))).context.map((c) => c.text), names.slice(0, 40));
  assert.throws(() => job(CLAUDE, names), /context: 41 entries, more than the 40 that claude-opus-5-6 is given to read/);
  // how much in all. A model on this Mac gets what it can take, marked where it was cut, as before; the designer hears it
  writeFileSync(join(d, "30k"), "a".repeat(30_000));
  writeFileSync(join(d, "20k"), "b".repeat(20_000));
  const small = await sent(LOCAL, ["30k", "20k", "c1"]);
  assert.deepEqual(small.context, [{ path: "30k", text: "a".repeat(30_000) }, { path: "20k", text: "b".repeat(10_000) + "\n… (cut)" }, { path: "c1", text: "c1" }]);
  assert.deepEqual(small.status.contextCut, ["20k: the first 10000 of 20000 characters"]);
  const all = await sent(CLAUDE, ["30k", "20k", "c1"]);
  assert.deepEqual([all.context[1].text.length, "contextCut" in all.status], [20_000, false], "a Claude writer gets all of it");
  writeFileSync(join(d, "390k"), ("x".repeat(9) + "\n").repeat(39_000));
  assert.equal((await sent(CLAUDE, ["390k:1-37000", "30k"])).context[0].text.length, 369_999);
  assert.throws(() => job(CLAUDE, ["390k", "30k"]), /context: 420000 characters in all, more than the 400000 that claude-opus-5-6 is given to read; give ranges/);
  // a file that grew after the job was handed over: the job says so instead of writing from a part of it
  const later = job(CLAUDE, ["30k"]);
  writeFileSync(join(d, "30k"), "a".repeat(400_001));
  let asked = 0;
  await D.runJob(later.id, { poll: 20, write: async () => (asked++, write()) });
  const s = D.status(later.id);
  assert.deepEqual([s.state, asked], ["failed", 0]);
  assert.match(s.needs.reason, /context: 400001 characters in all/);
});

test("a job is revised three times for a model on this Mac and ten times for a Claude writer", async (t) => {
  const { D, spec } = await repo(t);
  for (const [model, most] of [[LOCAL, 3], [CLAUDE, 10]]) {
    const { id } = D.createJob({ ...spec, model });
    for (let i = 1; i <= most; i++) assert.equal(D.updateJob(id, { spec: "a is " + i }).revision, i + 1);
    assert.throws(() => D.updateJob(id, { spec: "once more" }), new RegExp("revised " + most + " times, the most Kuron accepts"));
    assert.equal(D.readJob(id).revisions.length, most, "each earlier one is kept");
  }
});

test("a Claude writer that ran out of time twice in the same way is not given a third time; anything else may be tried", { timeout: 60000 }, async (t) => {
  const { D, spec } = await repo(t);
  const late = (effort) => async () => { throw Object.assign(Error("claude timed out"), { timedOut: 3_600_000, effort }); };
  const again = async (id, effort) => { await D.runJob(id, { poll: 20, write: late(effort) }); return D.status(id).state; };
  const { id } = D.createJob({ ...spec, effort: "max" });
  assert.equal(await again(id, "max"), "needs-cloud");
  assert.match(D.status(id).needs.reason, /more than 3600 s at thinking depth max\. It was still at work, so this does not mean the job is too large; but as it is, it may well take as long again\./);
  D.updateJob(id, { spec: "a is 1, once more" });
  assert.equal(await again(id, "max"), "needs-cloud");
  const no = /ran past its time limit twice, the last time after 3600 s with claude-opus-5-6 at thinking depth max/;
  assert.throws(() => D.updateJob(id, { spec: "a is 1, a third time" }), no, "whatever the revision says");
  assert.throws(() => D.updateJob(id, { effort: "max", note: "please" }), no);
  assert.equal(D.readJob(id).revision, 2);
  // another depth, or another model at the same one
  assert.equal(D.updateJob(id, { effort: "high" }).revision, 3);
  assert.equal(await again(id, "high"), "needs-cloud");
  assert.equal(D.updateJob(id, { effort: "max", model: "claude-fable-5-2" }).revision, 4);
  D.stop(id); // (a job waits for the ones before it)
  // a job from the command line names no depth: it is the writer's own that counts
  const plain = D.createJob(spec);
  await again(plain.id, "medium");
  D.updateJob(plain.id, { note: "again" });
  await again(plain.id, "medium");
  assert.throws(() => D.updateJob(plain.id, { note: "again" }), /at thinking depth medium/);
  D.stop(plain.id);
  // a model on this Mac that takes too long says nothing of a depth, and is handed over again as before
  const local = D.createJob({ ...spec, model: LOCAL });
  for (let i = 0; i < 3; i++) {
    await D.runJob(local.id, { poll: 20, write: async () => { throw Error("the local model took longer than 15 minutes"); } });
    D.updateJob(local.id, { note: "again" });
  }
});

// a check that fails first, prints much more after it, and passes once a is 1
const LOUD = `node -e "
const a = require('fs').readFileSync('a.mjs', 'utf8').includes('= 1');
console.log('ok 1 - rejects errors');
if (!a) console.log('not ok 2 - a is one');
for (let i = 3; i < 1503; i++) console.log('ok ' + i + ' - 通った試験は error という名前でもよい');
console.log('# the end ' + a);
process.exit(a ? 0 : 1);
"`;
test("all that a check says stays with the job, also when it passes; the first failure is found in all of it", async (t) => {
  const { D, spec, kept } = await repo(t, LOUD);
  for (const [model, tail] of [[LOCAL, 4_000], [CLAUDE, 40_000]]) {
    writeFileSync(join(spec.repo, "a.mjs"), "export const a = 0;\n");
    const job = D.createJob({ ...spec, model }), seen = [];
    await D.runJob(job.id, { poll: 20, write: async (m, p) => (seen.push(p), { reply: { files: [{ path: "a.mjs", content: `export const a = ${seen.length === 2 ? 1 : 5};\n` }] }, tokens: { in: 1, out: 1 } }) });
    const j = D.readJob(job.id);
    assert.equal(j.state, "passed");
    assert.deepEqual(j.history.map(({ attempt, exit, firstError, log }) => ({ attempt, exit, firstError, log })), [
      { attempt: 1, exit: 1, firstError: "not ok 2 - a is one", log: "check-1-1.log" },
      { attempt: 2, exit: 0, firstError: null, log: "check-1-2.log" },
    ], "a test that passed is no failure, whatever it is called");
    const [failed, passed] = j.history.map((h) => readFileSync(kept(job.id, h.log), "utf8"));
    assert.match(failed, /^ok 1 - rejects errors\nnot ok 2 - a is one\nok 3 [\s\S]*\nok 1502 [^\n]*\n# the end false\n$/);
    assert.match(passed, /^ok 1 [\s\S]*\n# the end true\n$/);
    assert.ok(failed.length > 40_000 && !failed.includes("\ufffd"), "whole, and no character broken in two");
    // the writer gets the end of it, as much as it takes
    assert.equal(seen[1].previous.check.output, failed.slice(-tail), model);
  }
});

test("a character that arrives in two halves is one character, in the log and for the writer", async (t) => {
  const { d, D } = await repo(t), log = join(d, "halves.log");
  const run = `node -e "process.stdout.write(Buffer.from([0xe3, 0x81])); setTimeout(() => process.stdout.write(Buffer.from([0x82, 10])), 300)"`;
  assert.equal((await D.runCheck(d, { run, timeoutSec: 20 }, null, [], { log })).output, "あ\n");
  assert.equal(readFileSync(log, "utf8"), "あ\n");
});

test("the first failure is a line that is plainly one, before a line that only has a word for it", async (t) => {
  const { d, D } = await repo(t);
  const first = async (...lines) => { writeFileSync(join(d, "out.txt"), lines.join("\n")); return (await D.runCheck(d, { run: "cat out.txt; exit 1", timeoutSec: 20 })).firstError; };
  const noise = Array(3000).fill("  a line of a long output");
  assert.equal(await first("AssertionError: expected 5, got 1", ...noise, "Error: the last"), "AssertionError: expected 5, got 1", "far before the end of it");
  assert.equal(await first("# Subtest: shows Error: bad input", "ok 1 - shows Error: bad input", "    not ok 1 - inner", "not ok 2 - outer"), "not ok 1 - inner");
  assert.equal(await first("✔ handles errors (0.5ms)", "✖ adds (1.2ms)", "ℹ fail 1", "✖ failing tests:"), "✖ adds (1.2ms)");
  assert.equal(await first("test parse_errors ... ok", "test add ... FAILED", "failures:"), "test add ... FAILED");
  assert.equal(await first("  ✓ errors are shown (1 ms)", "  ✕ adds (3 ms)", "Error: x"), "✕ adds (3 ms)");
  assert.equal(await first("src/a.c:3:5: error: expected ';'", "2 errors generated."), "src/a.c:3:5: error: expected ';'");
  assert.equal(await first("error[E0308]: mismatched types"), "error[E0308]: mismatched types");
  assert.equal(await first("PASS src/errors.test.js", "step 2 failed quietly", ...noise), "step 2 failed quietly", "a word for it is enough when nothing is plainer");
  // eslint and stylelint count their findings at the end, with the mark a failed test has elsewhere
  assert.equal(await first("", "/w/src/a.js", "  3:5  error  'x' is not defined  no-undef", "  9:1  warning  Unexpected console statement  no-console", "", "✖ 2 problems (1 error, 1 warning)", ""), "3:5  error  'x' is not defined  no-undef");
  assert.equal(await first("/w/src/a.js", "  9:1  warning  Unexpected console statement  no-console", "", "✖ 1 problem (0 errors, 1 warning)", "", "ESLint found too many warnings (maximum: 0)."), "✖ 1 problem (0 errors, 1 warning)");
  assert.equal(await first("✖ 1 problem is left when the list is empty (3ms)"), "✖ 1 problem is left when the list is empty (3ms)", "a test may be called so");
  assert.equal(await first("expected 5", "got 1", ""), "got 1", "else the last line");
  assert.equal(await first(""), "");
});

test("a program that prints without end does not fill the disk, and a log that cannot be kept changes nothing", { timeout: 120000 }, async (t) => {
  const { d, D } = await repo(t), log = join(d, "big.log");
  // 60 million characters: the first 50 are kept, then how many are missing, then the end
  const loud = { run: `node -e "const s = ('x'.repeat(99) + '\\n').repeat(10000); for (let i = 0; i < 60; i++) require('fs').writeSync(1, s); console.log('the very end'); process.exit(1)"`, timeoutSec: 60 };
  const r = await D.runCheck(d, loud, null, [], { log });
  const text = readFileSync(log, "utf8");
  assert.ok(text.length > 50_000_000 && text.length < 50_200_000, String(text.length));
  assert.match(text.slice(-4100), /\n\[kuron\] (\d+) more characters came after this and are not kept; the end of them:\n[x\n]+the very end\n$/);
  assert.match(r.output, /the very end\n$/);
  assert.equal(r.output.length, 4000);
  const none = await D.runCheck(d, { run: "echo hi", timeoutSec: 10 }, null, [], { log: join(d, "no", "such", "place.log") });
  assert.deepEqual([none.exit, none.output], [0, "hi\n"]);
  // one that never ends: that it was stopped is in its log, and is what went wrong
  const late = await D.runCheck(d, { run: "echo working; sleep 60", timeoutSec: 1 }, null, [], { log: join(d, "late.log") });
  assert.notEqual(late.exit, 0);
  assert.equal(late.firstError, "[kuron] the check ran past 1 s and was stopped");
  assert.equal(readFileSync(join(d, "late.log"), "utf8"), "working\n\n[kuron] the check ran past 1 s and was stopped");
});

test("no job can write the commands the person allowed, however their file is named", async (t) => {
  const { d, D, spec } = await repo(t, "true");
  const file = join(d, ".kuron", "checks.json"), was = readFileSync(file, "utf8");
  symlinkSync(".kuron", join(d, "k"));
  symlinkSync(join(".kuron", "checks.json"), join(d, "link.json"));
  linkSync(file, join(d, "same.json"));
  const paths = [".kuron/checks.json", "./.kuron//checks.json", "src/../.kuron/checks.json", "k/checks.json", "link.json", "same.json"];
  if (existsSync(join(d, ".KURON", "Checks.json"))) paths.push(".KURON/Checks.json", ".kuron/check\u017f.json"); // a disk that takes them for the same name
  const no = /holds the commands the person allowed; only the person changes them/;
  for (const model of [CLAUDE, LOCAL]) for (const path of paths) {
    for (const f of [{ path }, { path, create: true }, { path, lines: "1-1" }, { path, replace: '"run": "true"' }]) assert.throws(() => D.createJob({ ...spec, model, files: [f] }), no, path);
    assert.throws(() => D.createJob({ ...spec, model, tests: [{ path, content: "{}" }] }), no, path);
  }
  const job = D.createJob(spec);
  assert.throws(() => D.updateJob(job.id, { files: [{ path: "a.mjs" }, { path: "k/checks.json" }] }), no, "nor can a revision add it");
  assert.equal(readFileSync(file, "utf8"), was);
  // it can be read, and what is beside it can be written
  mkdirSync(join(d, ".kuron", "stage"));
  D.createJob({ ...spec, context: [".kuron/checks.json"], files: [{ path: "a.mjs" }, { path: ".kuron/notes.json", create: true }] });
});
