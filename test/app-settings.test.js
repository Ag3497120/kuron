// The desktop app's settings: which model has each role and how deep it thinks, from the settings file to the claude that
// runs. A stand-in answers in place of claude, and a small server in place of Ollama; no model is called.
import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { arg, environment, fake, gone, host, temp, until } from "./fixtures/host.mjs";

// what Ollama has here (null: it does not answer), and what it was asked for
let have = ["qwen3.5:4b", "inkling-2-mini:latest"];
const asked = [];
const ollama = createServer((req, res) => {
  if (!have) return req.socket.destroy();
  let body = "";
  req.on("data", (d) => (body += d)).on("end", () => {
    if (body) asked.push(JSON.parse(body));
    res.end(JSON.stringify(req.url === "/api/tags" ? { models: have.map((name) => ({ name })) } : { error: "model not found" }));
  });
});
await new Promise((ok) => ollama.listen(0, "127.0.0.1", ok));
process.env.KURON_OLLAMA = "http://127.0.0.1:" + ollama.address().port; // read when lib/llm.js loads
test.after(() => ollama.close());

const world = (more = {}) => ({ name: "Board", brief: "A board.", lang: "ja", values: { n: 1 }, collections: { cards: [{ id: "a", done: false }] }, screens: [{ name: "Main", device: "Mac", frame: "desktop", parts: [{ kind: "button", intent: "go", text: "Go" }] }], checks: [], timers: [], ...more });
const depths = (s) => [s.cloudEffort, s.implementerEffort, s.eventEffort];

test("a depth claude does not know is refused with the reason, and nothing else of that save is taken", async (t) => {
  fake(t);
  const H = await host(t);
  assert.deepEqual(depths((await H.state()).settings), ["medium", "medium", "low"], "what each role did before it could be chosen");
  for (const [key, bad] of [["cloudEffort", "ultra"], ["implementerEffort", "ultracode"], ["eventEffort", 5]]) {
    const r = await H.api("settings", { cloudModel: "claude-haiku-5-5", [key]: bad });
    assert.match(r.error, /low・medium・high・xhigh・max のどれか/);
    assert.ok(r.error.endsWith(String(bad)));
  }
  let s = (await H.state()).settings;
  assert.equal(s.cloudModel, "opus", "the model sent with it was not kept either");
  assert.deepEqual(depths(s), ["medium", "medium", "low"]);

  await H.api("settings", { cloudEffort: "max", implementerEffort: " XHigh ", eventEffort: "high" });
  s = (await H.state()).settings;
  assert.deepEqual(depths(s), ["max", "xhigh", "high"]);
  // a save that says nothing of a depth, or sends an empty field (an older page), leaves it
  await H.api("settings", { cloudModel: "Microsoft Copilot", eventModel: "Microsoft Copilot" });
  await H.api("settings", { cloudEffort: "", autoEscalate: false });
  assert.deepEqual(depths((await H.state()).settings), ["max", "xhigh", "high"]);
  assert.deepEqual(depths(H.file()), ["max", "xhigh", "high"]);
  await H.again();
  assert.deepEqual(depths((await H.state()).settings), ["max", "xhigh", "high"], "the same after a restart");
});

test("an older settings file, one with a depth nobody knows and one that is broken all start, and the file keeps what it said", async (t) => {
  fake(t);
  const H = await host(t, { settings: { cloudModel: "claude-opus-5-5", cloudEffort: "ultra", eventEffort: "", somethingNew: { a: 1 } } });
  assert.deepEqual(depths((await H.state()).settings), ["medium", "medium", "low"]);
  assert.equal((await H.state()).settings.cloudModel, "claude-opus-5-5");
  // opening the folder already saved the settings once: what was not chosen here is as the file had it
  let f = H.file();
  assert.equal(f.recent[0], H.repo);
  assert.equal(f.cloudEffort, "ultra");
  assert.equal(f.eventEffort, "");
  assert.ok(!("implementerEffort" in f));
  assert.deepEqual(f.somethingNew, { a: 1 });
  await H.api("settings", { cloudEffort: "high", implementerEffort: "max" });
  f = H.file();
  assert.equal(f.cloudEffort, "high");
  assert.equal(f.implementerEffort, "max");
  assert.equal(f.eventEffort, "", "only what was saved is written");
  assert.deepEqual(f.somethingNew, { a: 1 });
  await H.again();
  assert.deepEqual(depths((await H.state()).settings), ["high", "max", "low"]);

  const broken = await host(t, { settings: '{"cloudEffort": "max", ' });
  assert.deepEqual(depths((await broken.state()).settings), ["medium", "medium", "low"]);
});

