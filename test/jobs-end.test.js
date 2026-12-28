// When every job the designer handed over has ended, it hears so once and looks at the whole (settings.finalReview): what
// it is told, when it is told, and when it is not. A stand-in (test/fixtures/fake-claude.mjs) is the designer and the
// implementer; no model is called.
import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { arg, fake, host, sleep, until } from "./fixtures/host.mjs";

const OPUS = "claude-opus-5-6", ENDED = ["passed", "failed", "stopped", "undone"];
const settings = { cloudModel: OPUS, localModel: OPUS, implementerEffort: "max", ultracode: true, skeletonModel: "" };
const RIGHT = { files: ["a.mjs", "b.mjs", "c.mjs"].map((path) => ({ path, content: "export const x = 1;\n" })) };
const start = (goal, path, more = {}) => ["delegate_start", { goal, spec: goal + " is one", files: [{ path }], check: "unit", ...more }];
const ALL = /KURON: 実装の単位がすべて終わりました（(\d+) 件）。\n([\s\S]*?)\n\n全体を一度見直してください。/;
const NEEDS = /KURON: 実装の単位「([^」]*)」\(job [0-9a-f]{12}\) があなたの判断を待っています。/;

// The app over a folder with three small files and a check that passes; hands: what the designer does when (FAKE_HANDS).
async function app(t, hands, { flags = {}, more = {} } = {}) {
  const calls = fake(t, { FAKE_JSON: JSON.stringify(RIGHT), FAKE_HANDS: JSON.stringify(hands), ...flags });
  const H = await host(t, { settings: { ...settings, ...more }, world: { name: "Board", brief: "A board.", lang: "ja", values: {}, collections: {}, screens: [], timers: [], checks: [] } });
  for (const f of ["a.mjs", "b.mjs", "c.mjs"]) writeFileSync(join(H.repo, f), "export const x = 0;\n");
  writeFileSync(join(H.repo, "notes.txt"), "a note\n");
  const check = (name, run) => H.api("checks", { name, run, timeout: 30 });
  await check("unit", "true");
  const ws = join(process.env.KURON_APP_DIR, "ws"), kept = (name) => join(ws, readdirSync(ws)[0], name), D = await import("../lib/delegate.js");
  return {
    H, check, kept, calls,
    turns: () => calls().filter((c) => c.role === "chat"),
    unheard: () => (existsSync(kept("jobs-unheard.json")) ? JSON.parse(readFileSync(kept("jobs-unheard.json"), "utf8")) : {}),
    implement: () => H.say("", { implement: true }),
    // nobody speaks, every job has ended, and it stays so
    rest: async (n) => {
      let s;
      const all = () => until(async () => ((s = await H.state()), !s.conversation.busy && s.jobs.length === n && s.jobs.every((j) => ENDED.includes(j.state) && !D.isRunning(j.id)) && s), "everything to end", 30000);
      try {
        await all();
        await sleep(400);
        return await all();
      } catch (e) {
        throw Error(e.message + ": " + JSON.stringify([s.conversation.busy, s.jobs.map((j) => [j.goal, j.state, j.revision, D.isRunning(j.id)]), s.conversation.messages.map((m) => [m.role, m.text.slice(0, 90), m.error])]));
      }
    },
  };
}

