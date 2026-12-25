// How one turn of the designer is read from what claude prints (lib/app/claude-turn.js), for what the stand-in for claude
// does not play: single agents, an answer that comes before the work is done, a turn that is cut off, totals that are
// missing. A whole workflow, through the host, is in test/ultracode.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import { readTurn, turnUsage } from "../lib/app/claude-turn.js";

const asked = { model: "claude-opus-5-6", effort: "high", ultracode: true };
const init = { type: "system", subtype: "init", model: "claude-opus-5-6", tools: ["Task", "Glob", "Grep", "Read", "Workflow"] };
const says = (text, more = {}) => ({ type: "assistant", message: { model: "claude-opus-5-6", content: [{ type: "text", text }] }, parent_tool_use_id: null, ...more });
const calls = (name, input = {}, more = {}) => ({ type: "assistant", message: { model: "claude-opus-5-6", content: [{ type: "tool_use", id: "t1", name, input }] }, parent_tool_use_id: null, ...more });
const result = (text, more = {}) => ({ type: "result", subtype: "success", is_error: false, result: text, usage: { input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 3, cache_creation_input_tokens: 4 }, total_cost_usd: 0.5, modelUsage: { "claude-opus-5-6": { inputTokens: 10, outputTokens: 20, cacheReadInputTokens: 30, cacheCreationInputTokens: 40 } }, ...more });
const taskLine = (subtype, more) => ({ type: "system", subtype, task_id: "a1", tool_use_id: "t1", ...more });
// reads the lines; told is what was said while they came
function read(lines, end = { code: 0 }, of = asked) {
  const told = { text: [], tool: [], task: [], start: 0 };
  const turn = readTurn({ asked: of, start: () => told.start++, text: (x) => told.text.push(x), tool: (x) => told.tool.push(x.name), task: (x) => told.task.push(x) });
  for (const l of lines) turn.line(typeof l === "string" ? l : JSON.stringify(l));
  return { ...turn.end(end), told };
}

test("an agent's own tools and words stay out of the designer's, and its model is kept with its task", () => {
  const { reply, told } = read([
    init,
    calls("Agent", { description: "look" }),
    taskLine("task_started", { description: "look at the tests", task_type: "local_agent" }),
    { ...says("I am the agent"), parent_tool_use_id: "t1", message: { model: "claude-haiku-5-5", content: [{ type: "text", text: "I am the agent" }] } },
    { ...calls("Read", { file_path: "/x" }), parent_tool_use_id: "t1" },
    { type: "stream_event", parent_tool_use_id: "t1", event: { type: "content_block_delta", delta: { type: "text_delta", text: "agent's" } } },
    { type: "stream_event", parent_tool_use_id: "t1", event: { type: "message_start" } },
    taskLine("task_progress", { description: "Reading x", last_tool_name: "Read", usage: { total_tokens: 900, tool_uses: 3, duration_ms: 61_240 } }),
    taskLine("task_notification", { status: "completed", summary: "done", usage: { total_tokens: 1000, tool_uses: 4, duration_ms: 62_000 } }),
    calls("mcp__kuron__apply", { values: { a: 1 } }),
    says("The tests cover it."),
    result("The tests cover it."),
  ]);
  assert.equal(reply.text, "The tests cover it.");
  assert.deepEqual(reply.tools.map((t) => t.name), ["Agent", "apply"]);
  assert.deepEqual(told.tool, ["Agent", "apply"]);
  assert.deepEqual(told.text, ["The tests cover it."]);
  assert.deepEqual(reply.models, ["claude-opus-5-6"]);
  assert.equal(reply.other, undefined, "the designer's own answers are by the model that was asked for");
  // both models answered in that call: the one of its tool line, and the other that spoke
  assert.deepEqual(reply.tasks, [{ id: "a1", name: "look at the tests", kind: "agent", state: "completed", last: "Reading x", tokens: 1000, tools: 4, seconds: 62, models: ["claude-haiku-5-5", "claude-opus-5-6"], other: ["claude-haiku-5-5"] }]);
  assert.deepEqual(told.task.map((t) => [t.state, t.seconds]), [["running", 0], ["running", 61.2], ["completed", 62]], "it was told at each step");
  assert.equal(told.start, 1);
});

