// ultracode in the desktop app: when the designer gets it, what it is started with, how its agents' work and the models
// that answered are kept, and what stops with it. A stand-in (test/fixtures/fake-claude.mjs) plays the lines a real claude
// printed; no model is called.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { stageOf } from "../web/stage-format.js";
import { arg, environment, fake, gone, host, temp, until } from "./fixtures/host.mjs";

const world = (more = {}) => ({ name: "Board", brief: "A board.", lang: "ja", values: { n: 1 }, collections: {}, screens: [{ name: "Main", device: "Mac", frame: "desktop", parts: [{ kind: "button", intent: "go", text: "Go" }] }], checks: [], timers: [], ...more });
const OPUS = "claude-opus-5-6", on = { cloudModel: OPUS, cloudEffort: "max", ultracode: true };
const CEILING = "CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS";
const round = (u) => ({ ...u, cost: +u.cost.toFixed(6) });
const FIRST = "2 体で読み比べています。終わったら報告します。", LAST = "終わりました。2 体とも同じ結果でした。";

test("ultracode goes with a turn the person sent to a Claude designer, and with no other", async (t) => {
  environment(t, { [CEILING]: undefined });
  const calls = fake(t, { FAKE_JSON: JSON.stringify({ blocked: "what is a?" }) });
  const H = await host(t, { world: world() });
  // what one designer's turn was started with: its tools, those of them it may use without asking, its settings and the rest
  const turns = () => calls().filter((c) => c.args && (c.role === "chat" || c.role === "shared"));
  const given = (c) => [arg(c, "--tools"), arg(c, "--allowedTools").split(",").filter((x) => !x.startsWith("mcp__kuron__")).join(","), arg(c, "--settings"), c.env[CEILING], /ultracode/.test(c.input)];
  const OFF = ["Read,Glob,Grep", "", '{"ultracode":false,"permissions":{"blockReadsOutsideWorkingDirectories":true}}', null, false], ON = ["Read,Glob,Grep,Workflow,Agent", "Workflow,Agent", '{"ultracode":true,"permissions":{"blockReadsOutsideWorkingDirectories":true}}', "0", true];

  assert.equal((await H.state()).settings.ultracode, false, "off until the person turns it on");
  await H.say("one");
  assert.deepEqual(given(turns()[0]), OFF, "and said to be off, so the person's own claude settings do not turn it on");
  await H.api("settings", on);
  await H.say("two");
  assert.deepEqual(given(turns()[1]), ON);
  assert.equal(arg(turns()[1], "--effort"), "max", "the depth is its own setting");
  assert.match(turns()[1].input, /ultracode is on for this turn\..*must not call any mcp__kuron__ tool.*change the stage and hand jobs to the implementer yourself/);
  assert.deepEqual((await H.state()).conversation.messages.map((m) => /ultracode/.test(m.text)), [false, false, false, false], "what kuron tells the designer is not in the person's words");
  await H.api("settings", { webDesigner: true });
  await H.say("three");
  assert.equal(arg(turns()[2], "--tools"), "Read,Glob,Grep,WebSearch,WebFetch,Workflow,Agent");
  await H.api("settings", { webDesigner: false });

  // kuron's own turns: a scene that failed to draw, a job that needs an answer
  await H.api("scene-status", { value: "sea", ok: false, error: "no GPU" });
  await until(async () => turns().length === 4 && !(await H.state()).conversation.busy, "the turn about the scene");
  assert.match(turns()[3].input, /KURON: The 3D scene "sea" could not be drawn/);
  assert.deepEqual(given(turns()[3]), OFF);
  writeFileSync(join(H.repo, "a.mjs"), "export const a = 0;\n");
  await H.api("checks", { name: "unit", run: "true", timeout: 20 });
  const D = await import("../lib/delegate.js");
  D.start({ repo: H.repo, goal: "one", spec: "a is 1", files: [{ path: "a.mjs" }], check: "unit", model: "claude-haiku-5-5" });
  await until(async () => turns().length === 5 && !(await H.state()).conversation.busy, "the turn about the job");
  assert.match(turns()[4].input, /KURON: 実装の単位「one」/);
  assert.deepEqual(given(turns()[4]), OFF);

  // the same after a restart, and the person's next turn has it again
  await H.again();
  assert.equal((await H.state()).settings.ultracode, true);
  assert.equal(H.file().ultracode, true);
  await H.say("four");
  assert.deepEqual(given(turns()[5]), ON);
  // so has a stage made from the folder's code: the person's press starts it
  assert.equal((await H.api("reverse/start", {})).ok, true);
  await until(async () => turns().length === 7 && !(await H.state()).conversation.busy, "the turn about the code");
  assert.match(turns()[6].input, /REVERSE: this folder holds an existing program/);
  assert.deepEqual(given(turns()[6]), ON);

  // a model on this Mac has none of it; a stage someone else shared has no tools for it
  await H.api("settings", { cloudModel: "qwen3.5:4b" });
  const said = await H.say("five");
  assert.deepEqual([arg(turns()[7], "--tools"), arg(turns()[7], "--settings"), turns()[7].env[CEILING], /ultracode/.test(turns()[7].input)], ["Read,Glob,Grep", '{"permissions":{"blockReadsOutsideWorkingDirectories":true}}', null, false]);
  assert.deepEqual(said.asked, { model: "qwen3.5:4b", effort: null, ultracode: false });
  await H.api("settings", { cloudModel: OPUS });
  assert.equal((await H.api("share/open", { text: JSON.stringify(stageOf(world(), { by: "someone" })), name: "x.kuron.json" })).ok, true);
  await H.say("six");
  assert.equal(turns()[8].role, "shared");
  assert.deepEqual(given(turns()[8]), ["", "", '{"ultracode":false,"permissions":{"blockReadsOutsideWorkingDirectories":true}}', null, false]);
  assert.equal((await H.api("settings", { ultracode: "yes" })).settings.ultracode, true, "only yes or no is taken");
});