test("when every job has ended, however it ended, the designer hears so once, in a turn without ultracode", { timeout: 60000 }, async (t) => {
  const A = await app(t, { IMPLEMENT: [start("the first", "a.mjs", { check: "meddle" }), start("the second", "b.mjs", { context: ["notes.txt"] }), start("the third", "c.mjs")] });
  // the first job's check passes, but the second is then given more to read than it takes, and the third finds its file changed
  await A.check("meddle", `node -e "const fs = require('fs'); fs.writeFileSync('notes.txt', 'x'.repeat(400001)); fs.appendFileSync('c.mjs', '// by hand')"`);
  await A.implement();
  assert.deepEqual(Object.values(A.unheard()), ["c1", "c1", "c1"], "they are kept until their end is told");
  const s = await A.rest(3), turns = A.turns();
  assert.deepEqual(s.jobs.map((j) => j.state).reverse(), ["passed", "failed", "stopped"]);
  assert.equal(turns.length, 2, "one turn to hand them over, one for all of their ends");
  const [, n, lines] = ALL.exec(turns[1].input);
  assert.equal(n, "3");
  const id = (goal) => s.jobs.find((j) => j.goal === goal).id;
  assert.deepEqual(lines.split("\n"), [
    `- 「the first」(job ${id("the first")}): 確かめに通過。a.mjs +1 −1`,
    `- 「the second」(job ${id("the second")}): 失敗しました。読ませる材料が、実装役に渡せる量を超えました`,
    `- 「the third」(job ${id("the third")}): 止まりました。書き換えるはずのファイルが、ほかで先に変わっていました（上書きしていません）`,
  ], "in the person's words");
  assert.ok(turns[1].input.endsWith(`\n\n理由の原文:\n- job ${id("the second")}: context: 400001 characters in all, more than the 400000 that ${OPUS} is given to read; give ranges ("path:10-80") or fewer files, or split the job\n- job ${id("the third")}: a file this job owns was changed outside the job; nothing was written over it`), "and kuron's own, for the designer");
  assert.match(turns[1].input, /delegate_diff の差分と今のファイルを、舞台（\.kuron\/stage\/）と本人の言葉にある決まりに 1 つずつ照らして/);
  assert.deepEqual([arg(turns[0], "--settings"), arg(turns[1], "--settings"), arg(turns[1], "--tools")], ['{"ultracode":true,"permissions":{"blockReadsOutsideWorkingDirectories":true}}', '{"ultracode":false,"permissions":{"blockReadsOutsideWorkingDirectories":true}}', "Read,Glob,Grep"]);
  // it stays in the conversation, with the jobs it was about, and nothing is left to tell
  const said = s.conversation.messages.filter((m) => m.role === "kuron");
  assert.deepEqual([said.length, said[0].ends.toSorted()], [1, s.jobs.map((j) => j.id).toSorted()]);
  assert.deepEqual(A.unheard(), {});
  assert.doesNotMatch((await A.H.say("thanks")).text, /実装の単位/);
  assert.equal(ALL.test(A.turns()[2].input), false, "it is not told again");
});

test("it waits for the last job and for the designer to finish speaking, and a job that was lost is told with one that needs an answer", { timeout: 60000 }, async (t) => {
  const A = await app(t, {
    IMPLEMENT: [start("one", "a.mjs"), ["sleep", 1500], start("meddler", "b.mjs", { check: "meddle" }), start("lost", "c.mjs", { context: ["notes.txt"] }), start("two", "a.mjs")],
    "判断を待っています": [["delegate_update", { id: "{job}", spec: "two is one, a number" }]],
  }, { flags: { FAKE_JSON_FOR: JSON.stringify({ "two is one, a number": RIGHT, '"goal":"two"': { blocked: "what is two?" } }) } });
  await A.check("meddle", `node -e "require('fs').writeFileSync('notes.txt', 'x'.repeat(400001))"`);
  // the first job ends while the designer has not handed over the others yet: that is not the end
  await A.implement();
  const s = await A.rest(4), turns = A.turns();
  assert.deepEqual(s.jobs.map((j) => [j.goal, j.state, j.revision]).reverse(), [["one", "passed", 1], ["meddler", "passed", 1], ["lost", "failed", 1], ["two", "passed", 2]]);
  assert.equal(turns.length, 3);
  assert.equal(NEEDS.exec(turns[1].input)[1], "two");
  assert.match(turns[1].input, /delegate_stop で止めるまで待ちます。\n- 先に終わった単位 「lost」\(job [0-9a-f]{12}\): 失敗しました。読ませる材料が、実装役に渡せる量を超えました\n\n理由の原文:\n- job [0-9a-f]{12}: context: 400001 characters/);
  assert.doesNotMatch(turns[1].input, /「(one|meddler)」/, "one that passed waits for the end");
  assert.equal(ALL.exec(turns[2].input)[1], "4");
});

