#!/usr/bin/env node
// Stands in for the designer (`claude -p --output-format stream-json`) for the stage checks. A first turn puts a stage
// together through the real hands: a page of its own HTML and CSS on a screen, and a scene that uses two catalog
// parts. On IMPLEMENT it writes what it was told to $KURON_FAKE_LOG, starts one job that carries only the first part,
// and writes the hand's answer there too.
import { appendFileSync } from "node:fs";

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
const hand = async (name, a) => await (await fetch(url + "/api/hand", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turn, name, args: a }) })).json();
const log = (s) => process.env.KURON_FAKE_LOG && appendFileSync(process.env.KURON_FAKE_LOG, s + "\n");
const P1 = "num.proportional-split{negative=floor-zero,allZero=reject,tie=first}@1";
const P2 = "k.bill.tier-rate{rate=graduated,negative=reject,quantity=none,empty=reject,round=half-even,failure=error}@1";

out({ type: "system", subtype: "init", session_id: session });
let said;
if (/\bIMPLEMENT\b/.test(input)) {
  log("TOLD: " + input);
  const r = await hand("delegate_start", { goal: "split", spec: "split(total, weights) gives the proportional integer split.", files: [{ path: "src/split.mjs", create: true }], check: "unit", parts: [P1] });
  log("START: " + (r.content?.[0]?.text ?? JSON.stringify(r)));
  said = "started";
} else {
  await hand("write_page", { value: "書くページ", html: '<style>.w{background:#f6f3ec;color:#1e1d1b}</style><div class="w"><h1>苗字の字</h1><button data-intent="残す">この字を残す</button></div>' });
  await hand("define_screen", { name: "書く", device: "iPad", frame: "website", parts: [{ kind: "page", value: "書くページ" }] });
  await hand("apply", { changes: [{ op: "add", collection: "records", item: { 時期: "34歳", ひとこと: "二画目が長い" } }] });
  await hand("show_scene", { title: "配分", parts: [P1, P2], flow: [{ label: "段階料金", part: P2 }, { label: "按分", part: P1 }], views: [{ type: "flow", title: "流れ", data: { nodes: [{ id: "a", label: "料金" }, { id: "b", label: "按分" }], edges: [{ from: "a", to: "b" }] } }] });
  said = "staged";
}
out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: said } } });
out({ type: "result", subtype: "success", is_error: false, result: said, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 }, total_cost_usd: 0.01, session_id: session });
