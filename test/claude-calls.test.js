// How kuron runs `claude`: what a stop does to a call that is still running, how long a call may take, and what it is
// given. A stand-in (test/fixtures/fake-claude.mjs) answers in place of claude; no model is called.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { environment, fake, gone, sleep, temp, until } from "./fixtures/host.mjs";

test("a stop ends the claude that is running, and one that comes first starts none", { timeout: 60000 }, async (t) => {
  const { chat, runClaude } = await import("../lib/llm.js");
  const calls = fake(t, { FAKE_HANG: "1" });
  const ctl = new AbortController(), t0 = Date.now();
  const asked = chat({ model: "claude-haiku-5-5", user: "hello", signal: ctl.signal }).then(() => null, (e) => e);
  const { pid } = await until(() => calls()[0], "the call");
  assert.equal(gone(pid), false, "it is at work");
  ctl.abort();
  assert.equal((await asked).name, "AbortError");
  await until(() => gone(pid), "claude to end");
  assert.deepEqual(calls().at(-1), { pid, ended: "SIGTERM" });
  assert.ok(Date.now() - t0 < 10000, "it did not wait for the time limit");
  // already stopped: nothing is started, and a call that only waits for its turn leaves the queue
  await assert.rejects(runClaude(["-p"], "hello", { signal: ctl.signal }), { name: "AbortError" });
  await assert.rejects(chat({ model: "claude-haiku-5-5", user: "hello", signal: ctl.signal }), { name: "AbortError" });
  assert.equal(calls().length, 2);
});

test("a call stopped while its long message is still being handed over does not take kuron down", async (t) => {
  const { runClaude } = await import("../lib/llm.js");
  const ctl = new AbortController();
  const asked = runClaude(["-p"], "x".repeat(8_000_000), { signal: ctl.signal }).then(() => null, (e) => e);
  setTimeout(() => ctl.abort(), 5);
  assert.equal((await asked).name, "AbortError");
  await sleep(200); // a broken pipe would surface here, as an uncaught error
});

test("the line claude writes for a model newer than itself is not taken for the reason of a failure", async (t) => {
  const { chat, runClaude } = await import("../lib/llm.js");
  fake(t);
  assert.equal((await runClaude(["-p", "--model", "claude-opus-5-6"], "x")).err, "");
  process.env.FAKE_STDERR = "API Error: overloaded";
  assert.equal((await runClaude(["-p", "--model", "claude-opus-5-6"], "x")).err, "API Error: overloaded");
  delete process.env.FAKE_STDERR;
  assert.deepEqual((await chat({ model: "claude-opus-5-6", user: "x" })).models, ["claude-opus-5-6"], "the answer says who gave it");
});

test("an answer that is too long for the model is not asked for again; one that failed on the way is", { timeout: 60000 }, async (t) => {
  const { chat } = await import("../lib/llm.js");
  const calls = fake(t), asked = async (why) => { process.env.FAKE_FAIL = why; const n = calls().length, e = await chat({ model: "claude-opus-5-6", user: "x", schema: { type: "object", properties: {} } }).then(() => null, (x) => x); return [e.message, calls().length - n]; };
  // as claude 2.1.352 words them
  for (const why of ["API Error: Claude's response exceeded the 128000 output token maximum. To configure this behavior, set the CLAUDE_CODE_MAX_OUTPUT_TOKENS environment variable.", "API Error: The model has reached its context window limit.", "Prompt is too long"]) assert.deepEqual(await asked(why), ["claude: " + why, 1]);
  // (the waits between the tries are passed over)
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const slow = asked("API Error: 529 Overloaded");
  let done = false;
  slow.then(() => (done = true));
  while (!done) { t.mock.timers.tick(20_000); await sleep(20); }
  t.mock.timers.reset();
  assert.deepEqual(await slow, ["claude: API Error: 529 Overloaded", 4]);
});

