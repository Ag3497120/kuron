// What the models are doing now: told from the signs they give, never guessed. No model is called.
import test from "node:test";
import assert from "node:assert/strict";
import { createDoing } from "../lib/app/doing.js";
import { HANDS } from "../lib/hands.js";
import { fake, host, sleep, until } from "./fixtures/host.mjs";
import { page } from "./fixtures/page.mjs";

const world = (more = {}) => ({ name: "w", brief: "b", values: { n: 1 }, collections: {}, screens: [{ name: "S", device: "Mac", frame: "desktop", parts: [{ kind: "button", text: "足す", intent: "add one" }] }], timers: [], checks: [], moves: {}, ...more });
const stream = (event) => ({ type: "stream_event", event, parent_tool_use_id: null });
const start = (content_block) => stream({ type: "content_block_start", index: 0, content_block });
const delta = (d) => stream({ type: "content_block_delta", index: 0, delta: d });

test("each line of a claude says what it is doing; a silence says only since when, and whether the process is there", () => {
  let t = 1000, there = true;
  const D = createDoing({ now: () => t }), r = D.begin({ what: "reply", conv: "c1", model: "opus", alive: () => there }), now = () => D.view().runs[0];
  const at = (...lines) => { for (const l of lines) r.line(JSON.stringify(l)); const { state, name, on, n } = now(); return [state, name, on, n].filter((x) => x !== undefined) };
  assert.deepEqual([now().state, now().signs], ["starting", 0]);
  assert.deepEqual(at({ type: "system", subtype: "init" }), ["asked"]);
  assert.deepEqual(at(start({ type: "thinking" }), { type: "system", subtype: "thinking_tokens", estimated_tokens: 120 }), ["thinking", 120]);
  assert.deepEqual(at(start({ type: "tool_use", name: "mcp__kuron__write_page" }), delta({ type: "input_json_delta", partial_json: '{"value":"main"' }), delta({ type: "input_json_delta", partial_json: "}" })), ["giving", "write_page", 16]);
  assert.deepEqual(at({ type: "assistant", message: { content: [{ type: "tool_use", id: "a", name: "mcp__kuron__write_page", input: { value: "main", html: "<b>x</b>" } }, { type: "tool_use", id: "b", name: "Read", input: { file_path: "/f/a.md" } }] } }), ["using", "Read", "/f/a.md"]);
  assert.deepEqual(at({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "b" }] } }), ["using", "write_page", "main"], "the other tool is still at work");
  assert.deepEqual(at({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "a" }] } }), ["asked"]);
  // a hand that the host itself ran is known to be over before the claude says so
  assert.deepEqual(at({ type: "assistant", message: { content: [{ type: "tool_use", id: "c", name: "mcp__kuron__apply", input: {} }] } }), ["using", "apply"]);
  r.hand("apply", {})();
  assert.deepEqual(now().state, "asked");
  r.line(JSON.stringify({ type: "system", subtype: "api_retry", attempt: 3, max_retries: 10, retry_delay_ms: 4000, error_status: 529, error: "overloaded" }));
  assert.deepEqual([now().state, now().n, now().most, now().why], ["retry", 3, 10, "529"]);
  assert.deepEqual(at(start({ type: "text" }), delta({ type: "text_delta", text: "こんにちは" })), ["writing", 5]);
  // silence: the state stays what was last heard; last does not move, and the process is looked at
  t = 200000;
  assert.deepEqual([now().state, now().last, now().alive], ["writing", 1000, true]);
  there = false;
  assert.equal(now().alive, false);
  r.line("not json"); // any line is a sign of life, and says nothing more
  assert.deepEqual([now().state, now().last], ["writing", 200000]);
  // an answer is given while its agents still work
  r.line({ type: "system", subtype: "task_started", task_id: "w" });
  r.line({ type: "result" });
  assert.deepEqual([now().state, now().agents], ["agents", 1]);
  r.line({ type: "system", subtype: "task_notification", task_id: "w", status: "completed" });
  assert.deepEqual([now().state, now().agents], ["asked", undefined]);
  r.end("stopped");
  r.line({ type: "result" });
  assert.deepEqual([D.view().runs, D.view().ended[0].how, D.view().ended[0].ms], [[], "stopped", 199000]);
});

test("the page hears of a state at once and of the same state twice a second at most", async () => {
  const told = [], D = createDoing({ tell: (v) => told.push(v), every: 60 }), r = D.begin({ what: "reply" });
  r.line(start({ type: "text" }));
  const n = told.length;
  for (let i = 0; i < 200; i++) r.line(delta({ type: "text_delta", text: "a" }));
  assert.equal(told.length, n);
  await until(() => told.at(-1).runs[0].n === 200, "the last count");
  assert.ok(told.length <= n + 2, String(told.length - n));
  D.close();
});

test("a press that a model plays is told from its first line to its stop, with the presses behind it", async (t) => {
  fake(t, { FAKE_HANG: "1", FAKE_APPLY: JSON.stringify({ values: { n: 2 } }) });
  const H = await host(t, { settings: { fastMode: false }, world: world() }), told = await H.events(), press = () => H.api("event", { intent: "add one" });
  const first = press(), second = press();
  const run = await until(async () => { const r = (await H.state()).doing.runs[0]; return r?.signs > 4 && r }, "its signs");
  assert.deepEqual([run.what, run.conv, run.title, run.behind], ["press", "c1", "add one", 1]);
  assert.ok(told.some((e) => e.type === "doing" && e.doing.runs[0]?.name === "apply"), "the hand it called was told while it was at work");
  const last = run.last;
  await sleep(150);
  assert.equal((await H.state()).doing.runs[0].last, last, "a silent one gives no sign of life");
  delete process.env.FAKE_HANG;
  await H.api("stop", { what: "play" });
  assert.match((await first).error, /止めました/);
  assert.equal((await second).text, "ok", "what is listened to gives the same result");
  const { runs, ended } = (await H.state()).doing;
  assert.deepEqual([runs, ended.map((x) => x.how)], [[], ["done", "stopped"]]);
});