test("KURON_DELEGATE_EFFORT stays the implementer's default while nobody has chosen one", async (t) => {
  fake(t);
  environment(t, { KURON_DELEGATE_EFFORT: "high" });
  const H = await host(t);
  assert.equal((await H.state()).settings.implementerEffort, "high");
  process.env.KURON_DELEGATE_EFFORT = "nonsense";
  await H.again();
  assert.equal((await H.state()).settings.implementerEffort, "medium", "a word that is no depth is no default");
  await H.api("settings", { implementerEffort: "low" });
  process.env.KURON_DELEGATE_EFFORT = "max";
  await H.again();
  assert.equal((await H.state()).settings.implementerEffort, "low", "a choice wins over it");
});

test("each role's claude is given its own depth, and never the variable that would override it", async (t) => {
  environment(t, { CLAUDE_CODE_EFFORT_LEVEL: "low" });
  const calls = fake(t, { FAKE_JSON: JSON.stringify({ pass: true, reason: "ok" }) });
  const H = await host(t, { settings: { cloudModel: "claude-opus-5-6", cloudEffort: "max", eventModel: "claude-sonnet-5-6", eventEffort: "xhigh", localModel: "claude-opus-5-6", implementerEffort: "high", finalReview: false }, world: world({ checks: [{ name: "goes", steps: [{ intent: "go" }], expect: ["it went"] }] }) });
  await H.say("hello");
  await H.api("event", { intent: "go", screen: "Main" });
  await H.api("stage/checks", {});
  await until(async () => (await H.state()).conversation.checksRun, "the scenario");
  assert.deepEqual((await H.state()).conversation.checksRun.results[0].expect.map((e) => e.pass), [true]);

  // a job, as the stand-in's designer starts one through its hand when the person says to implement
  mkdirSync(join(H.repo, "src"));
  writeFileSync(join(H.repo, "src", "frames.mjs"), 'export function frameStats(timestamps, targetHz) {\n  throw new Error("not implemented");\n}\n');
  await H.api("checks", { name: "unit", run: "grep -q written src/frames.mjs", timeout: 20 });
  process.env.FAKE_JSON = JSON.stringify({ files: [{ path: "src/frames.mjs", content: "// written" }] });
  delete process.env.FAKE_NO_JOB;
  await H.say("", { implement: true });
  const job = await until(async () => (await H.state()).jobs.find((j) => j.state === "passed"), "the job");
  assert.equal(job.local.model, "claude-opus-5-6");

  const seen = calls().filter((c) => c.args);
  assert.deepEqual(seen.map((c) => [c.role ?? (c.args.includes("--json-schema") ? "json" : "?"), arg(c, "--model"), arg(c, "--effort")]), [
    ["chat", "claude-opus-5-6", "max"],
    ["event", "claude-sonnet-5-6", "xhigh"],
    ["event", "claude-sonnet-5-6", "xhigh"],
    ["json", "claude-sonnet-5-6", "xhigh"],
    ["chat", "claude-opus-5-6", "max"],
    ["json", "claude-opus-5-6", "high"],
  ]);
  assert.ok(seen.every((c) => c.env.CLAUDE_CODE_EFFORT_LEVEL === null), "the variable does not reach them");
  assert.equal(process.env.CLAUDE_CODE_EFFORT_LEVEL, "low", "and kuron's own environment is as it was");
});

