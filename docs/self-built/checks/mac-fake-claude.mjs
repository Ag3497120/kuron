#!/usr/bin/env node
// Stands in for `claude -p` in the kuron for Mac checks: writes down each call in FAKE_LOG (the role from the hands'
// MCP config, when it started and ended, the message it was given), takes FAKE_MS milliseconds, and answers with one
// result line, as `claude -p --output-format json` does (stream-json readers take it too). FAKE_FAIL=1 answers with
// an error instead. FAKE_SET_VALUE=<name> makes an event call set that value of the world to the time, through the
// apply hand, as the event model would. No model is called.
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);
let role = null, url = null, turn = null;
try {
  const a = JSON.parse(args[args.indexOf("--mcp-config") + 1]).mcpServers.kuron.args;
  role = a[a.indexOf("--role") + 1];
  url = a[a.indexOf("--url") + 1];
  turn = a[a.indexOf("--turn") + 1];
} catch {}
let input = "";
for await (const chunk of process.stdin) input += chunk;
const start = Date.now();
await new Promise((r) => setTimeout(r, +(process.env.FAKE_MS || 200)));
if (role === "event" && process.env.FAKE_SET_VALUE && url) {
  await fetch(url + "/api/hand", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turn, name: "apply", args: { values: { [process.env.FAKE_SET_VALUE]: String(Date.now()) } } }) }).catch(() => {});
}
// FAKE_ASK='{"question":…,"options":[…]}' makes a chat call ask the person through ask_person, as the designer would
if (role === "chat" && process.env.FAKE_ASK && url) {
  await fetch(url + "/api/hand", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turn, name: "ask_person", args: JSON.parse(process.env.FAKE_ASK) }) }).catch(() => {});
}
appendFileSync(process.env.FAKE_LOG, JSON.stringify({ role, start, end: Date.now(), input }) + "\n");
// FAKE_PLAYBOOK='{…}': a call that asks for JSON (--json-schema), as the fast mode's playbook is written, gets it
if (args.includes("--json-schema") && process.env.FAKE_PLAYBOOK) {
  process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: process.env.FAKE_PLAYBOOK, structured_output: JSON.parse(process.env.FAKE_PLAYBOOK), total_cost_usd: 0.002, num_turns: 1, usage: { input_tokens: 900, output_tokens: 300 } }) + "\n");
  process.exit(0);
}
const fail = process.env.FAKE_FAIL === "1";
process.stdout.write(JSON.stringify({ type: "result", subtype: fail ? "error_during_execution" : "success", is_error: fail, result: fail ? "the stand-in failed on purpose" : "ok", total_cost_usd: 0.001, num_turns: 1, usage: { input_tokens: 10, output_tokens: 5 } }) + "\n");