test("the copies of pictures that are written for claude or codex to read are taken away again, however the call ends", { timeout: 60000 }, async (t) => {
  const { chat } = await import("../lib/llm.js"), { readdirSync } = await import("node:fs"), dir = temp(t, "codex"), codex = join(dir, "codex.mjs");
  writeFileSync(codex, `#!/usr/bin/env node\nimport { existsSync, writeFileSync } from "node:fs";\nconst a = process.argv.slice(2), at = (n) => a[a.indexOf(n) + 1];\nprocess.stdin.resume().on("end", () => writeFileSync(at("-o"), "seen: " + existsSync(at("-i"))));\n`, { mode: 0o755 });
  environment(t, { TMPDIR: temp(t, "tmp"), KURON_CODEX: codex });
  const calls = fake(t), left = () => readdirSync(process.env.TMPDIR).filter((x) => /^kuron-(img|codex)-/.test(x));
  const picture = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64"), look = (more = {}) => chat({ model: "claude-haiku-5-5", user: "what is it?", images: [picture], ...more });
  assert.equal((await look()).value, "ok");
  assert.match(calls()[0].input, /kuron-img-\w+\/image-0\.jpg/, "claude had one to read");
  assert.deepEqual(left(), []);
  assert.equal((await look({ model: "codex:x" })).value, "seen: true");
  assert.deepEqual(left(), []);
  process.env.FAKE_FAIL = "Prompt is too long";
  await assert.rejects(look());
  delete process.env.FAKE_FAIL;
  process.env.FAKE_HANG = "1";
  await assert.rejects(look({ timeoutMs: 300 }), /timed out/);
  const ctl = new AbortController(), stopped = look({ signal: ctl.signal });
  ctl.abort();
  await assert.rejects(stopped, { name: "AbortError" });
  await assert.rejects(look({ signal: ctl.signal }), { name: "AbortError" });
  await assert.rejects(look({ model: "codex:x", signal: ctl.signal }), { name: "AbortError" });
  process.env.KURON_CODEX = join(dir, "none");
  await assert.rejects(look({ model: "codex:x" }), /not found/);
  assert.deepEqual(left(), []);
});

test("a long answer comes back as it was given, no character broken where one piece of it ends and the next begins", async (t) => {
  const { chat } = await import("../lib/llm.js");
  // with every length at the start, a piece that ends inside a character is sure to come
  for (const lead of ["", "x", "xx"]) {
    const long = lead + "一字一句そのまま。".repeat(20_000);
    fake(t, { FAKE_JSON: JSON.stringify({ text: long }), FAKE_STDERR: "" });
    assert.ok((await chat({ model: "claude-opus-5-6", user: long, schema: { type: "object", properties: { text: { type: "string" } } } })).value.text === long);
  }
});

test("calls over the limit wait for a place, and a stopped one gives its place up", { timeout: 60000 }, async (t) => {
  const { chat } = await import("../lib/llm.js");
  const calls = fake(t, { FAKE_HANG: "1" });
  const all = new AbortController(), one = new AbortController();
  const busy = Array.from({ length: 10 }, () => chat({ model: "claude-haiku-5-5", user: "x", signal: all.signal }).catch((e) => e.name));
  await until(() => calls().length === 10, "ten calls");
  const waits = chat({ model: "claude-haiku-5-5", user: "late", signal: one.signal }).catch((e) => e.name);
  one.abort();
  assert.equal(await waits, "AbortError", "it does not wait for a place to be stopped");
  all.abort();
  assert.deepEqual(new Set(await Promise.all(busy)), new Set(["AbortError"]));
  delete process.env.FAKE_HANG;
  assert.equal((await chat({ model: "claude-haiku-5-5", user: "after" })).value, "ok", "the places are free again");
  assert.ok(!calls().some((c) => c.input === "late"));
  // and there are no more of them than there were: one that never had a place gave none back
  process.env.FAKE_HANG = "1";
  const n = calls().filter((c) => c.args).length, again = new AbortController();
  const more = Array.from({ length: 11 }, () => chat({ model: "claude-haiku-5-5", user: "x", signal: again.signal }).catch((e) => e.name));
  await until(() => calls().filter((c) => c.args).length === n + 10, "ten calls");
  await sleep(500);
  assert.equal(calls().filter((c) => c.args).length, n + 10);
  again.abort();
  await Promise.all(more);
});