test("a job keeps its writer's depth through a revision, and a depth nobody knows does not start one", async (t) => {
  const calls = fake(t, { FAKE_JSON: JSON.stringify({ blocked: "what is a?" }) });
  const H = await host(t);
  writeFileSync(join(H.repo, "a.mjs"), "export const a = 0;\n");
  await H.api("checks", { name: "unit", run: "true", timeout: 20 });
  const D = await import("../lib/delegate.js");
  const spec = { repo: H.repo, goal: "one", spec: "a is 1", files: [{ path: "a.mjs" }], check: "unit", model: "claude-haiku-5-5" };
  assert.throws(() => D.createJob({ ...spec, effort: "ultra" }), /effort: one of low, medium, high, xhigh, max/);
  const job = D.start({ ...spec, effort: "max" });
  await D.waitFor(job.id, 20);
  assert.equal(D.status(job.id).state, "needs-cloud");
  D.updateJob(job.id, { spec: "a is 1, a number" });
  D.resume(job.id);
  // (a job that needs an answer also starts a turn of the designer, at the designer's own depth)
  const writers = () => calls().filter((c) => c.args && c.role === null);
  await until(() => writers().length === 2, "the second writer");
  await D.waitFor(job.id, 20);
  assert.deepEqual(writers().map((c) => arg(c, "--effort")), ["max", "max"]);
  // without one, the writer's own default
  const plain = D.start(spec);
  await D.waitFor(plain.id, 20);
  assert.equal(arg(writers().at(-1), "--effort"), "medium");
});

test("the time a judge and an implementer are given follows how deep they think", { timeout: 30000 }, async (t) => {
  const calls = fake(t, { FAKE_HANG: "1" }), gate = (n) => until(() => calls().filter((c) => c.args).length === n, "claude " + n);
  // the judge: a scenario with no step asks it at once. It is given five minutes at least, and more at a depth that needs it
  for (const [eventEffort, seconds, error] of [["low", 300, "演じるモデルが、考える深さ low で 300 秒を超えました"], ["max", 1800, "演じるモデルが、考える深さ max で 1800 秒を超えました"]]) {
    const n = calls().filter((c) => c.args).length, H = await host(t, { settings: { eventModel: "claude-opus-5-6", eventEffort }, world: world({ checks: [{ name: "stands", steps: [], expect: ["it stands"] }] }) });
    t.mock.timers.enable({ apis: ["setTimeout"] });
    await H.api("stage/checks", {});
    await gate(n + 1);
    t.mock.timers.tick(1000 * seconds - 1000);
    assert.equal((await H.state()).conversation.checksRun, null, "still inside its limit");
    t.mock.timers.tick(2000);
    assert.equal((await until(async () => (await H.state()).conversation.checksRun, "the judge to be ended")).results[0].error, error);
    t.mock.timers.reset();
  }
  // the implementer
  const { claudeWrite } = await import("../lib/delegate-claude.js");
  for (const [effort, seconds] of [["low", 900], ["medium", 900], ["high", 1800], ["xhigh", 2700], ["max", 3600]]) {
    const given = [];
    await claudeWrite("claude-opus-5-6", {}, null, { effort, ask: async (o) => (given.push(o.timeoutMs), { value: {} }) });
    assert.deepEqual(given, [1000 * seconds], effort);
  }
  environment(t, { KURON_DELEGATE_CALL_MS: "5000" });
  await claudeWrite("claude-opus-5-6", {}, null, { effort: "max", ask: async (o) => (assert.equal(o.timeoutMs, 5000), { value: {} }) });
});

test("a press that fails leaves the stage as it was, keeps what others changed meanwhile, and says so", { timeout: 30000 }, async (t) => {
  const calls = fake(t, { FAKE_APPLY: JSON.stringify({ values: { n: 2, half: "done" }, changes: [{ op: "add", collection: "cards", item: { text: "x" } }] }), FAKE_FAIL: "1" });
  const H = await host(t, { settings: { eventModel: "claude-haiku-5-5" }, world: world() });
  const was = (await H.state()).world.data;
  const r = await H.api("event", { intent: "go", screen: "Main" });
  assert.equal(r.error, "claude: the stand-in failed on purpose（舞台は押す前の状態に戻しました）");
  assert.deepEqual((await H.state()).world.data, was);
  // the record of the press says what happened, with the same stage before and after
  const dir = join(process.env.KURON_APP_DIR, "ws");
  const line = JSON.parse(readFileSync(join(dir, readdirSync(dir)[0], "presses", "c1.jsonl"), "utf8").trim().split("\n").at(-1));
  assert.match(line.error, /failed on purpose/);
  assert.deepEqual(line.after, line.before);

  // a press that hangs while the person edits the stage by hand; then the press is stopped by its time limit
  process.env.FAKE_HANG = "1";
  const before = calls().length;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pressed = H.api("event", { intent: "go", screen: "Main" });
  const spin = async (f) => { while (!(await f())) await new Promise((r) => setImmediate(r)) };
  await spin(async () => (await H.state()).world.data.values.half === "done");
  await H.api("edit", { kind: "device", device: "Mac", frame: "phone" });
  t.mock.timers.tick(179_000);
  assert.equal(gone(calls()[before].pid), false, "still inside its limit");
  t.mock.timers.tick(2_000);
  const late = await pressed;
  t.mock.timers.reset();
  assert.equal(late.error, "演じるモデルが、考える深さ low で 180 秒を超えました（舞台は押す前の状態に戻しました）");
  await until(() => gone(calls()[before].pid), "claude to end");
  const now = (await H.state()).world.data;
  assert.deepEqual(now.values, was.values);
  assert.deepEqual(now.collections, was.collections);
  assert.equal(now.screens[0].frame, "phone", "the person's edit stays");
});

