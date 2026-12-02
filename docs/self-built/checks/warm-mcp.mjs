// Check: `kuron modules mcp` starts reading the parts catalog once it runs, so the first parts_search does not wait
// for it; the tools still answer. Each round is a fresh server; a round in which the factory changed the catalog
// (the ledger moved) proves nothing and runs again.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const ledger = fileURLToPath(new URL("../../lib/modules/catalog/ledger.json", import.meta.url));

async function round() {
  const before = statSync(ledger).mtimeMs;
  const p = spawn(process.execPath, ["bin/kuron.js", "modules", "mcp"], { cwd: root, stdio: ["pipe", "pipe", "pipe"] });
  let buf = "",
    err = "";
  const waiting = new Map();
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      try {
        const m = JSON.parse(line);
        waiting.get(m.id)?.(m);
      } catch {}
    }
  });
  p.stderr.on("data", (d) => (err += d));
  let n = 0;
  const call = (method, params) =>
    new Promise((res, rej) => {
      const id = ++n;
      const timer = setTimeout(() => rej(Error(method + " got no answer in 60 s; stderr: " + err.slice(-500))), 60000);
      waiting.set(id, (m) => (clearTimeout(timer), res(m)));
      p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  try {
    await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "0" } });
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    const list = await call("tools/list", {});
    assert.ok(list.result.tools.some((t) => t.name === "parts_search"), "parts_search is listed");
    await new Promise((r) => setTimeout(r, 12000));
    const t = Date.now();
    const s = await call("tools/call", { name: "parts_search", arguments: { query: "proportional allocation largest remainder", limit: 3 } });
    const ms = Date.now() - t;
    assert.ok(!s.result.isError && /num\.proportional-split@1/.test(s.result.content[0].text), "parts_search still finds the part");
    return { ms, moved: statSync(ledger).mtimeMs !== before };
  } finally {
    p.kill();
  }
}

for (let r = 1; r <= 3; r++) {
  const got = await round();
  if (got.ms < 1500) {
    console.log("warm-mcp: ok (" + got.ms + " ms)");
    process.exit(0);
  }
  if (!got.moved) assert.fail("the first parts_search 12 s after the server started took " + got.ms + " ms: the server does not read the catalog when it starts");
  console.log("round " + r + ": the factory changed the catalog meanwhile (" + got.ms + " ms); again");
}
assert.fail("the catalog kept changing during three rounds");
