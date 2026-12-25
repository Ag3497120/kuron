// The hands are served to claude by a process of their own (`kuron hands`), started for every turn and every press. The
// stand-in for claude used elsewhere calls the host directly, so only this shows that the process itself still starts.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { handsFor } from "../lib/hands.js";

const BIN = fileURLToPath(new URL("../bin/kuron.js", import.meta.url));
// The arguments the host gives (lib/app/server.js and lib/agent.js): these names must keep working for a host that is
// still running from before an update.
function hands(t, ...more) {
  const p = spawn(process.execPath, [BIN, "hands", "--url", "http://127.0.0.1:1", "--turn", "x", ...more], { stdio: ["pipe", "pipe", "pipe"] });
  t.after(() => p.kill());
  let err = "";
  p.stderr.on("data", (d) => (err += d));
  const lines = createInterface({ input: p.stdout })[Symbol.asyncIterator]();
  return async (method, params) => {
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) }) + "\n");
    const { value, done } = await lines.next();
    assert.ok(!done, "the process ended: " + err);
    return JSON.parse(value).result;
  };
}

for (const [role, more] of [["chat", []], ["shared", []], ["event", []], ["chat", ["--web"]]]) {
  test(`kuron hands starts for the role ${role}${more.length ? " with the web" : ""} and lists its hands`, { timeout: 60000 }, async (t) => {
    const ask = hands(t, "--role", role, ...more);
    const { tools } = await ask("tools/list");
    const want = [...handsFor(role), ...(more.length ? handsFor("web") : [])].map((h) => h.name);
    assert.ok(want.length > 3);
    assert.deepEqual(tools.map((x) => x.name), want);
    assert.ok(tools.every((x) => x.inputSchema?.type === "object"));
    assert.equal(want.includes("delegate_start"), role === "chat", "only the person's own designer hands jobs over");
  });
}