test("a press may think as long as its depth needs", { timeout: 30000 }, async (t) => {
  const calls = fake(t, { FAKE_HANG: "1" });
  const H = await host(t, { settings: { eventModel: "claude-opus-5-6", eventEffort: "max" }, world: world() });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pressed = H.api("event", { intent: "go", screen: "Main" });
  while (!calls().length) await new Promise((r) => setImmediate(r));
  t.mock.timers.tick(1_799_000);
  assert.equal(gone(calls()[0].pid), false);
  t.mock.timers.tick(2_000);
  assert.equal((await pressed).error, "演じるモデルが、考える深さ max で 1800 秒を超えました");
  t.mock.timers.reset();
  await until(() => gone(calls()[0].pid), "claude to end");
});

test("a model's name is kept as it is passed on, when it is saved and when an older file is read", async (t) => {
  const calls = fake(t);
  const H = await host(t, { settings: { cloudModel: "Claude-fable-5-2", eventModel: "Fable", localModel: "Opus", visionModel: "", skeletonModel: "", extendModel: "qwen3.5:4b" } });
  const names = (s) => [s.cloudModel, s.eventModel, s.localModel, s.visionModel];
  assert.deepEqual(names((await H.state()).settings), ["claude-fable-5-2", "fable", "opus", "qwen3.5:4b"]);
  assert.deepEqual(names(H.file()), ["claude-fable-5-2", "fable", "opus", "qwen3.5:4b"]);
  await H.say("hello");
  assert.equal(arg(calls()[0], "--model"), "claude-fable-5-2");
  assert.deepEqual((await H.state()).conversation.messages.at(-1).models, ["claude-fable-5-2"], "the stand-in answers as the model it was given");

  // any name can be saved, one that does not exist too: whether a role can use it is said, not refused
  await H.api("settings", { cloudModel: " Claude-Opus-5-6 ", eventModel: "Codex:GPT-6.1-Sol", localModel: "no-such-model-for-checks", visionModel: "HAIKU", skeletonModel: "designer" });
  let s = (await H.state()).settings;
  assert.deepEqual(names(s), ["claude-opus-5-6", "codex:GPT-6.1-Sol", "no-such-model-for-checks", "haiku"]);
  assert.equal(s.skeletonModel, "designer");
  assert.equal(s.extendModel, "no-such-model-for-checks", "the last implementer on this Mac is kept for parts_extend");
  await H.api("settings", { localModel: "codex:gpt-6.1-sol" });
  await H.api("settings", { localModel: "claude-opus-5-6" });
  assert.equal((await H.state()).settings.extendModel, "no-such-model-for-checks", "and only a model on this Mac takes its place");
  await H.again();
  s = (await H.state()).settings;
  assert.deepEqual(names(s), ["claude-opus-5-6", "codex:GPT-6.1-Sol", "claude-opus-5-6", "haiku"]);
});