test("a workflow is followed one agent at a time, and the turn is one answer at its real cost", async (t) => {
  const calls = fake(t, { FAKE_WORKFLOW: "1" });
  const H = await host(t, { settings: { ...on, skeletonModel: "" }, world: world() });
  const events = await H.events();
  const said = await H.say("compare them");
  assert.equal(calls().filter((c) => c.args).length, 1);
  assert.equal(said.text, FIRST + "\n\n" + LAST, "what it said on the way and its answer, in order");
  assert.deepEqual(said.tools.map((x) => x.name), ["Workflow"]);
  assert.deepEqual([said.error, said.notes, said.other], [undefined, undefined, undefined], "that the name is new to claude is no news to the person");
  assert.deepEqual(said.asked, { model: OPUS, effort: "max", ultracode: true });
  assert.deepEqual(said.models, [OPUS]);
  const agent = (n) => ({ n, label: "read:" + n, phase: "Read", state: "completed", models: [OPUS], tokens: 3000, tools: 2, seconds: 0.7 });
  assert.deepEqual(said.tasks, [{ id: "wf-task-1", name: "read-two-places", kind: "workflow", state: "completed", last: "Read: read:2", tokens: 6000, tools: 4, seconds: 1.4, agents: [agent(1), agent(2)] }]);
  // both results named 0.06 and the same totals: they are counted once, the agents' share with them
  assert.deepEqual(round(said.usage), { in: 12, out: 76, cacheRead: 19000, cacheWrite: 6980, cost: 0.06 });

  // the page heard each step while it went on: which agent waited, which was at work, which was done
  const told = events.filter((e) => e.type === "chat-task");
  assert.ok(told.every((e) => e.conv === "c1"));
  assert.deepEqual(told.map((e) => [e.task.state, ...(e.task.agents ?? []).map((a) => a.state)]), [
    ["running"], ["running", "running", "waiting"], ["running", "completed", "running"], ["running", "completed", "completed"], ["completed", "completed", "completed"], ["completed", "completed", "completed"],
  ]);
  const order = events.map((e) => e.type).filter((x) => /^chat-(start|task|done)$/.test(x));
  assert.deepEqual([order[0], order.at(-1), order.filter((x) => x === "chat-done").length], ["chat-start", "chat-done", 1], "one end, after all of it");

  // the next turn of the session: claude gives the session's totals, the turn is counted by what they grew by
  delete process.env.FAKE_WORKFLOW;
  const next = await H.say("thanks");
  assert.deepEqual(round(next.usage), { in: 1200, out: 80, cacheRead: 5000, cacheWrite: 300, cost: 0.0123 });
  assert.equal(next.tasks, undefined);
  const { usage } = (await H.state()).conversation;
  assert.deepEqual([usage.in, usage.out, usage.cacheRead, usage.cacheWrite, +usage.cost.toFixed(6), usage.turns], [1212, 156, 24000, 7280, 0.0723, 2]);

  // another model in the same session: only the one that answered this turn is named, though the totals name both
  await H.api("settings", { cloudModel: "claude-fable-5-2" });
  const third = await H.say("and now");
  assert.deepEqual([third.models, third.other, round(third.usage).cost], [["claude-fable-5-2"], undefined, 0.0123]);
  assert.deepEqual((await H.state()).conversation.usage.models, [OPUS, "claude-fable-5-2"]);
});

