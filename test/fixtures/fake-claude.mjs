#!/usr/bin/env node
// Stands in for `claude -p`. For the designer (--output-format stream-json) it reads the turn's hands from --mcp-config,
// plays a scene that uses every view type through the real hand endpoint, and streams a short reply; a call that wants
// one JSON result (a press played by the event model, the implementer, the judge, the skeleton…) gets a small one. The
// model named in its answers is the --model it was given (a short name as claude 2.1.352 takes it), and it says on standard
// error, as that version does, that it does not know the newest names. No model is called. Flags, all through the
// environment:
//   FAKE_ARGS_OUT=<file>   every call is written there as one JSON line: args, pid, role, input, and the variables of the
//                          environment that change how a real claude runs; a second line {pid, ended} when it is stopped
//   FAKE_APPLY=<json>      a press gives this to the apply hand before it answers (or fails, or hangs)
//   FAKE_JSON=<json>       the structured_output of a call with --json-schema
//   FAKE_JSON_FOR=<json>   {words: value}: the structured_output instead, when the call's input has these words
//   FAKE_TEXT=<text>       what a one-result call says
//   FAKE_FAIL=1            a one-result call answers with an error; any other text: with that one
//   FAKE_HANG=1            a one-result call never answers: it waits until it is stopped (two minutes at most)
//   FAKE_NO_JOB=1          IMPLEMENT hands no job over
//   FAKE_HANDS=<json>      {words: [[hand, args], ...]}: a designer whose message has these words calls these hands, in
//                          order, and answers with what they said, a line each. {job} in the arguments is the first job
//                          its message names; the hand "sleep" waits that many milliseconds
//   FAKE_WORKFLOW=1        a designer started with ultracode runs a workflow of two agents before it answers; "hang": the
//                          workflow never ends, and the turn waits until it is stopped (two minutes at most). The next
//                          turn of that session starts with the lines claude 2.1.352 printed for one that was cut off
//   FAKE_AGENT_HANDS=<json>  [[hand, args], ...]: the first of those agents calls these hands, which no line tells
//   FAKE_ANSWERED_BY=<name>  another model than the one asked for answers
//   FAKE_STDERR=<text>     what it writes to standard error
//   FAKE_TOTALS=<folder>   what every session has used is kept there: a resumed one reports the totals of all its turns, as
//                          claude does (without it, each turn reports only its own)
//   FAKE_ONLY_TOTALS=1     results leave out what was used since the one before them, and give the totals alone
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const at = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
if (args.includes("--version")) {
  console.log("0.0.0 (fake claude)");
  process.exit(0);
}
const asked = at("--model") ?? "claude-opus-5-5";
const model = { fable: "claude-fable-5-2", opus: "claude-opus-5-5", sonnet: "claude-sonnet-5-5", haiku: "claude-haiku-5-5" }[asked] ?? asked;
const by = process.env.FAKE_ANSWERED_BY || model;
const margs = at("--mcp-config") ? JSON.parse(at("--mcp-config")).mcpServers?.kuron?.args ?? [] : [];
const marg = (name) => (margs.includes(name) ? margs[margs.indexOf(name) + 1] : null);
const url = marg("--url"),
  turn = marg("--turn"),
  role = marg("--role");
const session = args.includes("--resume") ? at("--resume") : at("--session-id");
const note = (o) => process.env.FAKE_ARGS_OUT && appendFileSync(process.env.FAKE_ARGS_OUT, JSON.stringify({ pid: process.pid, ...o }) + "\n");
process.on("SIGTERM", () => (note({ ended: "SIGTERM" }), process.exit(143)));
let input = "";
for await (const chunk of process.stdin.setEncoding("utf8")) input += chunk;
const env = Object.fromEntries(["CLAUDE_CODE_EFFORT_LEVEL", "CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS"].map((k) => [k, process.env[k] ?? null]));
note({ role, args, env, input });
if (/^claude-(opus|sonnet)-5-6$/.test(model)) console.error("[claude-code:unrecognized_model] " + JSON.stringify({ model, query_source: "sdk" }));
if (process.env.FAKE_STDERR) console.error(process.env.FAKE_STDERR);
// the designer; a press or a one-result call that is listened to (stream-json too) tells what it does on the way and gives the same result
const stream = at("--output-format") === "stream-json" && (role === "chat" || role === "shared"),
  heard = !stream && at("--output-format") === "stream-json";