test("the designer's steps stand beside what it does, and stay with its reply", async (t) => {
  const steps = [{ text: "画面を作る", state: "done" }, { text: "決まりを書く", state: "doing" }];
  fake(t, { FAKE_HANDS: JSON.stringify({ STEPS: [["show_steps", { steps }], ["sleep", 300]] }) });
  const H = await host(t, { world: world() });
  await H.api("send", { text: "STEPS" });
  const run = await until(async () => (await H.state()).doing.runs.find((r) => r.steps), "the steps");
  assert.deepEqual([run.what, run.alive, run.steps], ["reply", true, steps]);
  const reply = await until(async () => { const { conversation: c } = await H.state(); return !c.busy && c.messages.at(-1) }, "the reply");
  assert.deepEqual(reply.steps, steps);
  assert.ok(reply.ms >= 300);
  assert.equal((await H.state()).doing.ended[0].how, "done");
});

const S = (doing) => async (path) => Response.json(path === "/api/app/state" ? { settings: { cloudModel: "opus", localModel: "opus", recent: [] }, folder: { path: "/f", name: "f" }, conversations: [{ id: "c1", title: "t" }], conversation: { id: "c1", title: "t", messages: [], usage: {}, busy: false }, world: null, scene: null, jobs: [], checks: {}, vision: null, doing } : {});
const run = (more) => ({ id: 1, what: "reply", conv: "c1", title: "t", began: Date.now() - 125000, last: Date.now() - 80000, since: Date.now(), state: "giving", name: "write_page", n: 4200, signs: 9, alive: true, ...more });

test("the page says it in words: what, since when, the last sign; quiet is said in full and never called stuck", async (t) => {
  const P = await page(t, S({ now: Date.now(), runs: [], ended: [] })), box = () => P.$("#doing"), text = (s) => [...box().querySelectorAll(s)].map((x) => x.textContent);
  assert.equal(box().hidden, true, "nothing has run yet");
  P.tell({ type: "doing", doing: { now: Date.now(), runs: [run({ last: Date.now(), steps: [{ text: "a", state: "done" }, { text: "b", state: "doing" }, { text: "c", state: "todo" }] })], ended: [] } });
  assert.deepEqual([text(".doing-state"), text(".doing-tool"), text(".doing-n"), text(".doing-sign"), text(".plan-step")], [["道具に渡す中身を書いています"], ["ページを書く"], ["4200 字"], ["いま動いています"], ["✓a", "✱b", "○c"]]);
  assert.match(text(".doing-foot")[0], /^始めてから 2:0\d/);
  P.tell({ type: "doing", doing: { now: Date.now(), runs: [run({})], ended: [] } });
  assert.match(text(".doing-sign")[0], /^1:(?:19|2\d) のあいだ、動きの合図がありません$/);
  assert.deepEqual(text(".doing-alive"), ["プロセスは残っています"]);
  assert.doesNotMatch(box().textContent, /止まって/);
  P.tell({ type: "doing", doing: { now: Date.now(), runs: [run({ state: "retry", name: undefined, n: 2, most: 10, why: "529" }), run({ id: 2, what: "job", title: "数え方", state: "queued", name: undefined, n: undefined })], ended: [] } });
  assert.equal(text(".doing-n")[0], "2 / 10 回目・529");
  assert.equal(box().querySelectorAll(".doing-run.quiet").length, 1, "what waits for its place is not quiet");
  P.tell({ type: "doing", doing: { now: Date.now(), runs: [], ended: [{ what: "press", how: "failed", at: Date.now() - 200000, ms: 1 }] } });
  assert.equal(text(".doing-idle > span").join("|"), "いま動いているものはありません|最後: |操作|失敗しました|3 分前");
});

test("in English the lines leave no Japanese but names; every hand of the designer has its word", async (t) => {
  const P = await page(t, S({ now: Date.now(), runs: [], ended: [] }), { lang: "en" }), japanese = /[\u3040-\u30ff\u3400-\u9fff]/;
  const states = ["queued", "starting", "asked", "thinking", "writing", "giving", "using", "agents", "retry", "compacting", "reply", "checking"];
  P.tell({ type: "doing", doing: { now: Date.now(), runs: states.map((state, id) => run({ id, state, what: ["reply", "press", "check", "job"][id % 4], title: "x", behind: 2, agents: 1, last: Date.now() - (id % 3) * 40000 })), ended: [] } });
  await new Promise((r) => setTimeout(r, 20));
  assert.doesNotMatch(P.$("#doing").textContent, japanese);
  for (const how of ["done", "stopped", "failed", "needs"]) {
    P.tell({ type: "doing", doing: { now: Date.now(), runs: [], ended: [{ what: "reply", how, at: Date.now() - 7200000, ms: 1 }] } });
    await new Promise((r) => setTimeout(r, 5));
    assert.doesNotMatch(P.$("#doing").textContent, japanese);
  }
  const { TOOL_WORDS } = await import("../app/doing.js");
  assert.deepEqual(HANDS.filter((h) => h.roles.some((r) => ["chat", "shared", "event", "web"].includes(r)) && !TOOL_WORDS[h.name]).map((h) => h.name), []);
  for (const w of Object.values(TOOL_WORDS)) assert.doesNotMatch(P.window.KuronI18n.text(w), japanese, w);
});
