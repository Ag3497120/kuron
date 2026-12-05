// Check: a message sent to the desktop app's host from elsewhere (a script, the film's client, another window) shows in
// the page right away. The page re-reads the state when the host says "conversation"; its own send re-reads it after
// sending, but a message from elsewhere had nothing to tell it until the reply changed something. So the host says
// "conversation" once the message is saved, before the turn starts (before "chat-start").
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
// The app reads the parts catalog right after it starts listening (about 5 s, the event loop busy); wait that out.
await new Promise((r) => setTimeout(r, 8000));
const events = [];
const stream = await fetch(base + "/api/app/events?token=" + app.token);
const reader = stream.body.getReader();
(async () => {
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read().catch(() => ({ done: true }));
    if (done) return;
    buf += dec.decode(value, { stream: true });
    for (let i; (i = buf.indexOf("\n\n")) >= 0; ) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      for (const line of chunk.split("\n")) if (line.startsWith("data:")) try { events.push(JSON.parse(line.slice(5).trim())); } catch {}
    }
  }
})();
try {
  await new Promise((r) => setTimeout(r, 500));
  events.length = 0;
  await call("/api/app/send", { text: "a message from a script" });
  for (let i = 0; i < 100 && !events.some((e) => e.type === "chat-done"); i++) await new Promise((r) => setTimeout(r, 100));
  const types = events.map((e) => e.type);
  assert.ok(types.includes("chat-done"), "the turn ended (events: " + types.join(",") + ")");
  const said = types.indexOf("conversation");
  assert.ok(said >= 0, "the host said \"conversation\" after the message arrived (events: " + types.join(",") + ")");
  assert.ok(said < types.indexOf("chat-start"), "it said so before the turn started (events: " + types.join(",") + ")");
  const s = await call("/api/app/state");
  assert.equal(s.conversation.messages.filter((m) => m.role === "user").at(-1)?.text, "a message from a script");
  console.log("send-event: ok");
} finally {
  reader.cancel().catch(() => {});
  app.close();
  rmSync(appDir, { recursive: true, force: true });
  rmSync(folder, { recursive: true, force: true });
}
process.exit(0);