// A small repository with one function to write and a check a person allowed, as in test/delegate.test.js.
const stub = "export function add(a, b) {\n  return 0;\n}\n";
async function repo(t) {
  environment(t, { KURON_DELEGATE_DIR: temp(t, "jobs") });
  const d = temp(t, "repo");
  mkdirSync(join(d, "src"));
  writeFileSync(join(d, "src", "calc.mjs"), stub);
  writeFileSync(join(d, "check.mjs"), 'import { add } from "./src/calc.mjs";\nif (add(2, 3) !== 5) { console.error("AssertionError: expected 5"); process.exit(1); }\n');
  const D = await import("../lib/delegate.js");
  D.allowCheck(d, "unit", "node check.mjs", 30);
  return { d, D, spec: { repo: d, goal: "add two numbers", spec: "add(a, b) returns a + b", files: [{ path: "src/calc.mjs", replace: stub }], check: "unit", model: "claude-opus-5-6" } };
}
const right = JSON.stringify({ files: [{ path: "src/calc.mjs", content: "export function add(a, b) {\n  return a + b;\n}\n" }] });

test("stopping a job ends the claude that is writing it, and a revision starts another", { timeout: 60000 }, async (t) => {
  const { d, D, spec } = await repo(t);
  const calls = fake(t, { FAKE_HANG: "1", FAKE_JSON: right });
  const job = D.createJob(spec);
  let run = D.runJob(job.id, { poll: 20 });
  const first = await until(() => calls()[0], "the writer");
  D.stop(job.id);
  await run;
  await until(() => gone(first.pid), "the writer to end");
  assert.equal(D.status(job.id).state, "stopped");
  assert.equal(readFileSync(join(d, "src", "calc.mjs"), "utf8"), stub);

  const again = D.createJob(spec);
  run = D.runJob(again.id, { poll: 20 });
  const old = await until(() => calls().find((c) => c.args && c.pid !== first.pid), "the second job's writer");
  delete process.env.FAKE_HANG;
  D.updateJob(again.id, { spec: "v2: add(a, b) returns a + b" });
  await run;
  assert.ok(gone(old.pid), "the writer of the old revision is gone");
  assert.equal(D.status(again.id).state, "passed");
  assert.equal(JSON.parse(calls().filter((c) => c.args).at(-1).input).spec, "v2: add(a, b) returns a + b");
});

test("how long a call may take follows how deep it thinks", async () => {
  const { timeLimit, EFFORTS } = await import("../lib/model-name.js");
  const table = (role) => EFFORTS.map((e) => timeLimit(role, e) / 1000);
  assert.deepEqual(EFFORTS, ["low", "medium", "high", "xhigh", "max"]);
  assert.deepEqual(table("event"), [180, 300, 600, 1200, 1800]);
  assert.deepEqual(table("judge"), [300, 300, 600, 1200, 1800]);
  assert.deepEqual(table("write"), [900, 900, 1800, 2700, 3600]);
  assert.equal(timeLimit("event", undefined), 180000, "a depth that is not known is given the shortest");
});

test("a claude past its limit is ended, and the implementer's reason names the depth and the seconds, not the size", async (t) => {
  const { runClaude } = await import("../lib/llm.js");
  const { d, D, spec } = await repo(t);
  const calls = fake(t, { FAKE_HANG: "1" });
  const late = await runClaude(["-p"], "x", { timeoutMs: 400 }).then(() => null, (e) => e);
  assert.equal(late.message, "claude timed out");
  assert.equal(late.timedOut, 400);
  await until(() => calls().some((c) => c.ended), "claude to end");

  environment(t, { KURON_DELEGATE_CALL_MS: "1000", KURON_DELEGATE_EFFORT: "xhigh" });
  const job = D.createJob(spec);
  await D.runJob(job.id, { poll: 20 });
  const s = D.status(job.id);
  assert.equal(s.state, "needs-cloud");
  assert.match(s.needs.reason, /claude-opus-5-6 ran past its time limit: more than 1 s at thinking depth xhigh/);
  assert.doesNotMatch(s.needs.reason, /smaller|did not answer/);
  assert.equal(readFileSync(join(d, "src", "calc.mjs"), "utf8"), stub);
  await until(() => calls().filter((c) => c.args).every((c) => gone(c.pid)), "every claude to end");
});
