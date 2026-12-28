// A turn as the page draws it: the designer's agents while they work and after, a model that was not asked for, what
// claude said beside its answer; and the switch for ultracode. No model is called.
import test from "node:test";
import assert from "node:assert/strict";
import { fake, host, until } from "./fixtures/host.mjs";
import { page } from "./fixtures/page.mjs";

const OPUS = "claude-opus-5-6";
const agent = (n, label, state, more = {}) => ({ n, label, phase: "Read", state, models: [OPUS], ...more });
const done = { tokens: 7908, tools: 0, seconds: 0.7 }, long = { tokens: 125_400, tools: 31, seconds: 754.4 }, NONE = ["", "", ""];
const workflow = (state, agents, more = {}) => ({ id: "w1", name: "完了", kind: "workflow", state, last: "", tokens: 0, tools: 0, seconds: 0, agents, ...more });
const reply = (more) => ({ role: "assistant", text: "読み比べました。", tools: [], at: "2026-12-22T09:00:00.000Z", models: [OPUS], ...more });
// a host that answers with these messages (and jobs), as they stand when it is asked
const hostOf = (S) => async (path) => Response.json(
  path === "/api/app/state" ? { ...(S.playing ? { playing: S.playing } : {}), settings: { cloudModel: OPUS, localModel: OPUS, recent: [], ...S.settings }, folder: { path: "/f", name: "f" }, conversations: [{ id: "c1", title: "t" }], conversation: { id: "c1", title: "t", messages: S.messages, usage: {}, busy: !!S.busy }, world: null, scene: null, jobs: S.jobs ?? [], checks: {}, vision: null, modes: [], stale: false }
  : path.startsWith("/api/app/job?") ? S.job : {});
// each line: where it stands (a workflow, one of its agents, an agent by itself), its dot, its name, how far it is, what it used
const rows = (P, at = "#messages .msg:last-child") => [...P.window.document.querySelectorAll(at + " .task")].map((r) => [r.classList.contains("in") ? "in" : r.classList.contains("of") ? "of" : "", r.querySelector(".dot").className, ...[...r.querySelectorAll("span")].map((x) => x.textContent)]);

test("the designer's agents stand under its answer one line each, while they work and after", async (t) => {
  const S = { messages: [{ role: "user", text: "比べて" }] }, P = await page(t, hostOf(S));
  P.tell({ type: "chat-start", conv: "c1" });
  P.tell({ type: "chat-delta", conv: "c1", text: "2 体で読んでいます。" });
  assert.equal(P.$("#live .tasks"), null, "nothing is shown before there is any");
  P.tell({ type: "chat-task", conv: "c1", task: workflow("running", undefined) });
  assert.deepEqual(rows(P, "#live"), [["", "dot writing", "完了", "進行中", "0", "0", "0:00"]]);
  P.tell({ type: "chat-task", conv: "c1", task: workflow("running", [agent(1, "one", "running"), agent(2, "two", "waiting")]) });
  P.tell({ type: "chat-task", conv: "c2", task: workflow("failed", []) }); // another conversation's
  assert.equal(P.$("#live .tasks-sum").textContent, "担当 2 件 · 待ち 1 · 進行中 1");
  assert.deepEqual(rows(P, "#live"), [["of", "dot writing", "完了", "進行中", "0", "0", "0:00"], ["in", "dot writing", "Read: one", "進行中", ...NONE], ["in", "dot ", "Read: two", "待ち", ...NONE]]);
  assert.deepEqual([...P.window.document.querySelectorAll("#live .tasks-head")].map((x) => x.textContent), ["トークン", "道具", "時間"]);
  P.tell({ type: "chat-task", conv: "c1", task: workflow("running", [agent(1, "one", "completed", done), agent(2, "two", "running")]) });
  P.tell({ type: "chat-delta", conv: "c1", text: "もう少しです。" });
  assert.equal(P.$("#live .tasks-sum").textContent, "担当 2 件 · 進行中 1 · 完了 1", "each step takes the place of the one before");
  assert.deepEqual(rows(P, "#live")[1], ["in", "dot ok", "Read: one", "完了", "7908", "0", "0:01"]);

  const single = { id: "a1", name: "look at the tests", kind: "agent", state: "stopped", last: "Read", tokens: 20, tools: 1, seconds: 2, models: ["claude-haiku-5-5"], other: ["claude-haiku-5-5"] };
  S.messages.push(reply({ tasks: [workflow("completed", [agent(1, "one", "completed", done), agent(2, "two", "failed", long), agent(3, "", "skipped")], { tokens: 133_308, tools: 31, seconds: 3755 }), single] }));
  P.tell({ type: "chat-done", conv: "c1" });
  await until(() => !P.$("#live"), "the reply");
  assert.equal(P.$("#messages .tasks-sum").textContent, "担当 4 件 · 完了 1 · 失敗 1 · 止まった 1 · skipped 1", "a word that is new is shown as claude gave it");
  assert.deepEqual(rows(P), [
    ["of", "dot ok", "完了", "完了", "133k", "31", "1:02:35"],
    ["in", "dot ok", "Read: one", "完了", "7908", "0", "0:01"],
    ["in", "dot diff", "Read: two", "失敗", "125k", "31", "12:34"],
    ["in", "dot ", "Read: #3", "skipped", ...NONE],
    ["", "dot blocked", "look at the tests", "止まった", "20", "1", "0:02", "違うモデル: claude-haiku-5-5"],
  ]);
});