test("the model fields get one list from the host, and each role is told where its model runs", async (t) => {
  fake(t);
  t.after(() => (have = ["qwen3.5:4b", "inkling-2-mini:latest"]));
  const H = await host(t), roles = async (b) => (await H.api("settings", b), (await H.api("models")).roles);
  const m = await H.api("models");
  assert.deepEqual(m.claude, ["claude-fable-5-2", "claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5", "claude-opus-5-5", "claude-sonnet-5-5"]);
  assert.deepEqual(m.aliases, ["fable", "opus", "sonnet", "haiku", "opusplan", "default", "best"]);
  assert.deepEqual(m.local, have);
  const brief = (r) => [r.place, r.usable, r.here];
  // the settings as they come: opus, inkling-2-mini, claude-haiku-5-5, qwen3.5:4b
  assert.deepEqual(Object.fromEntries(Object.entries(m.roles).map(([k, r]) => [k, brief(r)])), { cloudModel: ["claude-code", true, null], localModel: ["ollama", true, true], eventModel: ["claude-code", true, null], visionModel: ["ollama", true, true] });
  assert.equal(m.roles.cloudModel.note, "Claude Code で動きます（サブスク）");

  let r = await roles({ cloudModel: "codex:gpt-6.1-sol", localModel: "anthropic:claude-opus-5-6", eventModel: "codex:gpt-6.1-sol", visionModel: "Microsoft Copilot" });
  assert.deepEqual(brief(r.cloudModel), ["codex", false, null]);
  assert.match(r.cloudModel.note, /codex:gpt-6\.1-sol は、この役では使えません。設計役に使えるのは/);
  assert.match(r.localModel.note, /anthropic:claude-opus-5-6 は、この役では使えません。実装役に使えるのは/);
  assert.deepEqual([brief(r.eventModel), r.eventModel.note], [["codex", true, null], "Codex CLI で動きます"]);
  assert.match(r.visionModel.note, /Microsoft Copilot は、この役では使えません。画面を説明する役に使えるのは/);

  r = await roles({ cloudModel: "Microsoft Copilot", localModel: "qwen4:35b-a3b", eventModel: "openai:gpt-6.1", visionModel: "claude-haiku-5-5" });
  assert.deepEqual(brief(r.cloudModel), ["copilot", true, null]);
  assert.deepEqual([brief(r.localModel), r.localModel.note], [["ollama", true, false], "この Mac の Ollama に入っていません"]);
  assert.equal(r.eventModel.note, "openai の API で動きます");
  have = null;
  const down = await H.api("models");
  assert.deepEqual(down.local, []);
  assert.deepEqual(brief(down.roles.localModel), ["ollama", true, null], "not known, which is not the same as missing");
  assert.match(down.roles.localModel.note, /Ollama が動いていない/);
  // a model of Ollama's own cloud is asked for through the Ollama here, but it does not run here
  have = ["qwen3-vl:235b-cloud"];
  r = await roles({ visionModel: "qwen3-vl:235b-cloud", eventModel: "glm-4.6:cloud" });
  assert.deepEqual([brief(r.visionModel), r.visionModel.note], [["ollama", true, true], "Ollama のクラウドで動きます（渡した物はこの Mac の外へ送られます）"]);
  assert.deepEqual([brief(r.eventModel), r.eventModel.note], [["ollama", true, false], "Ollama のクラウドで動きます（渡した物はこの Mac の外へ送られます）。この Mac の Ollama に入っていません"]);
});

test("a message sent while the designer still speaks is turned down before anything of it is kept", async (t) => {
  const calls = fake(t, { FAKE_HANDS: JSON.stringify({ SLOW: [["sleep", 60000]] }) }), H = await host(t, { world: world() });
  await H.api("send", { text: "SLOW" });
  await until(() => calls().length, "the designer");
  await H.api("edit", { kind: "device", device: "Mac", frame: "phone", note: "smaller" });
  const png = "data:image/png;base64,iVBORw0KGgo=";
  for (const [path, body] of [["send", { text: "one more thing", images: [png] }], ["send", { text: "", implement: true }], ["edit/tell", { text: "and this" }], ["edit/tell", {}]]) assert.equal((await H.api(path, body)).error, "前の返答を待っています");
  const { conversation: c } = await H.state();
  assert.deepEqual([c.messages.map((m) => m.text), c.handEdits.length], [["SLOW"], 1], "nor are the hand edits taken for told");
  for (const dir of ["attachments", "stage"]) assert.equal(existsSync(join(H.repo, ".kuron", dir)), false);
  await H.api("stop", {});
  await until(async () => !(await H.state()).conversation.busy, "the stop");
  await H.say("one more thing");
  assert.deepEqual((await H.state()).conversation.messages.filter((m) => m.role === "user").length, 2, "sent again, it stands there once");
});

