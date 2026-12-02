#!/usr/bin/env node
// Stands in for the designer (`claude -p --output-format stream-json`) for the stage-include check. A first turn
// writes a style shared by pages into a value of its own, a page that includes it, changes the page with edit_page
// (through the real hands), and puts the page on a screen; it logs each hand's answer to $KURON_FAKE_LOG. On
// IMPLEMENT it logs what it was told and starts one job.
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
const said = (r) => r.content?.[0]?.text ?? JSON.stringify(r);
const log = (s) => process.env.KURON_FAKE_LOG && appendFileSync(process.env.KURON_FAKE_LOG, s + "\n");

out({ type: "system", subtype: "init", session_id: session });
let reply;
if (/\bIMPLEMENT\b/.test(input)) {
  log("TOLD: " + input);
  const r = await hand("delegate_start", { goal: "write", spec: "The write screen as the stage shows it.", files: [{ path: "index.html", create: true }], check: "unit" });
  log("START: " + said(r));
  reply = "started";
} else {
  log("WRITE1: " + said(await hand("write_page", { value: "書くページ", html: '<div data-include="共通"></div><div class="w"><h1>苗字の字</h1><button data-intent="残す">この字を残す</button></div>' })));
  log("WRITE2: " + said(await hand("write_page", { value: "共通", html: "<style>.w{background:#f6f3ec;color:#1e1d1b}</style>" })));
  log("EDIT: " + said(await hand("edit_page", { value: "書くページ", edits: [{ old: ">この字を残す<", new: ">この字を残す（{count}）<" }] })));
  await hand("define_screen", { name: "書く", device: "iPad", frame: "website", parts: [{ kind: "page", value: "書くページ" }] });
  await hand("apply", { values: { count: 3 } });
  reply = "staged";
}
out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: reply } } });
out({ type: "result", subtype: "success", is_error: false, result: reply, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 }, total_cost_usd: 0.01, session_id: session });
