// A press or a run of the scenarios that a model plays can be stopped, whatever the person has open and whoever's the model
// is: it may think for half an hour, and every other press waits for it. Stand-ins answer in place of the models.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { environment, fake, gone, host, sleep, temp, until } from "./fixtures/host.mjs";

// a maker's API and an Ollama that take a request and never answer it
const held = [];
const silent = createServer((req, res) => (held.push(req.url), res.on("close", () => (held[held.indexOf(req.url)] = "gone"))));
await new Promise((ok) => silent.listen(0, "127.0.0.1", ok));
const at = "http://127.0.0.1:" + silent.address().port;
Object.assign(process.env, { KURON_OLLAMA: at, KURON_OPENAI_BASE_URL: at, KURON_ANTHROPIC_BASE_URL: at, OPENAI_API_KEY: "none", ANTHROPIC_API_KEY: "none" }); // read when lib/llm.js loads
test.after(() => (silent.closeAllConnections(), silent.close()));

const OPUS = "claude-opus-5-6", settings = { cloudModel: OPUS, eventModel: OPUS, eventEffort: "max", skeletonModel: "" };
const world = (more = {}) => ({ name: "Board", brief: "A board.", lang: "ja", values: { n: 1 }, collections: {}, screens: [{ name: "Main", device: "Mac", frame: "desktop", parts: [{ kind: "button", intent: "go", text: "Go" }] }], checks: [], timers: [], ...more });
const press = (H) => H.api("event", { intent: "go", screen: "Main" });

test("a stop ends the press that is played, from another conversation too: its stage is back, and the next one is played at once", { timeout: 60000 }, async (t) => {
  const calls = fake(t, { FAKE_HANG: "1", FAKE_APPLY: JSON.stringify({ values: { n: 2 } }) });
  const H = await host(t, { settings, world: world() }), told = await H.events();
  assert.deepEqual((await H.state()).playing, []);
  const pressed = press(H);
  await until(async () => (await H.state()).world.data.values.n === 2, "the press to be under way");
  assert.deepEqual((await H.state()).playing, [{ what: "press", conv: "c1" }]);
  await H.api("conversations/new", {});
  const next = press(H);
  await sleep(200);
  assert.equal(calls().length, 1, "it waits for the first");
  const { pid } = calls()[0];
  delete process.env.FAKE_HANG;
  await H.api("stop", { what: "play" });
  assert.equal((await pressed).error, "止めました（舞台は押す前の状態に戻しました）");
  await until(() => gone(pid), "claude to end");
  assert.deepEqual([(await next).error, (await H.state()).world.data.values], [undefined, { n: 2 }]);
  assert.deepEqual((await H.state()).playing, []);
  assert.deepEqual(told.filter((e) => e.type === "playing").map((e) => e.playing.length), [1, 0, 1, 0], "the page hears of each");
  await H.api("conversations/open", { id: "c1" });
  assert.deepEqual((await H.state()).world.data.values, { n: 1 });
  const ws = join(process.env.KURON_APP_DIR, "ws"), line = JSON.parse(readFileSync(join(ws, readdirSync(ws)[0], "presses", "c1.jsonl"), "utf8").trim());
  assert.deepEqual([line.error, line.before], ["止めました", line.after], "it stays in the record");
});

test("the designer and a press are stopped each by itself, or both at once", { timeout: 60000 }, async (t) => {
  const calls = fake(t, { FAKE_HANG: "1", FAKE_HANDS: JSON.stringify({ SLOW: [["sleep", 60000]] }) });
  const H = await host(t, { settings, world: world() });
  const both = async () => {
    const n = calls().filter((c) => c.args).length;
    await H.api("send", { text: "SLOW" });
    const pressed = press(H);
    const [chat, event] = await until(() => { const c = calls().filter((x) => x.args).slice(n); return c.length === 2 && ["chat", "event"].map((r) => c.find((x) => x.role === r)) }, "both");
    return { pressed, chat, event };
  };
  const idle = () => until(async () => !(await H.state()).conversation.busy, "the reply to end");
  let b = await both();
  await H.api("stop", { what: "play" });
  assert.equal((await b.pressed).error, "止めました");
  assert.deepEqual([(await H.state()).conversation.busy, gone(b.chat.pid)], [true, false], "the designer goes on");
  await H.api("stop", { what: "reply" });
  await idle();
  b = await both();
  await H.api("stop", { what: "reply" });
  await idle();
  assert.deepEqual([(await H.state()).playing.length, gone(b.event.pid)], [1, false], "the press goes on");
  await H.api("stop", { what: "play" });
  await b.pressed;
  // as a page or a script from before asks for it
  b = await both();
  await H.api("stop", {});
  assert.equal((await b.pressed).error, "止めました");
  await idle();
  await until(() => gone(b.chat.pid) && gone(b.event.pid), "both to end");
});