test("another model than the one asked for is marked on the reply and on the job", async (t) => {
  const other = ["claude-opus-5-5"], says = "頼んだモデルと違うモデルが答えました: claude-opus-5-5";
  const job = (local) => ({ status: { id: "j1", state: "passed", goal: "one", revision: 1, attempt: "1/3", check: "unit", local }, events: [], revisions: [{ revision: 1 }], files: ["a.mjs"] });
  const S = { messages: [{ role: "user", text: "比べて" }, reply({ models: [OPUS, ...other], other, notes: ["claude からの知らせ: Background tasks still running (1)"] })], jobs: [{ id: "j1", state: "passed", goal: "one", revision: 1, attempt: "1/3", check: "unit" }], job: job({ model: OPUS, models: other, other }) };
  const P = await page(t, hostOf(S)), warned = (at) => [...P.window.document.querySelectorAll(at + " .msg-warn")].map((x) => x.textContent);
  assert.deepEqual(warned("#messages"), [says, "claude からの知らせ: Background tasks still running (1)"]);
  await until(() => warned("#job-detail").length, "the job");
  assert.deepEqual(warned("#job-detail"), [says]);

  // answered by the model that was asked for: nothing is said
  S.messages = [reply({ tasks: undefined })];
  S.job = job({ model: OPUS, models: [OPUS] });
  P.tell({ type: "job", event: { phase: "passed" } });
  await until(() => !warned("#job-detail").length && !warned("#messages").length, "the marks to go");
});

test("in English, nothing of a turn with agents is left in Japanese but the designer's own words", async (t) => {
  const S = { messages: [reply({ text: "Done.", other: ["claude-opus-5-5"], notes: ["ultracode を頼みましたが、この claude では使えませんでした（道具に Workflow がありません）", "claude からの知らせ: note"], tasks: [workflow("completed", [agent(1, "照合", "completed", done), agent(2, "two", "failed", long), agent(3, "three", "stopped", done), agent(4, "four", "waiting"), agent(5, "five", "unknown"), agent(6, "six", "running", { other: ["claude-haiku-5-5"] })])] })] };
  const P = await page(t, hostOf(S), { lang: "en" }), at = (s) => [...P.window.document.querySelectorAll("#messages " + s)].map((x) => x.textContent);
  await new Promise((r) => setTimeout(r, 20)); // the table is applied when the page changes
  assert.deepEqual(at(".task-name"), ["完了", "Read: 照合", "Read: two", "Read: three", "Read: four", "Read: five", "Read: six"], "names stay as the designer gave them");
  assert.deepEqual(at(".task-state"), ["Done", "Done", "Failed", "Stopped", "Waiting", "Ended, not known how", "At work"]);
  assert.deepEqual(at(".tasks-head"), ["Tokens", "Tools", "Time"]);
  assert.deepEqual(at(".task-other"), ["Another model: claude-haiku-5-5"]);
  assert.deepEqual(at(".tasks-sum"), ["Agents: 6 · Waiting 1 · At work 1 · Done 1 · Failed 1 · Stopped 1 · Ended, not known how 1"]);
  assert.deepEqual(at(".msg-warn"), ["Another model answered than the one asked for: claude-opus-5-5", "ultracode was asked for, but this claude could not use it (it has no Workflow tool)", "From claude: note"]);
});