test("the page is told to start the app again when any code the app runs has changed", async (t) => {
  fake(t);
  // a host of its own, from a copy of the code: an app that runs from this folder is not to be told so
  const root = temp(t, "code"), from = fileURLToPath(new URL("../", import.meta.url)), later = new Date(Date.now() + 60_000);
  for (const d of ["bin", "lib", "web", "ui"]) cpSync(join(from, d), join(root, d), { recursive: true, filter: (p) => ![join(from, "lib", "modules"), join(from, "web", "dist")].includes(p) });
  for (const d of [join("lib", "modules"), "node_modules"]) symlinkSync(realpathSync(join(from, d)), join(root, d));
  environment(t, { KURON_APP_DIR: join(root, "app-data"), KURON_DELEGATE_DIR: join(root, "jobs") });
  const { serveApp } = await import(pathToFileURL(join(root, "lib", "app", "server.js")).href), up = await serveApp();
  t.after(() => up.close());
  const stale = async () => (await (await fetch(`http://127.0.0.1:${up.port}/api/app/state?token=${up.token}`)).json()).stale;
  assert.equal(await stale(), false);
  for (const f of ["lib/spec.js", "lib/models.js", "lib/m365.js", "lib/moves.js", "lib/app/claude-turn.js", "web/stage-format.js", "bin/kuron.js"]) {
    const file = join(root, f), was = statSync(file);
    utimesSync(file, was.atime, later);
    assert.equal(await stale(), true, f);
    utimesSync(file, was.atime, was.mtime);
  }
  assert.equal(await stale(), false);
});

test("a role given a model it cannot use says so in words, and nothing is started or sent to Ollama for it", async (t) => {
  const calls = fake(t);
  const H = await host(t, { settings: { cloudModel: "codex:gpt-6.1-sol", localModel: "anthropic:claude-opus-5-6" }, world: world({ checks: [{ name: "goes", steps: [{ intent: "go" }], expect: ["it went"] }] }) });
  asked.length = 0;
  const said = await H.say("hello");
  assert.match(said.error, /^codex:gpt-6\.1-sol は、この役では使えません。設計役に使えるのは/);
  assert.equal((await H.state()).conversation.messages.length, 0, "the message stays in the person's box");
  // a turn kuron starts by itself has nobody to hear an error: the conversation shows it
  await H.api("scene-status", { value: "sea", ok: false, error: "no GPU" });
  const c = (await H.state()).conversation;
  assert.equal(c.busy, false);
  assert.match(c.messages.at(-1).error, /この役では使えません/);

  // hand edits wait for a designer that can hear them
  await H.api("edit", { kind: "device", device: "Mac", frame: "phone", note: "smaller" });
  assert.match((await H.api("edit/tell", {})).error, /この役では使えません/);
  assert.equal((await H.state()).conversation.handEdits.length, 1);

  // the implementer: before the designer's turn when the person says to implement, and to the designer when it starts a job
  await H.api("settings", { cloudModel: "claude-opus-5-6" });
  assert.match((await H.say("", { implement: true })).error, /^anthropic:claude-opus-5-6 は、この役では使えません。実装役に使えるのは/);
  assert.equal(calls().length, 0, "no claude was run for any of it");
  await H.api("checks", { name: "unit", run: "true" });
  delete process.env.FAKE_NO_JOB;
  assert.match((await H.say("please IMPLEMENT it")).text, /the implementer anthropic:claude-opus-5-6 cannot be used for this role/);
  assert.equal((await H.state()).jobs.length, 0);

  // a scenario cannot be played by Microsoft Copilot, which only the person can ask
  await H.api("settings", { eventModel: "Microsoft Copilot" });
  const events = await fetch(H.base() + "/api/app/events?token=" + H.token()), reader = events.body.getReader();
  await H.api("stage/checks", {});
  let heard = "";
  while (!heard.includes("stagecheck")) heard += new TextDecoder().decode((await reader.read()).value);
  await reader.cancel();
  assert.match(heard, /筋書きは Microsoft Copilot では演じられません/);
  assert.deepEqual(asked, [], "Ollama was not asked for anything");
});

