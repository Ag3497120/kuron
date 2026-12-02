#!/usr/bin/env node
// Stands in for `claude -p --output-format stream-json` the way Claude Code reports cost: total_cost_usd covers the
// whole session, every earlier turn of a resumed session included. Each turn of a session costs 0.1.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const at = (name) => args[args.indexOf(name) + 1];
const session = args.includes("--resume") ? at("--resume") : at("--session-id");
for await (const _ of process.stdin);
const file = join(tmpdir(), "kuron-fake-cost-" + session);
const n = (existsSync(file) ? +readFileSync(file, "utf8") : 0) + 1;
writeFileSync(file, String(n));
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
out({ type: "system", subtype: "init", session_id: session });
out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "turn " + n } } });
out({ type: "result", subtype: "success", is_error: false, result: "turn " + n, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 }, total_cost_usd: Math.round(n * 0.1 * 1e6) / 1e6, session_id: session });