test("a result that comes before the work is done does not end the turn, and is not its answer", () => {
  const early = result("Started; I will report.", { total_cost_usd: 0.2, modelUsage: { "claude-opus-5-6": { inputTokens: 1, outputTokens: 1 } } });
  const { reply, session, told } = read([init, says("Started; I will report."), early, init, says("Both agree."), result("Both agree.")]);
  assert.equal(reply.text, "Started; I will report.\n\nBoth agree.", "everything it said, in order");
  assert.equal(reply.error, undefined);
  assert.deepEqual(reply.usage, { in: 10, out: 20, cacheRead: 30, cacheWrite: 40, cost: 0.5 }, "the last totals, not the sum of both");
  assert.deepEqual(session, { cost: 0.5, tokens: { in: 10, out: 20, cacheRead: 30, cacheWrite: 40 } });
  assert.equal(told.start, 1, "the second init is no new session");
  // with nothing said on the way, the last result is what it said
  assert.equal(read([init, early, result("Both agree.")]).reply.text, "Both agree.");
  assert.equal(read([init, result("", { is_error: true, result: "overloaded" })]).reply.error, "overloaded");
});

test("a turn that is stopped says so, however claude ended, and leaves no work standing as if it went on", () => {
  const progress = taskLine("task_progress", { description: "Read: two", workflow_progress: [{ type: "workflow_phase", index: 1, title: "Read" }, { type: "workflow_agent", index: 1, label: "one", state: "done", startedAt: 5, tokens: 7, toolCalls: 1, durationMs: 100 }, { type: "workflow_agent", index: 2, label: "two", state: "start", startedAt: 6 }, { type: "workflow_agent", index: 3, label: "three", state: "start" }] });
  const lines = [init, taskLine("task_started", { workflow_name: "compare", task_type: "local_workflow" }), progress, says("Two agents are reading.")];
  for (const end of [{ code: 143 }, { code: null }, { code: 0, stopped: true }]) {
    const { reply, session } = read(lines, end);
    assert.equal(reply.error, "止めました");
    assert.equal(reply.text, "Two agents are reading.");
    assert.equal(session, null);
    assert.equal(reply.usage, undefined);
    assert.deepEqual([reply.tasks[0].state, ...reply.tasks[0].agents.map((a) => a.state)], ["stopped", "completed", "stopped", "stopped"]);
  }
  // stopped after a first result: what it had used by then is known, and it is stopped all the same
  const later = read([...lines, result("Two agents are reading.")], { code: 143 });
  assert.equal(later.reply.error, "止めました");
  assert.equal(later.reply.usage.cost, 0.5);
  // while it went on, an agent that had not started yet was told as one that waits
  assert.deepEqual(read(lines).told.task.at(-1).agents.map((a) => a.state), ["completed", "running", "waiting"]);
  // nothing came, and nobody stopped it
  assert.equal(read([], { code: 1, err: "claude: not logged in\n" }).reply.error, "返答がありませんでした: claude: not logged in");
});

test("how far an agent is stays claude's own word when it is a new one, and one left open at the end is not called done", () => {
  const agents = (...states) => ({ workflow_progress: states.map((state, i) => ({ type: "workflow_agent", index: i + 1, label: "a" + i, state, startedAt: 1 })) });
  const { reply } = read([init, taskLine("task_progress", agents("error", "skipped", "start", "done")), taskLine("task_updated", { patch: { status: "completed" } }), result("ok")]);
  assert.deepEqual(reply.tasks[0].agents.map((a) => a.state), ["failed", "skipped", "unknown", "completed"]);
  assert.equal(reply.tasks[0].state, "completed");
  assert.equal(read([init, taskLine("task_started", {}), taskLine("task_updated", { patch: { status: "killed" } }), result("ok")]).reply.tasks[0].state, "stopped");
  assert.equal(read([init, taskLine("task_started", {}), taskLine("task_updated", { patch: { status: "failed" } }), result("ok")]).reply.tasks[0].state, "failed");
});