test("with the setting off nothing of it is told, as before it, and nothing is saved up for later", { timeout: 60000 }, async (t) => {
  const A = await app(t, { IMPLEMENT: [start("one", "a.mjs", { check: "meddle" }), start("lost", "b.mjs", { context: ["notes.txt"] }), start("two", "c.mjs")], "判断を待っています": [["delegate_stop", { id: "{job}" }]] },
    { more: { finalReview: false }, flags: { FAKE_JSON_FOR: JSON.stringify({ '"goal":"two"': { blocked: "what is two?" } }) } });
  await A.check("meddle", `node -e "require('fs').writeFileSync('notes.txt', 'x'.repeat(400001))"`);
  await A.implement();
  const s = await A.rest(3), turns = A.turns();
  assert.deepEqual(s.jobs.map((j) => j.state).reverse(), ["passed", "failed", "stopped"]);
  assert.equal(turns.length, 2, "a job that needs an answer is told, as before");
  assert.ok(NEEDS.test(turns[1].input) && !/先に終わった単位/.test(turns[1].input));
  assert.deepEqual(A.unheard(), {});
  await A.H.api("settings", { finalReview: true });
  await A.H.say("hello");
  assert.doesNotMatch(A.turns()[2].input, /KURON/);
});

test("jobs that end while another conversation is open are told with the person's next message there", { timeout: 60000 }, async (t) => {
  const A = await app(t, { IMPLEMENT: [start("one", "a.mjs", { check: "slow" })] });
  await A.check("slow", "sleep 1.5");
  await A.implement();
  await A.H.api("conversations/new", {});
  await until(async () => (await A.H.state()).jobsOther === 1, "the new conversation");
  const D = await import("../lib/delegate.js");
  await until(() => D.jobs()[0].state === "passed", "the job");
  await A.H.say("hello");
  await A.H.api("conversations/open", { id: "c1" });
  await sleep(400);
  assert.equal(A.turns().length, 2, "no turn starts by itself, here or there");
  assert.doesNotMatch(A.turns()[1].input, /KURON/);
  await A.H.say("go on");
  assert.match(A.turns()[2].input, new RegExp(ALL.source + "[^\\n]*\\n\\ngo on$"));
  assert.equal(arg(A.turns()[2], "--settings"), '{"ultracode":true,"permissions":{"blockReadsOutsideWorkingDirectories":true}}', "that turn is the person's");
  const { messages } = (await A.H.state()).conversation;
  assert.deepEqual(messages.slice(-3).map((m) => [m.role, m.ends?.length, m.role === "user" ? m.text : ""]), [["kuron", 1, ""], ["user", undefined, "go on"], ["assistant", undefined, ""]], "kuron's words are not put in the person's mouth");
  await A.H.say("and");
  assert.doesNotMatch(A.turns()[3].input, /KURON/);
});

test("a designer that goes on speaking while another conversation is open starts no turn when it is done", { timeout: 60000 }, async (t) => {
  const A = await app(t, { IMPLEMENT: [start("one", "a.mjs"), ["sleep", 2500]] }), D = await import("../lib/delegate.js");
  A.H.api("send", { text: "", implement: true });
  await until(() => D.jobs()[0]?.state === "passed", "the job");
  await A.H.api("conversations/new", {});
  const replied = () => JSON.parse(readFileSync(A.kept("conversations/c1.json"), "utf8")).messages.filter((m) => m.role === "assistant").length === 1;
  await until(replied, "the designer to be done");
  await sleep(400);
  assert.equal(A.turns().length, 1);
  await A.H.api("conversations/open", { id: "c1" });
  await A.H.say("go on");
  assert.equal(ALL.exec(A.turns()[1].input)[1], "1");
});