test("the first rough shape is drawn by the model the settings name", async (t) => {
  const shape = { name: "Counter", lang: "en", screens: [{ name: "Main", device: "Mac", frame: "desktop", parts: [{ kind: "heading", text: "Counter" }, { kind: "button", text: "+", intent: "add" }] }] };
  const calls = fake(t, { FAKE_JSON: JSON.stringify(shape) }), drawn = () => calls().filter((c) => c.args && c.role === null).map((c) => [arg(c, "--model"), arg(c, "--effort")]);
  const H = await host(t, { settings: { cloudModel: "claude-opus-5-6", cloudEffort: "max" } });
  await H.say("a counter");
  await until(() => drawn().length, "the skeleton");
  assert.deepEqual(drawn(), [["claude-haiku-5-5", "medium"]], "a small model, unless the person says otherwise");
  await H.api("conversations/new", {});
  await H.api("settings", { skeletonModel: "designer" });
  await H.say("a counter");
  await until(() => drawn().length === 2, "the skeleton");
  assert.deepEqual(drawn()[1], ["claude-opus-5-6", "medium"], "the designer's model, at the depth the skeleton always had");
  await H.api("conversations/new", {});
  await H.api("settings", { skeletonModel: "" });
  await H.say("a counter");
  assert.equal(drawn().length, 2, "none");
});

test("the screen can be described by any model a picture can be sent to, and a failure is shown", async (t) => {
  const { Vision } = await import("../lib/app/vision.js");
  const calls = fake(t, { FAKE_TEXT: "地図が開いています。" }), dir = temp(t, "vision"), told = [];
  const settings = { visionModel: "claude-haiku-5-5" };
  const v = new Vision({ dir, emit: (e) => told.push(e.stats), settings: () => settings });
  const frame = (name) => { const path = join(dir, name + ".jpg"); writeFileSync(path, Buffer.from([0xff, 0xd8, 0xff, 0xd9])); const key = { name, path, caption: null }; v.keyframes.push(key); return key; };
  await v.caption(frame("a"));
  assert.equal(v.stats().lastKey.caption, "地図が開いています。");
  assert.deepEqual(v.stats().describer, { model: "claude-haiku-5-5", here: false }, "the screen can say that the picture leaves this Mac");
  assert.deepEqual([arg(calls()[0], "--model"), arg(calls()[0], "--tools"), arg(calls()[0], "--effort")], ["claude-haiku-5-5", "Read", "low"]);
  assert.match(calls()[0].input, /Read tool: .*image-0\.jpg/);

  for (const [model, words] of [["qwen3.5:4b", /^Ollama: model not found/], ["Microsoft Copilot", /^Microsoft Copilot は、この役では使えません/]]) {
    settings.visionModel = model;
    await v.caption(frame(model.slice(0, 4)));
    assert.equal(v.stats().lastKey.caption, null);
    assert.match(v.stats().captionError, words);
    assert.match(told.at(-1).captionError, words, "and the page hears it");
  }
  assert.equal(asked.at(-1).model, "qwen3.5:4b");
  assert.equal(v.stats().describer.here, false);
  have = null;
  t.after(() => (have = ["qwen3.5:4b", "inkling-2-mini:latest"]));
  settings.visionModel = "qwen3.5:4b";
  await v.caption(frame("b"));
  assert.equal(v.stats().captionError, "Ollama に届きません");
  assert.equal(v.stats().describer.here, true);
  settings.visionModel = "haiku";
  await v.caption(frame("c"));
  assert.equal(v.stats().captionError, null, "gone once a frame is described again");
  // a model of Ollama's own cloud gets the picture as well, and the screen says that it left this Mac
  have = ["qwen3-vl:235b-cloud"];
  settings.visionModel = "qwen3-vl:235b-cloud";
  await v.caption(frame("d"));
  assert.deepEqual([v.stats().describer, asked.at(-1).model, asked.at(-1).messages[0].images.length], [{ model: "qwen3-vl:235b-cloud", here: false }, "qwen3-vl:235b-cloud", 1]);
  // one that does not answer: how long it was given, in the person's words
  settings.visionModel = "haiku";
  process.env.FAKE_HANG = "1";
  const n = calls().filter((c) => c.args).length;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const late = v.caption(frame("e"));
  await until(() => calls().filter((c) => c.args).length > n, "claude");
  t.mock.timers.tick(121_000);
  await late;
  t.mock.timers.reset();
  assert.equal(v.stats().captionError, "モデルが 120 秒のうちに答えませんでした");
});