test("what claude writes to standard error is told with the answer, but not that a model's name is new to it", () => {
  const unknown = '[claude-code:unrecognized_model] {"model":"claude-opus-5-6","query_source":"sdk"}';
  const cut = "Background tasks still running (1); stopping them. Set CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0 to wait indefinitely.";
  assert.equal(read([init, says("ok"), result("ok")], { code: 0, err: unknown + "\n" }).reply.notes, undefined);
  const { reply } = read([init, says("ok"), result("ok")], { code: 0, err: unknown + "\n" + cut + "\n" });
  assert.deepEqual(reply.notes, ["claude からの知らせ: " + cut]);
  assert.equal(reply.error, undefined);
  assert.equal(read([], { code: 1, err: unknown + "\n" }).reply.error, "返答がありませんでした", "nor is it taken for the reason when there is no answer");
});

test("ultracode that claude did not have is said, instead of standing in the record as if it had been used", () => {
  const without = { ...init, tools: ["Read"] };
  assert.deepEqual(read([without, result("ok")]).reply.notes, ["ultracode を頼みましたが、この claude では使えませんでした（道具に Workflow がありません）"]);
  assert.equal(read([without, result("ok")], { code: 0 }, { ...asked, ultracode: false }).reply.notes, undefined);
  assert.equal(read([init, result("ok")]).reply.notes, undefined);
});

test("the model that answered is the one its lines name, not one of an earlier turn, and another one is marked", () => {
  const usage = { modelUsage: { "claude-fable-5-2": { inputTokens: 5 }, "claude-opus-5-6": { inputTokens: 5 } } }; // the session's: an earlier turn was Fable's
  assert.deepEqual(read([init, says("ok"), result("ok", usage)]).reply.models, ["claude-opus-5-6"]);
  const by = (model) => ({ ...says("ok"), message: { model, content: [{ type: "text", text: "ok" }] } });
  const swapped = read([init, by("claude-opus-5-6"), by("claude-opus-5-5"), result("ok")]).reply;
  assert.deepEqual([swapped.models, swapped.other], [["claude-opus-5-6", "claude-opus-5-5"], ["claude-opus-5-5"]]);
  assert.deepEqual(swapped.asked, asked, "what was asked for is kept beside it");
  // a short name is what claude says it takes it for
  const short = { ...asked, model: "opus" }, five = { ...init, model: "claude-opus-5-5" };
  assert.equal(read([five, by("claude-opus-5-5"), result("ok")], { code: 0 }, short).reply.other, undefined);
  assert.deepEqual(read([five, by("claude-opus-4-8"), result("ok")], { code: 0 }, short).reply.other, ["claude-opus-4-8"]);
  // a message claude makes up itself is by no model
  assert.deepEqual(read([init, by("<synthetic>"), by("claude-opus-5-6"), result("ok")]).reply.models, ["claude-opus-5-6"]);
  // With no line that names one, as when the request itself fails, nobody answered: the totals name the models of every
  // turn so far, and an earlier turn's would stand there marked as another than the one asked for.
  const failed = read([init, by("<synthetic>"), result("", { ...usage, is_error: true, result: "API Error: 529 Overloaded", model_usage_since_last_result: {} })], { code: 1 }).reply;
  assert.deepEqual([failed.error, failed.models, failed.other], ["API Error: 529 Overloaded", [], undefined]);
});