const ID = "0123456789ab", REVIEW = "全体を一度見直してください。単位ごとの確かめは、その部分が動くことしか見ていません。delegate_diff の差分と今のファイルを、舞台（.kuron/stage/）と本人の言葉にある決まりに 1 つずつ照らして、抜けている物と違っている物を挙げ、足りなければ delegate_start で次の単位を出してください。失敗した物と止まった物は、理由を見て出し直すか、本人に伝えてください。本人が止めた物、本人に頼まれて止めた物、本人が元に戻した物は、頼まれるまで出し直さないでください。足りていれば、短くそう伝えてください（本人の使っている言語で）。";
const ends = "実装の単位がすべて終わりました（6 件）。\n" + [["add", "確かめに通過。src/a.mjs +3 −1"], ["sum", "失敗しました。no space"], ["mean", "止まりました。the process ended"], ["mode", "本人が止めました"], ["max", "あなたが止めました"], ["min", "本人が元に戻しました"]].map(([goal, how]) => `- 「${goal}」(job ${ID}): ${how}`).join("\n") + `\n- 全体の確かめ「whole」: まだ通りません。Error: x。仕様の読み直しが挙げた点 2 件（delegate_status ${ID}）\n\n${REVIEW}`;

test("how the jobs ended is in sight, what kuron asks of the designer folds away; a job keeps its goal beside the whole-work check", async (t) => {
  const job = (more) => ({ id: "j1", state: "passed", goal: "数え方を直す", revision: 1, attempt: "1/3", check: "unit", ...more });
  const whole = { check: "whole", passing: false, firstError: "Error: b.mjs is missing", says: "…" };
  const S = { messages: [{ role: "user", text: "IMPLEMENT 今の舞台の内容で実装して\n\n[kuron] The stage the person approved is written to .kuron/stage/data.json. Give a job the pages it implements as context." }, { role: "kuron", text: ends, ends: ["j1"] }], jobs: [job({ goalCheck: whole })], job: { status: job({ goalCheck: whole }), events: [], revisions: [{ revision: 1 }], files: ["a.mjs"] } };
  const P = await page(t, hostOf(S)), text = (s) => P.$(s).textContent;
  assert.equal(text("#messages .msg.user .msg-body"), "今の舞台の内容で実装して", "kuron's words are not in the person's");
  assert.equal(text("#messages .msg.user .msg-note"), "舞台を .kuron/stage/ に書き出して添えました");
  const shown = [...P.window.document.querySelectorAll("#messages .msg.kuron > p, #messages .msg.kuron > ul > li")].map((n) => n.textContent).join("\n");
  assert.ok(shown.startsWith("実装の単位がすべて終わりました（6 件）。\n「add」") && shown.includes("本人が元に戻しました") && !shown.includes("見直してください"));
  assert.equal(text("#messages .msg.kuron details summary"), "設計役への指示");
  assert.equal(text("#messages .msg.kuron details p"), REVIEW);
  assert.equal(text("#jobs .job-goal"), "数え方を直す");
  await until(() => P.$("#job-detail .jd-title"), "the job");
  assert.equal(text("#job-detail .jd-title"), "数え方を直す");
  assert.equal(text("#job-detail .jd-error"), "全体の確かめ「whole」: まだ通りません。Error: b.mjs is missing");
  S.job.status.goalCheck = { check: "whole", passing: true };
  P.tell({ type: "job", event: { phase: "passed" } });
  await until(() => !P.$("#job-detail .jd-error"), "the check to pass");
  assert.equal(text("#job-detail .jd-ok"), "全体の確かめ「whole」: 通っています");
  // the last job's end is followed at once by the word of it in the conversation: the job is read again all the same
  S.job.status.goalCheck = undefined;
  P.tell({ type: "job", event: { phase: "passed" } });
  P.tell({ type: "chat-kuron", conv: "c1", text: ends });
  await until(() => !P.$("#job-detail .jd-ok"), "the job as it is now", 2000);
});

