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
// FAKE_HAND='{"name":…,"args":{…}}': a chat call calls that hand once, and what it answered is written down
let hand = null;
if ((role === "chat" || role === "shared") && process.env.FAKE_HAND && url) {
  const h = JSON.parse(process.env.FAKE_HAND);
  hand = await fetch(url + "/api/hand", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turn, name: h.name, args: h.args }) }).then((r) => r.json()).catch((e) => ({ error: e.message }));
}
// the arguments and where a call was pointed (a designer on this Mac runs with Ollama's address), for the checks to read
const env = { base: process.env.ANTHROPIC_BASE_URL || null, token: process.env.ANTHROPIC_AUTH_TOKEN || null, opus: process.env.ANTHROPIC_DEFAULT_OPUS_MODEL || null };
appendFileSync(process.env.FAKE_LOG, JSON.stringify({ role, start, end: Date.now(), input, args, env, hand }) + "\n");
// FAKE_SEARCH='[{title,url,snippet}]': a web search through Claude (kuron's web hands for a local model) gets these results
const toolsAt = args.indexOf("--tools");
if (process.env.FAKE_SEARCH && toolsAt >= 0 && String(args[toolsAt + 1]).includes("WebSearch") && args.includes("--json-schema")) {
  const results = JSON.parse(process.env.FAKE_SEARCH);
  process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: JSON.stringify({ results }), structured_output: { results }, total_cost_usd: 0.003, num_turns: 2, usage: { input_tokens: 500, output_tokens: 80 } }) + "\n");
  process.exit(0);
}
// FAKE_PLAYBOOK='{…}': a call that asks for JSON (--json-schema), as the fast mode's playbook is written, gets it
if (args.includes("--json-schema") && process.env.FAKE_PLAYBOOK) {
  process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: process.env.FAKE_PLAYBOOK, structured_output: JSON.parse(process.env.FAKE_PLAYBOOK), total_cost_usd: 0.002, num_turns: 1, usage: { input_tokens: 900, output_tokens: 300 } }) + "\n");
  process.exit(0);
}
// a streaming call (the desktop app's designer) first says its session started, as Claude Code does
if (args.includes("stream-json")) process.stdout.write(JSON.stringify({ type: "system", subtype: "init", session_id: "fake" }) + "\n");
const fail = process.env.FAKE_FAIL === "1";
process.stdout.write(JSON.stringify({ type: "result", subtype: fail ? "error_during_execution" : "success", is_error: fail, result: fail ? "the stand-in failed on purpose" : "ok", total_cost_usd: 0.001, num_turns: 1, usage: { input_tokens: 10, output_tokens: 5 } }) + "\n");