const out = (o) => process.stdout.write(JSON.stringify(o.type === "assistant" ? { ...o, message: { model: by, ...o.message } } : o) + "\n");
const forever = () => new Promise(() => setTimeout(() => process.exit(1), 120000));
// what the session has used: the totals of its earlier turns, and this turn's own on top
const totals = process.env.FAKE_TOTALS && session ? join(process.env.FAKE_TOTALS, session + ".json") : null;
const used = totals && args.includes("--resume") && existsSync(totals) ? JSON.parse(readFileSync(totals, "utf8")) : { cost: 0, models: {} };
let since = {}; // and what it has used since its last result
function spend(name, cost, own) {
  for (const table of [used.models, since]) {
    const m = (table[name] ??= { inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: 0 });
    for (const [k, n] of Object.entries({ ...own, costUSD: cost })) m[k] += n;
  }
  used.cost += cost;
  if (totals) writeFileSync(totals, JSON.stringify(used));
}
// one answer of a designer's turn: usage is its own without its agents', the cost and modelUsage are the session's so far
function answer(said, [input, output, read, write], more = {}) {
  out({ type: "result", subtype: "success", is_error: false, result: said, usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: read, cache_creation_input_tokens: write }, total_cost_usd: used.cost, modelUsage: used.models, ...(process.env.FAKE_ONLY_TOTALS ? {} : { model_usage_since_last_result: since }), session_id: session, ...more });
  since = {};
}
const hand = async (name, a) => (await (await fetch(url + "/api/hand", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turn, name, args: a }) })).json());