test("in English, nothing of the jobs' ends is left in Japanese", async (t) => {
  const passing = ends.replace(/まだ通りません。[^\n]*/, "通っています"), first = `実装の単位「two」(job ${ID}) があなたの判断を待っています。the reason 必要なら delegate_update で仕様を直してください。このあとに出した実装の単位は、これが通るか delegate_stop で止めるまで待ちます。\n- 先に終わった単位 「lost」(job ${ID}): 失敗しました。no space`;
  const status = { id: "j1", state: "passed", goal: "one", revision: 1, attempt: "1/3", check: "unit", goalCheck: { check: "whole", passing: false, firstError: "Error: x" } };
  const S = { messages: [{ role: "user", text: "IMPLEMENT go\n\n[kuron] The stage the person approved is written to x." }, { role: "kuron", text: ends, ends: ["j1"] }, { role: "kuron", text: passing, ends: ["j1"] }, { role: "kuron", text: first }], jobs: [status], job: { status, events: [], revisions: [{ revision: 1 }], files: ["a.mjs"] } };
  const P = await page(t, hostOf(S), { lang: "en" });
  await until(() => P.$("#job-detail .jd-title"), "the job");
  await new Promise((r) => setTimeout(r, 20));
  const left = [], walk = P.window.document.createTreeWalker(P.window.document.body, P.window.NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode()); ) if (/[\u3040-\u30ff\u3400-\u9fff「」。、（）]/.test(n.nodeValue) && n.parentElement.closest("#messages, #job-detail .jd-error, #job-detail .jd-title, [data-needs=finalReview]")) left.push(n.nodeValue.trim());
  assert.deepEqual(left, []);
  const lines = [P.$("#messages .msg.kuron > p"), ...P.window.document.querySelectorAll("#messages .msg.kuron")[0].querySelectorAll(":scope > ul > li")].map((n) => n.textContent);
  assert.deepEqual(lines, ["All jobs have ended (6).", `“add” (job ${ID}): passed. src/a.mjs +3 −1`, `“sum” (job ${ID}): failed. no space`, `“mean” (job ${ID}): stopped. the process ended`, `“mode” (job ${ID}): stopped by the person`, `“max” (job ${ID}): stopped by the designer`, `“min” (job ${ID}): undone by the person`, `Whole-work check “whole”: does not pass yet. Error: x. Points a fresh reading of the document raised: 2 (delegate_status ${ID})`]);
});

// a message has been sent, and the page has read what came of it
const sent = async (P) => {
  await until(() => P.calls.some((c, i) => c.path === "/api/app/send" && P.calls.slice(i).some((x) => x.path === "/api/app/state")), "the message");
  await new Promise((r) => setTimeout(r, 20));
};
test("who has gone up to read stays there while the agents go on, and who is at the end follows", async (t) => {
  const S = { messages: [{ role: "user", text: "比べて" }], busy: true }, P = await page(t, hostOf(S)), list = P.$("#messages");
  // (jsdom draws nothing: the more there is to read, the higher it is)
  Object.defineProperties(list, { scrollHeight: { get: () => 4000 + 10 * list.textContent.length }, clientHeight: { get: () => 400 } });
  let n = 0;
  const step = (state) => P.tell({ type: "chat-task", conv: "c1", task: workflow(state, Array.from({ length: ++n }, (_, i) => agent(i + 1, "one more", state))) });
  const was0 = list.scrollHeight;
  list.scrollTop = was0 - 400;
  step("running");
  assert.ok(list.scrollHeight > was0 + 60);
  assert.equal(list.scrollTop, list.scrollHeight, "at the end: it follows");
  list.scrollTop = 120;
  step("running");
  P.tell({ type: "chat-delta", conv: "c1", text: "もう少しです。" });
  assert.equal(list.scrollTop, 120, "each step of an agent leaves the reader where they are");
  // all of it is drawn anew when anything else of the app changes, and when the reply is there
  const was = list.firstChild;
  P.tell({ type: "world", what: "state" });
  await until(() => list.firstChild !== was, "the page to be drawn anew");
  assert.equal(list.scrollTop, 120);
  S.messages.push(reply());
  S.busy = false;
  P.tell({ type: "chat-done", conv: "c1" });
  await until(() => !P.$("#live"), "the reply");
  assert.equal(list.scrollTop, 120);
  // what they say themselves brings them back to the end
  P.$("#ask").value = "ありがとう";
  P.$("#send").click();
  await sent(P);
  assert.equal(list.scrollTop, list.scrollHeight);
});

