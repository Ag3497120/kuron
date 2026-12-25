// A turn, a press and a run of the scenarios can go on for half an hour and more, and the person opens other conversations
// and folders meanwhile: each keeps to the stage, the conversation and the folder it began with, and whoever comes back is
// shown those same ones. A stand-in (test/fixtures/fake-claude.mjs) is the designer; no model is called.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { arg, fake, gone, host, sleep, temp, until } from "./fixtures/host.mjs";

const OPUS = "claude-opus-5-6", settings = { cloudModel: OPUS, localModel: OPUS, eventModel: "claude-haiku-5-5", skeletonModel: "", finalReview: false };
const world = (more = {}) => ({ name: "Board", brief: "A board.", lang: "ja", values: { n: 1 }, collections: {}, screens: [{ name: "Main", device: "Mac", frame: "desktop", parts: [{ kind: "button", intent: "go", text: "Go" }] }], checks: [], timers: [], ...more });
const values = async (H) => (await H.state()).world.data.values;
const idle = (H) => until(async () => !(await H.state()).conversation.busy, "the reply");
// what the app keeps for the folder (the only one so far) of a conversation
const keptBy = () => { const ws = join(process.env.KURON_APP_DIR, "ws"), dir = join(ws, readdirSync(ws)[0]); return (name) => JSON.parse(readFileSync(join(dir, name), "utf8")); };
// another folder of the person's, with a check of its own
function folder(t) {
  const dir = realpathSync(temp(t, "other"));
  mkdirSync(join(dir, ".kuron"));
  writeFileSync(join(dir, ".kuron", "checks.json"), JSON.stringify({ checks: { unit: { run: "true", timeoutSec: 20 }, other: { run: "true", timeoutSec: 20 } } }));
  return dir;
}

test("what a designer puts on the stage is seen and kept, also when the conversation was opened anew meanwhile", async (t) => {
  fake(t, { FAKE_HANDS: JSON.stringify({ SLOW: [["apply", { values: { first: 1 } }], ["sleep", 1200], ["apply", { values: { second: 2 } }]] }) });
  for (const [how, leave] of [["another one was opened and this one again", (H) => H.api("conversations/new", {})], ["it was opened again", () => {}]]) {
    const H = await host(t, { settings, world: world() }), kept = keptBy();
    await H.api("send", { text: "SLOW" });
    await until(async () => (await values(H)).first === 1, "the first hand");
    await leave(H);
    await H.api("conversations/open", { id: "c1" });
    assert.equal((await H.state()).conversation.busy, true);
    // the person changes something by hand while the designer goes on
    await H.api("edit", { kind: "device", device: "Mac", frame: "phone", note: "smaller" });
    await idle(H);
    assert.deepEqual(await values(H), { n: 1, first: 1, second: 2 }, how);
    const s = await H.state();
    assert.deepEqual([s.world.data.screens[0].frame, s.conversation.handEdits.length, s.conversation.messages.length], ["phone", 1, 2], "and so is what the person did");
    await H.api("edit", { kind: "device", device: "Mac", frame: "desktop", note: "larger" });
    await sleep(400); // the stage is written a moment after a change
    assert.deepEqual(kept("worlds/c1.json").values, { n: 1, first: 1, second: 2 });
    assert.deepEqual([kept("conversations/c1.json").messages.length, kept("conversations/c1.json").handEdits.length], [2, 2]);
  }
});

test("a press that fails puts the stage back that is in sight, also when the conversation was opened anew meanwhile", async (t) => {
  const calls = fake(t, { FAKE_HANG: "1", FAKE_APPLY: JSON.stringify({ values: { n: 2, half: "done" } }) });
  const H = await host(t, { settings, world: world() }), kept = keptBy();
  const pressed = H.api("event", { intent: "go", screen: "Main" });
  await until(async () => (await values(H)).half === "done", "the press to be half done");
  const next = H.api("event", { intent: "go", screen: "Main" }); // it waits for the first
  await H.api("conversations/new", {});
  assert.deepEqual(await values(H), {}, "another stage");
  await H.api("conversations/open", { id: "c1" });
  assert.equal((await values(H)).half, "done", "the stage as the press has made it so far");
  delete process.env.FAKE_HANG;
  process.env.FAKE_APPLY = JSON.stringify({ values: { n: 3 } });
  process.kill(calls()[0].pid, "SIGKILL");
  assert.match((await pressed).error, /（舞台は押す前の状態に戻しました）$/);
  assert.equal((await next).error, undefined, "the one that waited is played: the stage is the one it was pressed on");
  assert.deepEqual(await values(H), { n: 3 });
  await sleep(400);
  assert.deepEqual(kept("worlds/c1.json").values, { n: 3 });
});