test("a turn that follows one that was cut off has none of its work, and says what it had used", () => {
  // the lines as claude 2.1.352 printed them (probe/d1/t2.jsonl): what was cut off comes before the first init, then a
  // result with no answer, then the turn itself
  const table = (n, costUSD) => ({ "claude-opus-5-6": { inputTokens: n, outputTokens: n, cacheReadInputTokens: n, cacheCreationInputTokens: n, costUSD } });
  const cut = { type: "system", subtype: "task_notification", task_id: "wlsdnzlcq", status: "stopped", reason: "unfinished_at_resume", task_type: "local_workflow", summary: "Background workflow didn't finish before the previous session ended" };
  const lines = [cut, init, result("", { num_turns: 0, total_cost_usd: 7, modelUsage: table(700, 7), model_usage_since_last_result: {} }), init, says("hi"), result("hi", { total_cost_usd: 7.25, modelUsage: table(725, 7.25), model_usage_since_last_result: table(25, 0.25) })];
  const before = { cost: 0.5, tokens: { in: 50, out: 50, cacheRead: 50, cacheWrite: 50 } }, { reply, session, late, told } = read(lines, { code: 0, before });
  assert.deepEqual([reply.text, reply.tasks, reply.error, told.task.length], ["hi", undefined, undefined, 0]);
  assert.deepEqual(reply.usage, { in: 25, out: 25, cacheRead: 25, cacheWrite: 25, cost: 0.25 }, "its own");
  assert.deepEqual(late, { in: 650, out: 650, cacheRead: 650, cacheWrite: 650, cost: 6.5 }, "what nobody had counted yet");
  assert.deepEqual(reply.notes, ["途中で終わった前の返答の分 $6.500 を、会話の合計に足しました"]);
  assert.equal(session.cost, 7.25);
  // a model on this Mac costs nothing, whatever claude makes of it; and nothing is said when nothing was left over
  assert.deepEqual([read(lines, { code: 0, before, free: true }).late.cost, read(lines, { code: 0, before, free: true }).reply.notes], [0, undefined]);
  assert.equal(read(lines, { code: 0, before: { cost: 7, tokens: { in: 700, out: 700, cacheRead: 700, cacheWrite: 700 } } }).reply.notes, undefined);
  // work of this turn is followed all the same, also when only its progress tells of it
  assert.deepEqual(read([cut, init, taskLine("task_progress", { description: "x" }), taskLine("task_notification", { status: "completed" }), result("ok")]).reply.tasks.map((x) => [x.id, x.state]), [["a1", "completed"]]);
});

test("hands that are in none of the designer's lines are told: its agents have them, and only words keep them away", () => {
  const lines = [init, calls("mcp__kuron__apply"), calls("mcp__kuron__overview"), calls("Read"), says("ok"), result("ok")];
  const notes = (...hands) => read(lines, { code: 0, hands }).reply.notes;
  assert.equal(notes("apply", "overview"), undefined, "its own");
  assert.equal(notes("overview"), undefined, "a call that never reached the host is no other's");
  assert.deepEqual(notes("apply", "overview", "apply", "delegate_start", "apply"), ["設計役の言葉に出ていない kuron の手が呼ばれました（担当が使ったと見られます）: apply ×2, delegate_start"]);
  assert.match(read(lines, { code: 143, hands: ["write_moves"] }).reply.notes[0], /: write_moves$/, "also when the turn was stopped");
});

test("lines that are not claude's are passed over", () => {
  const { reply } = read(["", "not json", "null", "5", '{"type":"keep_alive"}', '{"type":"assistant"}', '{"type":"system","subtype":"task_progress"}', init, says("ok"), result("ok")]);
  assert.equal(reply.text, "ok");
  assert.equal(reply.tasks, undefined);
});

