#!/usr/bin/env node
// Stands in for `claude -p --output-format stream-json`: it reads the turn's hands from --mcp-config, plays a scene
// that uses every view type through the real hand endpoint, and streams a short reply. No model is called.
const args = process.argv.slice(2);
const at = (name) => args[args.indexOf(name) + 1];
const mcp = JSON.parse(at("--mcp-config"));
const margs = mcp.mcpServers.kuron.args;
const url = margs[margs.indexOf("--url") + 1],
  turn = margs[margs.indexOf("--turn") + 1];
const session = args.includes("--resume") ? at("--resume") : at("--session-id");
let input = "";
for await (const chunk of process.stdin) input += chunk;
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const hand = async (name, a) => (await (await fetch(url + "/api/hand", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turn, name, args: a }) })).json());

out({ type: "system", subtype: "init", session_id: session });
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
  out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: said } } });
  out({ type: "result", subtype: "success", is_error: false, result: said, usage: { input_tokens: 900, output_tokens: 60, cache_read_input_tokens: 5000, cache_creation_input_tokens: 0 }, session_id: session });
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
  out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: said } } });
  out({ type: "result", subtype: "success", is_error: false, result: said, usage: { input_tokens: 900, output_tokens: 60, cache_read_input_tokens: 5000, cache_creation_input_tokens: 0 }, session_id: session });
  process.exit(0);
}
for (const t of ["了解です。", "舞台に 1 行ぶんの", "ストリーミング注意を出します。"]) out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: t } } });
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
out({ type: "stream_event", event: { type: "message_start" } });
const said = "舞台に出しました（" + (r.content?.[0]?.text || "") + "）。受け取った発言: " + input.split("\n").slice(-1)[0].slice(0, 60);
out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: said } } });
out({ type: "result", subtype: "success", is_error: false, result: said, usage: { input_tokens: 1200, output_tokens: 80, cache_read_input_tokens: 5000, cache_creation_input_tokens: 300 }, total_cost_usd: 0.0123, modelUsage: { "claude-opus-5-5": { inputTokens: 1200, outputTokens: 80 } }, session_id: session });