if (!stream) {
  if (heard) {
    out({ type: "system", subtype: "init", tools: [], model });
    out({ type: "system", subtype: "status", status: "requesting" });
    out({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "thinking" } }, parent_tool_use_id: null });
  }
  if (role === "event" && process.env.FAKE_APPLY) await hand("apply", JSON.parse(process.env.FAKE_APPLY));
  if (process.env.FAKE_HANG === "1") await forever();
  const fail = !!process.env.FAKE_FAIL,
    schema = args.includes("--json-schema");
  const said = fail ? (process.env.FAKE_FAIL === "1" ? "the stand-in failed on purpose" : process.env.FAKE_FAIL) : process.env.FAKE_TEXT ?? (schema ? "" : "ok");
  out({ type: "result", subtype: fail ? "error_during_execution" : "success", is_error: fail, result: said, ...(schema && !fail ? { structured_output: Object.entries(JSON.parse(process.env.FAKE_JSON_FOR ?? "{}")).find(([words]) => input.includes(words))?.[1] ?? JSON.parse(process.env.FAKE_JSON ?? "{}") } : {}), num_turns: 1, usage: { input_tokens: 10, output_tokens: 5 }, total_cost_usd: 0.001, modelUsage: { [by]: { inputTokens: 10, outputTokens: 5 } } });
  await new Promise(() => process.stdout.write("", () => process.exit(0))); // once all of it is written
}
// the built-in tools it has, as claude names them there (Agent as Task)
const tools = (at("--tools") ?? "").split(",").filter(Boolean).map((x) => (x === "Agent" ? "Task" : x));
const init = () => out({ type: "system", subtype: "init", session_id: session, tools, model, claude_code_version: "2.1.352" });
const status = () => out({ type: "system", subtype: "status", status: "requesting", session_id: session });
const event = (e) => out({ type: "stream_event", event: e, session_id: session, parent_tool_use_id: null });
const typed = (text) => event({ type: "content_block_delta", delta: { type: "text_delta", text } });
// what a turn of this session left at work when it was cut off is told before anything else, and answered with nothing
if (used.cut) {
  out({ type: "system", subtype: "task_notification", task_id: used.cut, status: "stopped", reason: "unfinished_at_resume", task_type: "local_workflow", output_file: "", summary: "Background workflow didn't finish before the previous session ended", session_id: session });
  delete used.cut;
  init();
  answer("", [0, 0, 0, 0], { num_turns: 0 });
}
init();
// A workflow runs only for a designer that has ultracode and the tool for it. These are the lines claude 2.1.352 printed
// for one with two agents, in the same order: the workflow goes on in the background while the turn says that it has
// started it; when it is done claude starts over by itself (a second init) and answers; both results come at the end, and
// both give the same totals, the agents' share included.
if (process.env.FAKE_WORKFLOW && tools.includes("Workflow") && at("--allowedTools").split(",").includes("Workflow") && JSON.parse(at("--settings") ?? "{}").ultracode === true) {
  const call = "toolu_workflow", run = { task_id: "wf-task-1", run_id: "run-1" }, name = "read-two-places", description = "Read two places side by side";
  const agent = (n, more) => ({ type: "workflow_agent", index: n, label: "read:" + n, phaseIndex: 1, phaseTitle: "Read", model: by, state: "start", queuedAt: 1000, promptPreview: "Read and report.", ...more });
  const started = { startedAt: 1001, attempt: 1, agentId: "agent" }, done = { ...started, state: "done", tokens: 3000, toolCalls: 2, durationMs: 740, resultPreview: "ok" };
  const progress = (last, tokens, uses, ms, ...agents) => out({ type: "system", subtype: "task_progress", ...run, tool_use_id: call, description: "Read: " + last, usage: { total_tokens: tokens, tool_uses: uses, duration_ms: ms }, last_tool_name: last, summary: description, workflow_progress: [{ type: "workflow_phase", index: 1, title: "Read" }, ...agents], session_id: session });
  const background = (tasks) => out({ type: "system", subtype: "background_tasks_changed", tasks, session_id: session });
  const message = (content, ...deltas) => {
    event({ type: "message_start" });
    event({ type: "content_block_start", index: 0, content_block: content.type === "text" ? { type: "text", text: "" } : { ...content, input: {} } });
    for (const delta of deltas) event({ type: "content_block_delta", index: 0, delta });
    out({ type: "assistant", message: { content: [content] }, parent_tool_use_id: null, session_id: session });
    for (const type of ["content_block_stop", "message_delta", "message_stop"]) event({ type });
  };
  const script = `export const meta = { name: '${name}', description: '${description}', phases: [{ title: 'Read' }] }\nreturn await parallel([1, 2].map(i => () => agent('Read and report.', { label: 'read:' + i, phase: 'Read' })))`;
  const first = "2 体で読み比べています。終わったら報告します。", last = "終わりました。2 体とも同じ結果でした。";
  status();
  message({ type: "tool_use", id: call, name: "Workflow", input: { script } }, { type: "input_json_delta", partial_json: JSON.stringify({ script }) });
  out({ type: "rate_limit_event", rate_limit_info: { status: "allowed" }, session_id: session });
  background([{ ...run, task_type: "local_workflow", description }]);
  out({ type: "system", subtype: "task_started", ...run, tool_use_id: call, description, task_type: "local_workflow", workflow_name: name, prompt: script, session_id: session });
  out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: call, content: "Workflow launched in background. Task ID: " + run.task_id, is_error: false }] }, parent_tool_use_id: null, session_id: session });
  status();
  progress("read:1", 0, 0, 28, agent(1, started), agent(2));
  for (const [name, a] of JSON.parse(process.env.FAKE_AGENT_HANDS ?? "[]")) await hand(name, a);
  progress("read:1", 3000, 2, 764, agent(1, done), agent(2, started));
  spend(by, 0.02, { inputTokens: 4, outputTokens: 40, cacheReadInputTokens: 9000, cacheCreationInputTokens: 900 });
  message({ type: "text", text: first }, { type: "text_delta", text: first.slice(0, 9) }, { type: "text_delta", text: first.slice(9) });
  if (process.env.FAKE_WORKFLOW === "hang") {
    used.cut = run.task_id;
    spend(by, 5, { inputTokens: 100, outputTokens: 1000, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 }); // its agents, by then
    await forever();
  }
  progress("read:2", 6000, 4, 1385, agent(1, done), agent(2, done));
  out({ type: "system", subtype: "task_updated", ...run, patch: { status: "completed", end_time: 2385 }, session_id: session });
  out({ type: "system", subtype: "task_notification", ...run, tool_use_id: call, status: "completed", output_file: "/tmp/none", summary: `Dynamic workflow "${description}" completed`, usage: { total_tokens: 6000, tool_uses: 4, duration_ms: 1374 }, workflow_progress: [{ type: "workflow_phase", index: 1, title: "Read" }, agent(1, done), agent(2, done)], workflow_progress_omitted: 0, session_id: session });
  background([]);
  init();
  status();
  message({ type: "text", text: last }, { type: "text_delta", text: last });
  spend(by, 0.03, { inputTokens: 4, outputTokens: 20, cacheReadInputTokens: 10000, cacheCreationInputTokens: 100 }); // the second answer
  spend(by, 0.01, { inputTokens: 4, outputTokens: 16, cacheReadInputTokens: 0, cacheCreationInputTokens: 5980 }); // the two agents
  answer(first, [4, 40, 9000, 900], { num_turns: 2 });
  answer(last, [4, 20, 10000, 100], { num_turns: 1, origin: { kind: "task-notification", runId: run.run_id } });
  await new Promise(() => process.stdout.write("", () => process.exit(0))); // once all of it is written
}
// The hands a test names for a message with certain words.
const wanted = Object.entries(JSON.parse(process.env.FAKE_HANDS ?? "{}")).find(([words]) => input.includes(words))?.[1];
if (wanted) {
  const lines = [];
  for (const [name, a] of wanted) {
    if (name === "sleep") { await new Promise((r) => setTimeout(r, a)); continue; }
    const given = JSON.parse(JSON.stringify(a).replaceAll("{job}", /job ([0-9a-f]{12})/.exec(input)?.[1] ?? "none"));
    out({ type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__kuron__" + name, input: given }] } });
    lines.push((await hand(name, given)).content[0].text);
  }
  const said = lines.join("\n");
  typed(said);
  spend(by, 0.009, { inputTokens: 900, outputTokens: 60, cacheReadInputTokens: 5000 });
  answer(said, [900, 60, 5000, 0]);
  await new Promise(() => process.stdout.write("", () => process.exit(0))); // once all of it is written
}
// "Implement": hand the frame statistics function to the local model, as the designer would.
if (/\bIMPLEMENT\b/.test(input) && !process.env.FAKE_NO_JOB) {
  const checks = await hand("delegate_checks", {});
  const spec = [
    "frameStats(timestamps, targetHz) summarises a headset frame log. timestamps: frame times in milliseconds, possibly unsorted (read them in time order; never change the given array). targetHz: the refresh rate.",
    "Return {frames, fps, p95, p99, missed, longestMiss}. frames: how many timestamps there are. With fewer than 2 timestamps every other field is 0.",
    "Intervals are the gaps between consecutive sorted timestamps. budget = 1000 / targetHz. fps = (frames - 1) * 1000 / (last - first), rounded to 2 decimals (0 when last equals first).",
    "p95 and p99: nearest-rank percentiles of the intervals (sort ascending, index ceil(q * n) - 1), rounded to 2 decimals.",
    "An interval misses when it is longer than 1.5 * budget. missed counts those intervals; longestMiss is the longest run of consecutive misses.",
  ].join("\n");
  const started = await hand("delegate_start", { goal: "フレーム記録の統計", spec, files: [{ path: "src/frames.mjs", replace: 'export function frameStats(timestamps, targetHz) {\n  throw new Error("not implemented");\n}' }], context: ["test/frames.test.mjs"], check: Object.keys(JSON.parse(checks.content[0].text))[0] });
  out({ type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__kuron__delegate_start", input: { goal: "フレーム記録の統計" } }] } });
  const said = "実装を Inkling に頼みました。" + started.content[0].text.slice(0, 80);
  typed(said);
  spend(by, 0.009, { inputTokens: 900, outputTokens: 60, cacheReadInputTokens: 5000 });
  answer(said, [900, 60, 5000, 0]);
  process.exit(0);
}
// "Extend": add an option to a catalog family through the app, as the designer would (meaning and worked examples
// only). It reaches the local model chosen in the settings, so it is for checks on a machine with Ollama, not npm test.
if (/\bEXTEND\b/.test(input)) {
  const ask = { scenario: { objective: "payments", likelihood: 0.5, confidence: 0.5, coverage: 0.75, verified: false, weaknesses: ["w1", "w2"] }, impact: { finance: 8, privacy: 4, availability: 2 }, config: { floor: 0.75, threshold: 4 } };
  const r = await hand("parts_extend", {
    family: "sec.pasta.residual-risk",
    axis: "aggregate",
    option: "mean",
    meaning: "三つの影響の平均を採用する",
    examples: [
      { args: [ask.scenario, ask.impact, ask.config], expected: { inherent: 2.3333333333333335, residual: 2.3333333333333335, escalate: false } },
      { opt: { credit: "provisional", treatment: "gross-or-residual" }, args: [{ ...ask.scenario, weaknesses: ["w1"] }, { finance: 9, privacy: 0, availability: 0 }, { floor: 0.75, threshold: 1 }], expected: { inherent: 1.5, residual: 0.375, escalate: true } },
    ],
  });
  out({ type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__kuron__parts_extend", input: { family: "sec.pasta.residual-risk", option: "mean" } }] } });
  const said = "部品を足しました: " + (r.content?.[0]?.text || "").slice(0, 160);
  typed(said);
  spend(by, 0.009, { inputTokens: 900, outputTokens: 60, cacheReadInputTokens: 5000 });
  answer(said, [900, 60, 5000, 0]);
  process.exit(0);
}
for (const t of ["了解です。", "舞台に 1 行ぶんの", "ストリーミング注意を出します。"]) typed(t);
const grid = Array.from({ length: 8 }, (_, q) => Array.from({ length: 8 }, (_, k) => (k > q ? null : +(1 / (q + 1)).toFixed(2))));
const scene = {
  title: "ストリーミング注意の 1 行（q = 5）",
  flow: [{ label: "タイルのマスク", part: "mlops.attention.tile-mask@1", state: "一致" }, { label: "ブロック更新 × 4", part: "ml.softmax.block-update@1", state: "確かめ中" }, { label: "1 行の出力", state: "書いている" }],
  parts: ["sched.retry-delay{base=one,curve=exponential}@1", "list.page{base=one,outside=clamp}@1"],
  views: [
    { type: "field", title: "数値の場", data: { rows: grid.map((_, i) => "q" + i), cols: grid.map((_, i) => "k" + i), values: grid, mark: [[5, 4], [5, 5]] }, note: "斜線は因果マスク。" },
    { type: "flow", title: "流れ", data: { nodes: [{ id: "m", label: "マスク", state: "一致" }, { id: "b", label: "ブロック更新", state: "確かめ中" }, { id: "o", label: "出力" }], edges: [{ from: "m", to: "b", label: "keep" }, { from: "b", to: "o" }] } },
    { type: "timeline", title: "時系列", data: { lanes: ["端末", "サーバー"], events: [{ at: 0, from: "端末", to: "サーバー", label: "SYN" }, { at: 1, from: "サーバー", to: "端末", label: "SYN-ACK" }, { at: 2, from: "端末", label: "接続済み" }] } },
    { type: "state", title: "状態", data: { states: [{ id: "idle", label: "待機" }, { id: "lock", label: "ロック" }], transitions: [{ from: "idle", to: "lock", label: "5 回失敗" }], current: "idle" } },
    { type: "structure", title: "構造", data: { nodes: [{ id: "r", label: "[40]" }, { id: "a", label: "[12 31]", parent: "r" }, { id: "b", label: "[55 70]", parent: "r" }] } },
    { type: "wave", title: "波形", data: { series: [{ name: "フレーム時間", points: [[0, 11], [1, 11.2], [2, 25], [3, 11], [4, 11.1]] }] } },
    { type: "space", title: "空間", data: { width: 100, height: 60, objects: [{ id: "p", x: 20, y: 40, w: 8, h: 8, label: "自機" }, { id: "e", x: 70, y: 20, r: 4, label: "敵", color: "#c2410c" }] } },
    { type: "table", title: "表", data: { columns: ["id", "状態"], rows: [["A-1", "確定"], ["A-2", "保留"]] } },
    { type: "terminal", title: "端末", data: { lines: [{ text: "npm test", kind: "in" }, { text: "6 passed" }, { text: "exit 0" }] } },
    { type: "code", title: "コード", data: { panes: [{ title: "部品（JS）", lines: ["if (!kept.length) return state;", "const m = Math.max(...)"], mark: [0] }, { title: "実装（Python）", lines: ["m_new = mx.maximum(...)", "r = mx.exp(...)"], mark: [1] }] } },
    { type: "circuit", title: "回路", data: { wires: ["q0", "q1"], gates: [{ wire: "q0", step: 0, label: "H" }, { wires: ["q0", "q1"], step: 1, label: "X" }] } },
    { type: "table", title: "部品で計算", data: { expr: ["list.page{base=one,outside=clamp}@1", { literal: [["1", "読み込み"], ["2", "変換"], ["3", "集計"], ["4", "書き出し"], ["5", "通知"]] }, 9, 2] }, note: "9 ページ目は範囲外。判断「範囲外のページ」を替えると、kuron がこの表を計算し直します。" },
    { type: "table", title: "待ち時間", data: { expr: ["sched.retry-delay{base=one,curve=exponential}@1", 3, 200, 2, 0, 5000] } },
  ],
};
const r = await hand("show_scene", scene);
out({ type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__kuron__show_scene", input: { title: scene.title } }] } });
event({ type: "message_start" });
const said = "舞台に出しました（" + (r.content?.[0]?.text || "") + "）。受け取った発言: " + input.split("\n").slice(-1)[0].slice(0, 60);
typed(said);
spend(by, 0.0123, { inputTokens: 1200, outputTokens: 80, cacheReadInputTokens: 5000, cacheCreationInputTokens: 300 });
answer(said, [1200, 80, 5000, 300]);