test("the scenarios are stopped at a step and at a judgement, and leave no count of how many hold", { timeout: 60000 }, async (t) => {
  const checks = [{ name: "goes", steps: [{ intent: "go" }], expect: ["it went"] }, { name: "goes on", steps: [{ intent: "go" }], expect: ["it went"] }];
  const calls = fake(t, { FAKE_HANG: "1" }), H = await host(t, { settings, world: world({ checks }) }), told = await H.events();
  const run = async (n, what) => {
    await H.api("stage/checks", {});
    const c = await until(() => calls().filter((x) => x.args)[n - 1], what);
    assert.deepEqual((await H.state()).playing, [{ what: "check", conv: "c1" }]);
    return c;
  };
  const stopped = async (n, { pid }) => {
    await H.api("stop", { what: "play" });
    await until(() => told.filter((e) => e.type === "stagecheck" && e.phase === "error").length === n, "the end of it");
    assert.equal(told.findLast((e) => e.type === "stagecheck").error, "筋書きを演じるのを止めました");
    await until(() => gone(pid), "claude to end");
    const { conversation: c, playing } = await H.state();
    assert.deepEqual([c.checking, c.checksRun, playing], [null, null, []]);
  };
  await stopped(1, await run(1, "the first step"));
  // the step is played now, and the judge is the one that does not answer
  const slow = join(temp(t, "slow"), "claude.mjs");
  writeFileSync(slow, `#!/usr/bin/env node\nif (!process.argv.includes("--json-schema")) delete process.env.FAKE_HANG;\nawait import(${JSON.stringify(process.env.KURON_CLAUDE)});\n`, { mode: 0o755 });
  environment(t, { KURON_CLAUDE: slow });
  const n = calls().filter((c) => c.args).length;
  await stopped(2, await run(n + 2, "the judge"));
});

test("a call of any maker's model ends when it is stopped, and one that comes after it starts nothing", { timeout: 60000 }, async (t) => {
  const { chat } = await import("../lib/llm.js"), { runTurn } = await import("../lib/agent.js"), { World } = await import("../lib/world.js");
  // codex: a program that never answers, and tells who it is
  const dir = temp(t, "codex"), codex = join(dir, "codex.mjs"), seen = join(dir, "pid");
  writeFileSync(codex, `#!/usr/bin/env node\nimport { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(seen)}, String(process.pid));\nprocess.stdin.resume();\nsetTimeout(() => {}, 60000);\n`, { mode: 0o755 });
  environment(t, { KURON_CODEX: codex, TMPDIR: temp(t, "tmp") });
  const turn = (model, signal) => runTurn({ role: "event", model, world: new World(null, world()), hostUrl: "http://127.0.0.1:1", turnId: "x", message: "EVENT: go", signal });
  const ask = (model, signal) => chat({ model, user: "x", signal });
  const began = (model) => (model === "codex:x" ? until(() => { try { return readFileSync(seen, "utf8") } catch { return null } }, "codex") : until(() => held.length && held.every((x) => x !== "gone"), "the request"));
  for (const model of ["qwen3.5:4b", "openai:gpt-6.1", "anthropic:" + OPUS, "codex:x"]) for (const call of [turn, ask]) {
    held.length = 0;
    writeFileSync(seen, "");
    const ctl = new AbortController(), t0 = Date.now(), answer = call(model, ctl.signal).then(() => null, (e) => e);
    const pid = await began(model);
    ctl.abort();
    assert.equal((await answer).name, "AbortError", model);
    assert.ok(Date.now() - t0 < 5000, model + " did not wait for its time limit");
    await until(() => (model === "codex:x" ? gone(+pid) : held.every((x) => x === "gone")), model + " to be let go");
    // stopped before it began: nothing is asked of anyone
    held.length = 0;
    writeFileSync(seen, "");
    await assert.rejects(call(model, ctl.signal), { name: "AbortError" });
    await sleep(100);
    assert.deepEqual([held, readFileSync(seen, "utf8")], [[], ""], model);
  }
  await until(() => !readdirSync(process.env.TMPDIR).length, "what was written for codex to be taken away");
});