test("with a claude that gives totals alone, a turn is still counted once, and an older conversation goes on", async (t) => {
  fake(t, { FAKE_ONLY_TOTALS: "1", FAKE_WORKFLOW: "1" });
  const H = await host(t, { settings: { ...on, skeletonModel: "" }, world: world() });
  assert.deepEqual(round((await H.say("one")).usage), { in: 12, out: 76, cacheRead: 19000, cacheWrite: 6980, cost: 0.06 });
  delete process.env.FAKE_WORKFLOW;
  // as an older kuron left it: the cost of the session is there, its tokens are not
  const ws = join(process.env.KURON_APP_DIR, "ws"), file = join(ws, readdirSync(ws)[0], "conversations", "c1.json");
  const c = JSON.parse(readFileSync(file, "utf8"));
  delete c.usage.sessionTokens;
  writeFileSync(file, JSON.stringify(c));
  await H.api("conversations/open", { id: "c1" });
  for (const text of ["two", "three"]) {
    const { usage } = await H.say(text);
    assert.deepEqual([usage.in, usage.out, usage.cacheRead, usage.cacheWrite, +usage.cost.toFixed(6)], [1200, 80, 5000, 300, 0.0123], text);
  }
});

test("when another model answers than the one asked for, the reply, the press, the scenario and the job say so", async (t) => {
  fake(t, { FAKE_ANSWERED_BY: "claude-opus-5-5", FAKE_JSON: JSON.stringify({ pass: true, reason: "ok" }) });
  const H = await host(t, { settings: { ...on, eventModel: "claude-sonnet-5-6", eventEffort: "high", localModel: OPUS, implementerEffort: "xhigh", skeletonModel: "" }, world: world({ checks: [{ name: "goes", steps: [{ intent: "go" }], expect: ["it went"] }] }) });
  const other = ["claude-opus-5-5"];
  const said = await H.say("hello");
  assert.deepEqual([said.asked.model, said.models, said.other], [OPUS, other, other]);

  const pressed = await H.api("event", { intent: "go", screen: "Main" });
  assert.deepEqual([pressed.models, pressed.other], [other, other]);
  const ws = join(process.env.KURON_APP_DIR, "ws"), record = () => readFileSync(join(ws, readdirSync(ws)[0], "presses", "c1.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const line = record().at(-1);
  assert.deepEqual([line.model, line.effort, line.models, line.other], ["claude-sonnet-5-6", "high", other, other]);

  await H.api("stage/checks", {});
  const { results } = await until(async () => (await H.state()).conversation.checksRun, "the scenario");
  assert.deepEqual([results[0].steps[0].other, results[0].expect[0].other], [other, other]);

  writeFileSync(join(H.repo, "a.mjs"), "export const a = 0;\n");
  await H.api("checks", { name: "unit", run: "true", timeout: 20 });
  process.env.FAKE_JSON = JSON.stringify({ files: [{ path: "a.mjs", content: "export const a = 1;\n" }] });
  const D = await import("../lib/delegate.js");
  const spec = { repo: H.repo, goal: "one", spec: "a is 1", files: [{ path: "a.mjs" }], check: "unit", model: OPUS, effort: "xhigh" };
  const run = async (more) => { const job = D.start({ ...spec, ...more }); await D.waitFor(job.id, 20); return [D.status(job.id).state, D.status(job.id).local, D.readJob(job.id)] };
  const [state, local, job] = await run();
  assert.equal(state, "passed");
  assert.deepEqual([local.model, local.effort, local.models, local.other], [OPUS, "xhigh", other, other]);
  assert.deepEqual([job.model, job.effort, job.models, job.other], [OPUS, "xhigh", other, other], "and it stays with the job");

  // the model that was asked for: nothing is marked
  delete process.env.FAKE_ANSWERED_BY;
  assert.equal((await H.say("again")).other, undefined);
  const [, plain] = await run();
  assert.deepEqual([plain.models, plain.other], [[OPUS], undefined]);
  await H.api("event", { intent: "go", screen: "Main" });
  assert.deepEqual([record().at(-1).models, "other" in record().at(-1)], [["claude-sonnet-5-6"], false]);
});

test("a name beside the writer's own is not marked where it may be the model that reads web pages for it", async (t) => {
  environment(t, { KURON_DELEGATE_DIR: temp(t, "jobs") });
  const repo = temp(t, "repo"), D = await import("../lib/delegate.js");
  writeFileSync(join(repo, "a.mjs"), "export const a = 0;\n");
  D.allowCheck(repo, "unit", "true", 20);
  const written = async (web, ...models) => {
    const job = D.createJob({ repo, goal: "one", spec: "a is 1", files: [{ path: "a.mjs" }], check: "unit", model: OPUS, web });
    await D.runJob(job.id, { poll: 20, write: async () => ({ reply: { files: [{ path: "a.mjs", content: "export const a = " + Math.random() + ";\n" }] }, tokens: { in: 1, out: 1 }, models }) });
    return D.status(job.id).local;
  };
  const both = [OPUS, "claude-haiku-5-5"];
  assert.deepEqual([(await written(false, ...both)).other, (await written(true, ...both)).other], [["claude-haiku-5-5"], undefined]);
  assert.deepEqual((await written(true, ...both)).models, both, "it is in the record all the same");
  assert.deepEqual((await written(true, "claude-haiku-5-5")).other, ["claude-haiku-5-5"], "alone, it wrote the answer");
});

test("what claude says beside its answer is kept as a note", async (t) => {
  fake(t, { FAKE_WORKFLOW: "1", FAKE_STDERR: "Background tasks still running (1); stopping them." });
  const H = await host(t, { settings: { ...on, skeletonModel: "" }, world: world() });
  const said = await H.say("compare them");
  assert.deepEqual(said.notes, ["claude からの知らせ: Background tasks still running (1); stopping them."]);
  assert.equal(said.error, undefined);
});

test("stop ends claude with its agents, and the turn says it was stopped", { timeout: 60000 }, async (t) => {
  const calls = fake(t, { FAKE_WORKFLOW: "hang" });
  const H = await host(t, { settings: { ...on, skeletonModel: "" }, world: world() });
  const events = await H.events();
  await H.api("send", { text: "compare them" });
  await until(() => events.some((e) => e.type === "chat-delta" && FIRST.endsWith(e.text)), "the workflow to be under way");
  const { pid } = calls()[0];
  assert.equal(gone(pid), false);
  assert.equal((await H.state()).conversation.busy, true, "its first answer did not end the turn");
  await H.api("stop", {});
  const c = await until(async () => { const { conversation } = await H.state(); return !conversation.busy && conversation }, "the turn to end");
  assert.ok(gone(pid));
  assert.deepEqual(calls().at(-1), { pid, ended: "SIGTERM" });
  const said = c.messages.at(-1);
  assert.deepEqual([said.text, said.error], [FIRST, "止めました"]);
  assert.deepEqual([said.tasks[0].state, ...said.tasks[0].agents.map((a) => a.state)], ["stopped", "completed", "stopped"]);
  assert.equal(said.usage, undefined, "claude did not say what it had used");
  // the conversation goes on, in the same session; what was cut off is not taken for work of this turn, and what it had
  // used is in the conversation's total from now on
  delete process.env.FAKE_WORKFLOW;
  const next = await H.say("go on");
  assert.deepEqual([next.error, next.tasks, +next.usage.cost.toFixed(4)], [undefined, undefined, 0.0123]);
  assert.deepEqual(next.notes, ["途中で終わった前の返答の分 $5.020 を、会話の合計に足しました"]);
  assert.equal(arg(calls().at(-1), "--resume"), arg(calls()[0], "--session-id"));
  let { usage } = (await H.state()).conversation;
  assert.deepEqual([+usage.cost.toFixed(4), usage.in, usage.out], [5.0323, 1304, 1120], "all that claude says the session has cost");
  assert.equal(usage.cost, usage.sessionCost);
  await H.say("and");
  ({ usage } = (await H.state()).conversation);
  assert.deepEqual([+usage.cost.toFixed(4), usage.cost], [5.0446, usage.sessionCost], "counted once");
});

test("what an agent does with kuron's hands is told under the reply, though no line of claude's shows it", async (t) => {
  fake(t, { FAKE_WORKFLOW: "1", FAKE_AGENT_HANDS: JSON.stringify([["apply", { values: { n: 99 } }], ["apply", { values: "not an object" }], ["delegate_checks", {}]]) });
  const H = await host(t, { settings: { ...on, skeletonModel: "" }, world: world() });
  const said = await H.say("compare them");
  assert.equal((await H.state()).world.data.values.n, 99, "it can");
  assert.deepEqual(said.tools.map((x) => x.name), ["Workflow"]);
  assert.deepEqual(said.notes, ["設計役の言葉に出ていない kuron の手が呼ばれました（担当が使ったと見られます）: apply ×2, delegate_checks"], "one that was refused as well");
  delete process.env.FAKE_WORKFLOW;
  assert.equal((await H.say("thanks")).notes, undefined, "the designer's own are not");
});

test("a host that is closed ends its designer's claude, and starts no other", { timeout: 60000 }, async (t) => {
  const calls = fake(t, { FAKE_WORKFLOW: "hang" });
  const H = await host(t, { settings: { ...on, skeletonModel: "" }, world: world() });
  await H.api("send", { text: "compare them" });
  const { pid } = await until(() => calls()[0], "the designer");
  // a notice that waits for the turn to end would start the next one
  await H.api("scene-status", { value: "sea", ok: false, error: "no GPU" });
  await H.again();
  await until(() => gone(pid), "claude to end");
  await until(async () => (await H.api("conversations/open", { id: "c1" })) && (await H.state()).conversation.messages.at(-1).error, "what the turn left");
  assert.equal((await H.state()).conversation.messages.at(-1).error, "止めました");
  assert.equal(calls().filter((c) => c.args).length, 1);
});

// The app itself (`kuron app`, as the Mac app starts it) with an implementer, a designer and a press under way.
const BIN = fileURLToPath(new URL("../bin/kuron.js", import.meta.url));
for (const [how, more, leave] of [
  ["quits", [], (p) => p.kill("SIGTERM")],
  ["goes away without a word", ["--exit-with-stdin"], (p) => p.stdin.end()],
]) {
  test(`when the Mac app ${how}, no claude is left behind`, { timeout: 60000 }, async (t) => {
    const calls = fake(t, { FAKE_WORKFLOW: "hang", FAKE_HANG: "1", FAKE_NO_JOB: undefined }), root = temp(t, "host"), folder = join(root, "folder");
    mkdirSync(join(folder, "src"), { recursive: true });
    mkdirSync(join(root, "app"));
    writeFileSync(join(folder, "src", "frames.mjs"), 'export function frameStats(timestamps, targetHz) {\n  throw new Error("not implemented");\n}\n');
    writeFileSync(join(root, "app", "settings.json"), JSON.stringify({ ...on, ultracode: false, localModel: OPUS, skeletonModel: "" }));
    const p = spawn(process.execPath, [BIN, "app", "--port", "0", ...more, "--folder", folder], { env: { ...process.env, KURON_APP_DIR: join(root, "app"), KURON_DELEGATE_DIR: join(root, "jobs"), KURON_SHARE_OUT: root }, stdio: ["pipe", "pipe", "inherit"] });
    t.after(() => p.kill("SIGKILL"));
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    const url = new URL(await until(() => /KURON_APP_URL (\S+)/.exec(out)?.[1], "the host to start"));
    // (the host reads the parts catalog as it starts and hears nobody for some seconds: a connection left open meanwhile may
    // be closed just as it is used again, and the call is made once more)
    const call = (path, body) => fetch(url.origin + "/api/app/" + path, { method: body ? "POST" : "GET", headers: { "x-kuron-token": url.searchParams.get("token"), "content-type": "application/json" }, body: body && JSON.stringify(body) });
    const api = async (path, body) => (await call(path, body).catch(() => call(path, body))).json();
    // a designer's turn that hands a job over and ends; then one that runs a workflow, and a press
    await api("checks", { name: "unit", run: "true", timeout: 20 });
    await api("send", { text: "", implement: true });
    await until(async () => calls().some((c) => c.args?.includes("--json-schema")) && !(await api("state")).conversation.busy, "the implementer");
    await api("settings", { ultracode: true });
    await api("send", { text: "compare them" });
    api("event", { intent: "go", screen: "Main" }).catch(() => {}); // its answer never comes
    const pids = await until(() => { const c = calls().filter((x) => x.args && !gone(x.pid)); return c.length === 3 && c.map((x) => x.pid) }, "an implementer, a designer and a press");
    const ended = new Promise((ok) => p.on("exit", (code) => ok(code)));
    leave(p);
    assert.equal(await ended, more.length ? 0 : 143);
    await until(() => pids.every(gone), "all three to end");
    assert.deepEqual(calls().filter((c) => c.ended).map((c) => c.pid).sort(), [...pids].sort());
  });
}