test("a job that ended because the app was closed is told the same way", { timeout: 60000 }, async (t) => {
  const A = await app(t, {}), D = await import("../lib/delegate.js");
  const job = D.createJob({ repo: A.H.repo, goal: "one", spec: "x is one", files: [{ path: "a.mjs" }], check: "unit", model: OPUS });
  // as an app that was closed in the middle of it leaves it
  const file = join(process.env.KURON_DELEGATE_DIR, "jobs", job.id, "job.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), state: "running", pid: 99_999_999 }));
  writeFileSync(A.kept("job-owners.json"), JSON.stringify({ [job.id]: "c1" }));
  writeFileSync(A.kept("jobs-unheard.json"), JSON.stringify({ [job.id]: "c1", "000000000000": "c1" }));
  await A.H.again();
  await sleep(400);
  assert.equal(A.turns().length, 0, "starting the app starts no turn");
  await A.H.say("go on");
  assert.match(A.turns()[0].input, /終わりました（1 件）。\n- 「one」\(job [0-9a-f]{12}\): 止まりました。途中でアプリが閉じました（ファイルは元に戻しました）\n\n全体を[^\n]*\n\n理由の原文:\n- job [0-9a-f]{12}: the process running this job ended; the files were put back\n\ngo on$/);
  assert.deepEqual(A.unheard(), {}, "a job whose record is gone is forgotten");
});

test("who stopped a job is told, and what the person stopped is not to be handed over again unasked", { timeout: 60000 }, async (t) => {
  const A = await app(t, { IMPLEMENT: [start("one", "a.mjs"), start("two", "b.mjs")], "STOP IT": [["delegate_stop", { id: "{job}" }]] }, { flags: { FAKE_HANG: "1" } });
  await A.implement();
  const at = async (goal) => (await A.H.state()).jobs.find((j) => j.goal === goal);
  await A.H.api("job/stop", { id: (await at("one")).id });
  await until(async () => (await at("two")).state === "running", "the second job");
  await A.H.say(`STOP IT job ${(await at("two")).id}`);
  await A.rest(2);
  assert.equal(A.turns().length, 3);
  const [, , lines] = ALL.exec(A.turns()[2].input);
  assert.match(lines, /^- 「one」\(job [0-9a-f]{12}\): 本人が止めました\n- 「two」\(job [0-9a-f]{12}\): あなたが止めました$/);
  assert.match(A.turns()[2].input, /本人が止めた物、本人に頼まれて止めた物、本人が元に戻した物は、頼まれるまで出し直さないでください。/);
});

test("no turn starts when the designer stopped all of them itself, or over a question it has asked the person", { timeout: 60000 }, async (t) => {
  const A = await app(t, { IMPLEMENT: [start("one", "a.mjs")], "STOP IT": [["delegate_stop", { id: "{job}" }]], "ASK ME": [start("two", "b.mjs", { check: "slow" }), ["ask_person", { question: "which?", options: ["this", "that"] }]] }, { flags: { FAKE_HANG: "1" } });
  await A.check("slow", "sleep 1");
  await A.implement();
  await A.H.say(`STOP IT job ${(await A.H.state()).jobs[0].id}`);
  await A.rest(1);
  assert.equal(A.turns().length, 2, "it knows");
  assert.deepEqual(A.unheard(), {});
  // a job that ends while the person is being asked: the answer brings the word of it
  delete process.env.FAKE_HANG;
  await A.H.api("send", { text: "ASK ME" });
  await A.rest(2);
  const { messages } = (await A.H.state()).conversation;
  assert.deepEqual([messages.at(-1).role, A.turns().length], ["ask", 3]);
  await A.H.say("this");
  assert.match(A.turns()[3].input, new RegExp(ALL.source + "[^\\n]*\\n\\nthis$"));
});

test("a designer that hands over more each time is told a few times at most without a word from the person", { timeout: 90000 }, async (t) => {
  const A = await app(t, { IMPLEMENT: [start("one", "a.mjs")], "すべて終わりました": [start("one more", "a.mjs")] });
  await A.implement();
  await A.rest(6);
  assert.equal(A.turns().length, 6, "handed over, then told five times");
  assert.equal(Object.keys(A.unheard()).length, 1);
  process.env.FAKE_HANDS = "{}";
  await A.H.say("go on");
  assert.equal(ALL.exec(A.turns()[6].input)[1], "1", "the last one goes with the person's words");
});

test("a turn that failed is taken for one that did not hear; one the person stopped had heard", { timeout: 60000 }, async (t) => {
  const A = await app(t, { IMPLEMENT: [start("one", "a.mjs", { check: "slow" })] });
  await A.check("slow", "sleep 1.5");
  await A.implement();
  await until(async () => (await A.H.state()).jobs[0].state === "running" && existsSync(join(A.H.repo, ".kuron", "delegate-locks")) && readFileSync(join(A.H.repo, "a.mjs"), "utf8").includes("= 1"), "the check");
  const claude = process.env.KURON_CLAUDE;
  process.env.KURON_CLAUDE = "/usr/bin/false";
  t.after(() => (process.env.KURON_CLAUDE = claude));
  const failed = await until(async () => { const { conversation: c } = await A.H.state(); return !c.busy && c.messages.at(-1).error && c }, "the turn that fails");
  assert.deepEqual(failed.messages.slice(2).map((m) => [m.role, m.ends?.length]), [["kuron", 1], ["assistant", undefined]], "told once");
  await sleep(300);
  assert.equal((await A.H.state()).conversation.messages.length, failed.messages.length, "it is not tried again by itself");
  assert.equal(Object.keys(A.unheard()).length, 1);
  process.env.KURON_CLAUDE = claude;
  process.env.FAKE_HANDS = JSON.stringify({ "go on": [["sleep", 60000]] });
  await A.H.api("send", { text: "go on" });
  await until(() => A.turns().length === 2, "the designer");
  assert.equal(ALL.exec(A.turns()[1].input)[1], "1");
  await A.H.api("stop", {});
  await until(async () => !(await A.H.state()).conversation.busy, "the stop");
  process.env.FAKE_HANDS = "{}";
  await sleep(300);
  assert.equal(A.turns().length, 2, "a stop starts nothing");
  await A.H.say("and");
  assert.doesNotMatch(A.turns()[2].input, /KURON/);
});

test("after the person stopped the designer, the jobs' end waits for the person's next word", { timeout: 60000 }, async (t) => {
  const A = await app(t, { IMPLEMENT: [start("one", "a.mjs", { check: "slow" }), ["sleep", 60000]] }), D = await import("../lib/delegate.js");
  await A.check("slow", "sleep 1.5");
  await A.H.api("send", { text: "", implement: true });
  await until(() => D.jobs()[0]?.state === "running", "the job");
  await A.H.api("stop", {});
  await A.rest(1);
  assert.equal(A.turns().length, 1, "no turn starts by itself");
  assert.equal((await A.H.state()).conversation.messages.at(-1).error, "止めました");
  process.env.FAKE_HANDS = "{}";
  await A.H.say("go on");
  assert.equal(ALL.exec(A.turns()[1].input)[1], "1");
});

// the implementers that were started, as [model, depth, tools]
const writers = (t) => t.filter((c) => c.args && c.role === null).map((c) => [arg(c, "--model"), arg(c, "--effort"), arg(c, "--tools")]);

test("a revision goes to the implementer the person has set by then, and the designer has no say in it", { timeout: 60000 }, async (t) => {
  const hers = { model: "claude-fable-5-2", effort: "low", web: true };
  const A = await app(t, { IMPLEMENT: [start("one", "a.mjs", hers)], "TRY AGAIN": [["delegate_update", { id: "{job}", spec: "x is one, a number", note: "again", ...hers, effort: "max", attempts: 6, candidates: 5, parallel: true, check: "other" }]] }, { more: { autoEscalate: false, finalReview: false }, flags: { FAKE_JSON: JSON.stringify({ blocked: "what is one?" }) } });
  await A.check("other", "true");
  await A.implement();
  const needs = (revision) => until(async () => (await A.H.state()).jobs.find((j) => j.state === "needs-cloud" && j.revision === revision), "the question"), { id } = await needs(1);
  assert.deepEqual(writers(A.calls()), [[OPUS, "max", ""]]);
  const D = await import("../lib/delegate.js"), before = D.readJob(id);
  await A.H.api("settings", { localModel: "claude-haiku-5-5", implementerEffort: "low" });
  await A.H.say(`TRY AGAIN job ${id}`);
  await needs(2);
  assert.deepEqual(writers(A.calls()).at(-1), ["claude-haiku-5-5", "low", ""], "the settings as they are now, and no web, which the person has not allowed");
  const job = D.readJob(id);
  assert.deepEqual([job.spec, job.note, job.model, job.effort, job.web], ["x is one, a number", "again", "claude-haiku-5-5", "low", false]);
  for (const k of ["attempts", "candidates", "parallel", "check"]) assert.equal(job[k], before[k], k + " is not the revision's to change");
  assert.deepEqual([D.status(id).local.model, D.status(id).local.effort], ["claude-haiku-5-5", "low"]);
  // the person allows the web; then chooses an implementer that cannot write: the designer hears why, and the job waits
  await A.H.api("settings", { webImplementer: true });
  await A.H.say(`TRY AGAIN job ${id}`);
  await needs(3);
  assert.equal(writers(A.calls()).at(-1)[2], "WebSearch,WebFetch");
  for (const [localModel, why] of [["codex:gpt-6.1-sol", /cannot be used for this role/], ["qwen3.5:4b", /is not on this Mac/]]) {
    await A.H.api("settings", { localModel });
    assert.match((await A.H.say(`TRY AGAIN job ${id}`)).text, why);
  }
  assert.deepEqual([D.readJob(id).revision, D.readJob(id).state], [3, "needs-cloud"]);
});

test("a job that runs out of time is handed over again once at most by itself; then the person chooses another depth", { timeout: 60000 }, async (t) => {
  const again = [["delegate_update", { id: "{job}", note: "again" }]];
  const A = await app(t, { IMPLEMENT: [start("one", "a.mjs")], "判断を待っています": again, "TRY AGAIN": again }, { flags: { FAKE_HANG: "1" } }), D = await import("../lib/delegate.js");
  process.env.KURON_DELEGATE_CALL_MS = "400"; // (a limit that comes to 0 s is one as well)
  t.after(() => delete process.env.KURON_DELEGATE_CALL_MS);
  await A.implement();
  // the designer hands it over again each time it is told: three turns in all, and two writers
  await until(() => A.turns().length === 3, "the second time", 30000);
  const { conversation: c, jobs: [job] } = await until(async () => { const s = await A.H.state(); return !s.conversation.busy && s }, "the designer");
  assert.match(c.messages.at(-1).text, /^Job [0-9a-f]{12} ran past its time limit twice, the last time after 0 s with claude-opus-5-6 at thinking depth max, and would most likely do so again\. Ask the person to choose another implementer or another thinking depth for it, or stop the job/);
  await sleep(1500);
  assert.deepEqual([writers(A.calls()).length, A.turns().length, job.state, job.revision], [2, 3, "needs-cloud", 2], "it goes on no further by itself");
  // what the person reads of it, before kuron's words to the designer
  assert.match(c.messages.findLast((m) => m.role === "kuron").text, /があなたの判断を待っています。実装役が、考える深さごとの時間の上限までに書き終えませんでした。深さや実装役は、設定で変えられます。 必要なら delegate_update で仕様を直してください。[^\n]*\n\n理由の原文:\n- job [0-9a-f]{12}: the implementer claude-opus-5-6 ran past its time limit: more than 0 s at thinking depth max\. .*Ask the person whether to choose another thinking depth or another implementer \(in the app, under Settings; delegate_update then hands the job over again with what is set there\)/);
  // the advice holds: with another depth it is written again
  await A.H.api("settings", { implementerEffort: "medium" });
  delete process.env.FAKE_HANG;
  delete process.env.KURON_DELEGATE_CALL_MS;
  await A.H.say(`TRY AGAIN job ${job.id}`);
  await until(() => D.status(job.id).state === "passed", "the job");
  assert.deepEqual(writers(A.calls()).map((w) => w[1]), ["max", "max", "medium"]);
});

test("the goal check the person marked goes with the ends", { timeout: 60000 }, async (t) => {
  const A = await app(t, { IMPLEMENT: [start("one", "a.mjs"), start("two", "b.mjs")] }), D = await import("../lib/delegate.js");
  D.allowCheck(A.H.repo, "whole", "grep -q 'x = 1' c.mjs || (echo 'Error: c.mjs is still 0'; exit 1)", 20, { goal: true });
  await A.implement();
  const s = await A.rest(2);
  assert.match(ALL.exec(A.turns()[1].input)[2], /\n- 全体の確かめ「whole」: まだ通りません。Error: c\.mjs is still 0$/);
  assert.deepEqual(s.jobs.map((j) => [j.goal, j.goalCheck.passing]).toSorted(), [["one", false], ["two", false]]);
  // a job nobody in the app handed over is not this designer's to hear of
  appendFileSync(join(A.H.repo, "c.mjs"), "\n");
  const other = D.start({ repo: A.H.repo, goal: "from elsewhere", spec: "x is one", files: [{ path: "c.mjs" }], check: "unit", model: OPUS });
  await D.waitFor(other.id, 20);
  await sleep(400);
  assert.equal(A.turns().length, 2);
});