test("what a turn used is what its results say was used since the one before", () => {
  const table = (n, costUSD) => ({ a: { inputTokens: n, outputTokens: n, cacheReadInputTokens: n, cacheCreationInputTokens: n, costUSD }, b: { inputTokens: 1 } });
  const total = (n, cost, since) => result("ok", { total_cost_usd: cost, modelUsage: table(n, cost), ...(since ? { model_usage_since_last_result: since } : {}) });
  const kept = { cost: 0.25, tokens: { in: 5, out: 5, cacheRead: 5, cacheWrite: 5 } }, session = { cost: 0.75, tokens: { in: 11, out: 10, cacheRead: 10, cacheWrite: 10 } }, none = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
  // two answers: the first with what its agents used, the second with nothing more, as a workflow gives them
  assert.deepEqual(turnUsage([total(10, 0.75, table(5, 0.5)), total(10, 0.75, {})], kept), { own: { in: 6, out: 5, cacheRead: 5, cacheWrite: 5, cost: 0.5 }, session, late: none });
  assert.deepEqual(turnUsage([total(10, 0.75, table(5, 0.25)), total(10, 0.75, table(1, 0.125))], kept).own, { in: 8, out: 6, cacheRead: 6, cacheWrite: 6, cost: 0.375 });
  // whatever the totals before were (a session that was cut off, or one whose totals were not kept)
  assert.deepEqual(turnUsage([total(1, 0.125, table(1, 0.125))], kept).own, { in: 2, out: 1, cacheRead: 1, cacheWrite: 1, cost: 0.125 });
  assert.deepEqual(turnUsage([total(10, 0.75, table(1, 0.125))], { cost: 0, tokens: null }).own, { in: 2, out: 1, cacheRead: 1, cacheWrite: 1, cost: 0.125 });
  // what the totals grew by beyond that is the share of turns that gave no result; of totals that were not kept, or that
  // stand lower than before, nothing is said
  assert.deepEqual(turnUsage([total(10, 0.75, table(1, 0.125))], kept).late, { in: 4, out: 4, cacheRead: 4, cacheWrite: 4, cost: 0.375 });
  assert.deepEqual(turnUsage([total(10, 0.75, table(1, 0.125))], { cost: 0.25, tokens: null }).late, { ...none, cost: 0.375 });
  assert.deepEqual(turnUsage([total(1, 0.125, table(1, 0.125))], kept).late, none);
});

test("a claude that gives totals alone is counted by what they grew by", () => {
  const total = (n, cost) => result("ok", { total_cost_usd: cost, modelUsage: { a: { inputTokens: n, outputTokens: n, cacheReadInputTokens: n, cacheCreationInputTokens: n }, b: { inputTokens: 1 } } });
  const kept = { cost: 0.25, tokens: { in: 4, out: 3, cacheRead: 3, cacheWrite: 3 } }, session = { cost: 0.75, tokens: { in: 11, out: 10, cacheRead: 10, cacheWrite: 10 } };
  const late = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }; // it is in the turn's own already
  assert.deepEqual(turnUsage([total(10, 0.75), total(10, 0.75)], kept), { own: { in: 7, out: 7, cacheRead: 7, cacheWrite: 7, cost: 0.5 }, session, late });
  assert.deepEqual(turnUsage([total(10, 0.75)]).own, { in: 11, out: 10, cacheRead: 10, cacheWrite: 10, cost: 0.75 }, "a new session starts from nothing");
  assert.deepEqual(turnUsage([total(1, 0.125)], kept).own, { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }, "never less than nothing");
  // a conversation whose token totals were not kept yet, or a claude that gives none: each answer's own usage
  const each = { in: 2, out: 4, cacheRead: 6, cacheWrite: 8 };
  assert.deepEqual(turnUsage([total(10, 0.75), total(10, 0.75)], { cost: 0.25, tokens: null }), { own: { ...each, cost: 0.5 }, session, late });
  assert.deepEqual(turnUsage([result("", { modelUsage: undefined }), result("", { modelUsage: undefined })], kept), { own: { ...each, cost: 0.25 }, session: { cost: 0.5, tokens: null }, late });
});