test("a message written while the designer still speaks waits its turn, and nothing of it or of the reply is lost", async (t) => {
  const S = { messages: [{ role: "user", text: "比べて" }], busy: true }, P = await page(t, hostOf(S));
  P.tell({ type: "chat-start", conv: "c1" });
  P.tell({ type: "chat-delta", conv: "c1", text: "2 体で読んでいます。" });
  const enter = () => P.$("#ask").dispatchEvent(new P.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  P.$("#ask").value = "もう 1 つ";
  enter();
  await sent(P);
  assert.deepEqual(P.calls.filter((c) => c.path === "/api/app/send").map((c) => c.body), [{ text: "もう 1 つ", images: [], queue: true }]);
  assert.equal(P.$("#live .msg-body").textContent, "2 体で読んでいます。", "what has come so far stays in sight");
  P.$("#ask").value = "これは後で";
  S.busy = false;
  P.tell({ type: "chat-done", conv: "c1" });
  await until(() => !P.$("#live"), "the reply");
  enter();
  await sent(P);
  await until(() => P.calls.filter((c) => c.path === "/api/app/send").length === 2, "the second");
  assert.deepEqual(P.calls.filter((c) => c.path === "/api/app/send").map((c) => [c.body.text, !!c.body.queue]), [["もう 1 つ", true], ["これは後で", false]]);
});

test("a press or the scenarios that a model plays are in sight with a stop of their own; an older host shows none", async (t) => {
  const S = { messages: [], busy: false, playing: [] }, P = await page(t, hostOf(S)), bar = P.$("#playing"), says = () => (bar.hidden ? null : P.$("#playing-what").textContent);
  assert.equal(says(), null);
  P.tell({ type: "playing", playing: [{ what: "press", conv: "c2" }] });
  assert.equal(says(), "操作を演じています", "another conversation's too: the presses here wait for it");
  assert.equal(P.$("#busy").hidden, true, "the designer is not at work");
  P.$("#stop-play").click();
  P.tell({ type: "playing", playing: [{ what: "press", conv: "c2" }, { what: "check", conv: "c1" }] });
  assert.equal(says(), "操作と筋書きを演じています");
  P.tell({ type: "playing", playing: [{ what: "check", conv: "c1" }] });
  assert.equal(says(), "筋書きを演じています");
  P.tell({ type: "playing", playing: [] });
  assert.equal(says(), null);
  P.$("#stop").click();
  assert.deepEqual(P.calls.filter((c) => c.path === "/api/app/stop").map((c) => c.body), [{ what: "play" }, { what: "reply" }]);
  // a page opened while one is played
  const later = await page(t, hostOf({ messages: [], playing: [{ what: "press", conv: "c1" }] }), { lang: "en" });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([later.$("#playing").hidden, later.$("#playing-what").textContent], [false, "Playing a press"]);
  const older = await page(t, hostOf({ messages: [] }));
  assert.equal(older.$("#playing").hidden, true);
});

test("a job that waits for the designer can be stopped by the person, and says who writes it and how deep it thinks", async (t) => {
  const job = (state, local) => ({ status: { id: "j1", state, goal: "one", revision: 1, attempt: "1/3", check: "unit", local, needs: state === "passed" ? undefined : { reason: "what is one?" } }, events: [], revisions: [{ revision: 1 }], files: ["a.mjs"] });
  const S = { messages: [], jobs: [{ id: "j1", state: "needs-cloud", goal: "one", revision: 1, attempt: "1/3", check: "unit" }], job: job("needs-cloud", { model: OPUS, effort: "max" }) }, P = await page(t, hostOf(S));
  const buttons = () => [...P.window.document.querySelectorAll("#job-detail button")].map((b) => b.textContent), sub = () => P.$("#job-detail .jd-sub").textContent;
  await until(() => P.$("#job-detail .jd-sub"), "the job");
  const needs = () => P.$("#job-detail .jd-needs")?.textContent;
  assert.equal(needs(), "クラウドの判断が要ります: what is one?");
  assert.deepEqual([buttons(), sub()], [["差分を見る", "確かめの出力", "止める"], `クラウドへ · 版 1 · 1/3 回目 · 確かめ方「unit」 · 実装役 ${OPUS}（深さ max） · a.mjs`]);
  [...P.window.document.querySelectorAll("#job-detail button")].at(-1).click();
  await until(() => P.calls.some((c) => c.path === "/api/app/job/stop"), "the stop");
  assert.deepEqual(P.calls.find((c) => c.path === "/api/app/job/stop").body, { id: "j1" });
  for (const [state, local, want] of [["stopped", { model: "qwen3.5:4b" }, "止めた · 版 1 · 1/3 回目 · 確かめ方「unit」 · 実装役 qwen3.5:4b · a.mjs"], ["passed", undefined, "確かめに通過 · 版 1 · 1/3 回目 · 確かめ方「unit」 · a.mjs"]]) {
    S.job = job(state, local);
    P.tell({ type: "job", event: { phase: state } });
    await until(() => sub() === want, want);
    assert.equal(buttons().includes("止める"), false);
    assert.equal(needs(), state === "stopped" ? "理由: what is one?" : undefined, "one that was stopped needs nothing any more");
  }

});

test("where the screen was described is told as it was, and no model is named that is not at work", async (t) => {
  const seen = (by) => ({ role: "user", text: `これを見て\n\n[画面の様子（${by}の説明）]\n12:00:01 地図が開いている` }), ask = { role: "ask", text: "どちら？", options: ["A", "B"] };
  const S = { settings: { cloudModel: "claude-fable-5-2" }, messages: [seen("ローカルのモデル"), seen("モデル"), ask] }, at = (P, s) => [...P.window.document.querySelectorAll(s)].map((x) => x.textContent);
  let P = await page(t, hostOf(S));
  assert.deepEqual(at(P, "#messages .msg-note"), ["画面の様子（ローカルの説明）を添えました", "画面の様子（モデルの説明。絵はこの Mac の外へ送られました）を添えました"]);
  assert.deepEqual(at(P, "#messages .msg-tag"), ["Fable からの質問"]);
  assert.match(P.$("#jobs-summary").textContent, new RegExp(`ここに実装役（${OPUS}）の作業と、あなたが許可したコマンドで確かめた結果が並びます`));
  for (const s of ["#implement-dlg p", "#welcome p"]) assert.ok(/実装役/.test(P.$(s).textContent) && !/ローカルモデル/.test(P.$(s).textContent), s);
  P = await page(t, hostOf(S), { lang: "en" });
  P.tell({ type: "chat-start", conv: "c1" });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([at(P, "#messages .msg-note")[1], at(P, "#messages .msg-tag"), P.$("#live .msg-who").textContent], ["Added the screen (described by a model the pictures were sent to, outside this Mac)", ["A question from Fable"], "Fable · thinking"]);
  for (const s of ["#jobs-summary", "#implement-dlg p", "#welcome p"]) assert.doesNotMatch(P.$(s).textContent, /[\u3040-\u30ff\u3400-\u9fff]/, s);
});

test("in English, nothing of a stop, of what a cut-off turn had used, or of why a job ended is left in Japanese", async (t) => {
  const notes = ["設計役の言葉に出ていない kuron の手が呼ばれました（担当が使ったと見られます）: apply ×2, delegate_start", "途中で終わった前の返答の分 $5.020 を、会話の合計に足しました"];
  const why = ["読ませる材料が、実装役に渡せる量を超えました", "書き換えるはずのファイルが、ほかで先に変わっていました（上書きしていません）", "作業の間にファイルがほかで書き換えられました（そのままにしてあります）", "途中でアプリが閉じました（ファイルは元に戻しました）"];
  const ended = "実装の単位がすべて終わりました（4 件）。\n" + why.map((w, i) => `- 「j${i}」(job ${ID}): ${i ? "止まりました。" : "失敗しました。"}${w}`).join("\n") + `\n\n${REVIEW}\n\n理由の原文:\n- job ${ID}: context: 400001 characters in all`;
  const late = `実装の単位「two」(job ${ID}) があなたの判断を待っています。実装役が、考える深さごとの時間の上限までに書き終えませんでした。深さや実装役は、設定で変えられます。 必要なら delegate_update で仕様を直してください。このあとに出した実装の単位は、これが通るか delegate_stop で止めるまで待ちます。\n\n理由の原文:\n- job ${ID}: the implementer ran past its time limit`;
  const S = { messages: [reply({ text: "Done.", notes }), reply({ text: "", error: "止めました: API Error" }), reply({ text: "", error: "返答がありませんでした: no login" }), { role: "kuron", text: ended }, { role: "kuron", text: late }] };
  const P = await page(t, hostOf(S), { lang: "en" }), at = (s) => [...P.window.document.querySelectorAll("#messages " + s)].map((x) => x.textContent);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(at(".msg-warn"), ["kuron's hands were called that are in none of the designer's own lines (its agents seem to have used them): apply ×2, delegate_start", "$5.020 of an earlier reply that was cut off was added to the conversation's total"]);
  assert.deepEqual(at(".msg-error"), ["Stopped: API Error", "No reply: no login"]);
  const japanese = /[\u3040-\u30ff\u3400-\u9fff「」。、（）]/;
  assert.deepEqual(at(".msg.kuron").filter((x) => japanese.test(x)), []);
  assert.match(at(".msg.kuron > ul > li").join("\n"), /“j0” \(job 0123456789ab\): failed\. it had more to read than the implementer is given\n“j1” .*stopped\. a file it was to change had been changed elsewhere first/);
  assert.match(at(".msg.kuron details")[0], /The reasons as kuron gives them:job 0123456789ab: context: 400001 characters in all$/, "kuron's own words fold away");
  assert.match(at(".msg.kuron > p")[1], /^The job “two” \(job 0123456789ab\) needs you\. the implementer did not finish within the time its thinking depth allows .*delegate_stop\.$/);
  assert.match(at(".msg.kuron details")[1], /the implementer ran past its time limit$/);
  const say = P.window.KuronI18n.text;
  assert.equal(say("止めました（舞台は押す前の状態に戻しました）"), "Stopped (the stage is back as it was before the press)");
  assert.equal(say("説明を書けませんでした: モデルが 120 秒のうちに答えませんでした"), "Could not describe it: the model did not answer within 120 seconds");
  assert.equal(say("説明を書けませんでした: Microsoft Copilot は、この役では使えません。設定で、画面を説明するモデルをほかの物に替えてください"), "Could not describe it: Microsoft Copilot cannot be used in this role. Choose another model to describe the screen in the settings");
  assert.equal(say("Ollama のクラウドで動きます（渡した物はこの Mac の外へ送られます）"), "Runs in Ollama's cloud (what it is given leaves this Mac)");
  assert.equal(say("クラウドへ · 版 1 · 1/3 回目 · 確かめ方「unit」 · 実装役 claude-opus-5-6（深さ max） · a.mjs").replace("クラウドへ", "").includes("implementer claude-opus-5-6 (depth max)"), true);
});

test("telling the designer when all jobs have ended is on until the person turns it off, and an older host is not sent it", async (t) => {
  fake(t);
  const H = await host(t, { settings: { cloudModel: OPUS } }), nodeFetch = globalThis.fetch;
  const P = await page(t, (path, body) => nodeFetch(H.base() + path, { method: body ? "POST" : "GET", headers: { "x-kuron-token": H.token(), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }));
  await P.open();
  const box = P.$("[name=finalReview]");
  assert.deepEqual([box.checked, box.closest("label").hidden], [true, false], "a settings file from before it has it on");
  box.checked = false;
  P.save();
  await until(() => !P.$("#settings").open, "the window to close");
  assert.deepEqual([(await H.state()).settings.finalReview, H.file().finalReview], [false, false]);
  assert.equal((await H.api("settings", { finalReview: "yes" })).settings.finalReview, false, "only yes or no is taken");
  await H.again();
  assert.equal((await H.state()).settings.finalReview, false);
});

test("the switch for ultracode is off until the person turns it on, and says what it costs", async (t) => {
  fake(t);
  const H = await host(t), nodeFetch = globalThis.fetch;
  const P = await page(t, (path, body) => nodeFetch(H.base() + path, { method: body ? "POST" : "GET", headers: { "x-kuron-token": H.token(), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }));
  await P.open();
  const box = P.$("[name=ultracode]"), label = box.closest("label");
  assert.deepEqual([box.type, box.checked, label.hidden], ["checkbox", false, false]);
  assert.equal(label.textContent.trim(), "ultracode: 設計役が、読んで確かめる担当を何体も並べて進める（Claude のモデルだけ。時間と利用枠を多く使います。担当は、ファイルを書く道具を持ちません。舞台や実装の依頼に触る kuron の手は持っていて、使わないように伝えてあるだけです。使ったときは、返答の下に出ます）");
  box.checked = true;
  P.save();
  await until(() => !P.$("#settings").open, "the window to close");
  assert.equal((await H.state()).settings.ultracode, true);
  await P.open();
  assert.equal(P.$("[name=ultracode]").checked, true);
});
