// Check: the desktop app counts each turn's own cost. Claude Code reports total_cost_usd for the whole resumed session
// (fake-claude-cost.mjs does the same: 0.1 per turn, as a running total), so two turns cost 0.1 each and 0.2 together,
// not 0.1 + 0.2. A new conversation is a new session and starts again from 0.1.
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const fake = fileURLToPath(new URL("./fake-claude-cost.mjs", import.meta.url));
chmodSync(fake, 0o755);
const appDir = mkdtempSync(join(tmpdir(), "kuron-check-app-"));
const folder = mkdtempSync(join(tmpdir(), "kuron-check-folder-"));
process.env.KURON_APP_DIR = appDir;
process.env.KURON_DELEGATE_DIR = join(appDir, "jobs");
process.env.KURON_CLAUDE = fake;
const { serveApp } = await import("../../lib/app/server.js");
const app = await serveApp({ port: 0, folder });
const base = "http://127.0.0.1:" + app.port;
const call = async (path, body) => (await fetch(base + path, { method: body ? "POST" : "GET", headers: { "x-kuron-token": app.token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json();
const idle = async () => {
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const s = await call("/api/app/state");
    if (!s.conversation?.busy && (s.conversation?.messages ?? []).filter((m) => m.role === "assistant").length >= want) return s;
  }
  throw Error("the app did not finish the turn");
};
const six = (x) => Math.round(x * 1e6) / 1e6;
let want = 0;
// The app reads the parts catalog right after it starts listening (about 5 s, the event loop busy); this check runs
// in the same process, so it waits that out instead of sending into it.
await new Promise((r) => setTimeout(r, 8000));
try {
  for (const text of ["one", "two"]) {
    await call("/api/app/send", { text });
    want++;
    await idle();
  }
  let s = await call("/api/app/state");
  const turns = s.conversation.messages.filter((m) => m.role === "assistant");
  assert.deepEqual(turns.map((m) => six(m.usage.cost)), [0.1, 0.1], "each turn counts its own cost");
  assert.equal(six(s.conversation.usage.cost), 0.2, "two turns cost 0.2 together");
  await call("/api/app/conversations/new", {});
  want = 1;
  await call("/api/app/send", { text: "three" });
  s = await idle();
  assert.equal(six(s.conversation.messages.filter((m) => m.role === "assistant")[0].usage.cost), 0.1, "a new conversation starts from its own first turn");
  assert.equal(six(s.conversation.usage.cost), 0.1);
  console.log("cost-turns: ok");
} finally {
  app.close();
  rmSync(appDir, { recursive: true, force: true });
  rmSync(folder, { recursive: true, force: true });
}
process.exit(0);
