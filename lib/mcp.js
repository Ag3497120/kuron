// A minimal MCP server over stdio (JSON-RPC 2.0, one message per line). What it answers is in lib/mcp-core.js.
import { createInterface } from "node:readline";
import { answer } from "./mcp-core.js";

export function serveMcp(server) {
  const rl = createInterface({ input: process.stdin });
  rl.on("line", async line => {
    let msg; try { msg = JSON.parse(line) } catch { return }
    const res = await answer(msg, server);
    if (res) process.stdout.write(JSON.stringify(res) + "\n");
  });
}