test("a designer's work goes to the folder and the conversation it was asked in, whatever is open by then", { timeout: 60000 }, async (t) => {
  const scene = { title: "a drawing", views: [{ type: "table", data: { columns: ["a"], rows: [["1"]] } }] };
  const calls = fake(t, { FAKE_JSON: JSON.stringify({ files: [{ path: "new.mjs", content: "// written\n" }] }), FAKE_HANDS: JSON.stringify({ WORK: [["sleep", 1200], ["delegate_checks", {}], ["show_scene", scene], ["check_sources", {}], ["report_missing", { what: "smell" }], ["delegate_start", { goal: "a new file", spec: "write it", files: [{ path: "new.mjs", create: true }], check: "unit" }], ["vision_frames", {}]] }) });
  const H = await host(t, { settings, world: world() }), kept = keptBy(), other = folder(t);
  await H.api("checks", { name: "unit", run: "true", timeout: 20 });
  await H.api("send", { text: "WORK in the first folder" });
  await until(() => calls().length, "the designer");
  await H.api("folder", { path: other });
  const D = await import("../lib/delegate.js");
  const job = await until(() => D.jobs().find((j) => j.state === "passed"), "the job");
  assert.deepEqual([job.repo, existsSync(join(H.repo, "new.mjs")), existsSync(join(other, "new.mjs"))], [H.repo, true, false]);
  // the reply is in the conversation that was asked, with the checks of its own folder; the open one has none of it
  const c1 = await until(() => { const c = kept("conversations/c1.json"); return c.messages.length === 2 && c }, "the reply");
  const said = c1.messages[1].text.split("\n");
  assert.deepEqual(JSON.parse(said[0]), { unit: { run: "true", timeoutSec: 20 } });
  assert.match(said.at(-1), /recorder is not running/);
  assert.deepEqual([kept("job-owners.json"), kept("jobs-unheard.json")], [{ [job.id]: "c1" }, { [job.id]: "c1" }], "its end is for that conversation to hear");
  let s = await H.state();
  assert.deepEqual([s.folder.path, s.scene, s.jobs.length, s.jobsOther, s.conversations.length, s.conversation.messages.length], [other, null, 0, 0, 1, 0]);
  assert.equal(JSON.parse(readFileSync(join(process.env.KURON_APP_DIR, "missing.jsonl"), "utf8")).folder, H.repo);
  await H.api("folder", { path: H.repo });
  s = await H.state();
  assert.deepEqual([s.conversation.id, s.scene.title, s.world.data.provenance.count != null, s.jobs.map((j) => [j.id, j.mine])], ["c1", "a drawing", true, [[job.id, true]]]);
});

test("a notice that waited for the designer is told in its own conversation and folder, whatever is open by then", async (t) => {
  const calls = fake(t, { FAKE_HANDS: JSON.stringify({ "SLOW": [["sleep", 1200]], "could not be drawn": [["apply", { values: { sea: "drawn anew" } }]] }) });
  const H = await host(t, { settings, world: world() }), kept = keptBy(), other = folder(t);
  await H.api("send", { text: "SLOW" });
  await until(() => calls().length, "the designer");
  await H.api("scene-status", { value: "sea", ok: false, error: "no GPU" });
  await H.api("folder", { path: other });
  await until(() => kept("conversations/c1.json").messages.filter((m) => m.role === "assistant").length === 2, "both replies");
  const [first, second] = calls().filter((c) => c.role === "chat");
  assert.deepEqual([arg(second, "--add-dir"), arg(second, "--resume")], [H.repo, arg(first, "--session-id")]);
  assert.match(second.input, new RegExp(`^\\[kuron\\] folder: ${H.repo} · stage: Board · `));
  const { data: open } = (await H.state()).world;
  assert.deepEqual([open.values, (await H.state()).conversations.length], [{}, 1], "nothing of it is in the open one");
  await sleep(300);
  assert.equal(kept("worlds/c1.json").values.sea, "drawn anew");
});

test("a job that needs the designer of another conversation is answered with that conversation's stage in its hands", { timeout: 60000 }, async (t) => {
  const start = ["delegate_start", { goal: "one", spec: "a is one", files: [{ path: "a.mjs", create: true }], check: "unit" }];
  const calls = fake(t, { FAKE_JSON: JSON.stringify({ blocked: "what is a?" }), FAKE_HANDS: JSON.stringify({ IMPLEMENT: [start], "判断を待っています": [["apply", { values: { answered: 1 } }], ["delegate_stop", { id: "{job}" }]] }) });
  const H = await host(t, { settings, world: world() }), kept = keptBy();
  // the check of an earlier job holds the one that will need an answer until another conversation is open
  await H.api("checks", { name: "unit", run: "true", timeout: 20 });
  await H.api("checks", { name: "slow", run: "sleep 1.5", timeout: 20 });
  const D = await import("../lib/delegate.js");
  writeFileSync(join(H.repo, "b.mjs"), "0\n");
  D.start({ repo: H.repo, goal: "before it", spec: "b", files: [{ path: "b.mjs" }], check: "slow", model: OPUS }, { write: async () => ({ reply: { files: [{ path: "b.mjs", content: "1\n" }] }, tokens: { in: 1, out: 1 } }) });
  await H.say("", { implement: true });
  await H.api("conversations/new", {});
  await until(() => kept("conversations/c1.json").messages.filter((m) => m.role === "assistant").length === 2, "the answer");
  assert.match(calls().filter((c) => c.role === "chat")[1].input, /· stage: Board ·/);
  assert.deepEqual((await H.state()).world.data.values, {}, "the open stage is not touched");
  await sleep(300);
  assert.equal(kept("worlds/c1.json").values.answered, 1);
});

test("what the scenarios came to is kept beside what was said while they were played", async (t) => {
  const calls = fake(t, { FAKE_HANG: "1" });
  const H = await host(t, { settings, world: world({ checks: [{ name: "goes", steps: [{ intent: "go" }], expect: [] }] }) }), kept = keptBy();
  await H.api("stage/checks", {});
  const { pid } = await until(() => calls()[0], "the scenario");
  await H.api("conversations/new", {});
  await H.api("conversations/open", { id: "c1" });
  await H.say("hello");
  process.kill(pid, "SIGKILL");
  await until(async () => (await H.state()).conversation.checksRun, "the end of it");
  assert.ok(gone(pid));
  const c = kept("conversations/c1.json");
  assert.deepEqual([c.messages.map((m) => m.role), c.checksRun.total, c.checksRun.passed], [["user", "assistant"], 1, 0]);
});
