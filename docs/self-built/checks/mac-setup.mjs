// Shared by the kuron for Mac checks (mac-page-press, mac-timers): a folder with one conversation whose stage (world)
// the check gives, the Mac host (lib/app/server.js) serving it in this process, and mac-fake-claude.mjs standing in
// for claude, which writes down every call (role, start, end, the message it was given). No model is called.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(f, ms, what) {
  const t0 = Date.now();
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() - t0 > ms) throw Error("timed out waiting for " + what);
    await sleep(200);
  }
}
export const world = (extra = {}) => ({ name: "check", idea: "", brief: "A small board.", lang: "ja", values: {}, collections: {}, screens: [], timers: [], checks: [], reality: null, output: { sounds: [], bands: [] }, nextId: 1, ...extra });

// settings: written to the app's settings.json before the host starts (e.g. the fast mode's server port)
export async function macHost(data, env = {}, settings = null) {
  const root = mkdtempSync(join(tmpdir(), "kuron-mac-check-"));
  const repo = join(root, "repo");
  mkdirSync(repo);
  const real = realpathSync(repo);
  const app = join(root, "app"), log = join(root, "calls.jsonl");
  const ws = join(app, "ws", createHash("sha256").update(real).digest("hex").slice(0, 16));
  mkdirSync(join(ws, "conversations"), { recursive: true });
  mkdirSync(join(ws, "worlds"), { recursive: true });
  const at = new Date().toISOString();
  writeFileSync(join(ws, "workspace.json"), JSON.stringify({ path: real, opened: at }));
  writeFileSync(join(ws, "conversations", "c1.json"), JSON.stringify({ id: "c1", title: "check", created: at, updated: at, session: randomUUID(), started: false, messages: [], usage: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, turns: 0 } }));
  writeFileSync(join(ws, "worlds", "c1.json"), JSON.stringify(data));
  if (settings) writeFileSync(join(app, "settings.json"), JSON.stringify(settings));
  delete process.env.KURON_TIMER_IDLE_MS;
  delete process.env.FAKE_FAIL;
  Object.assign(process.env, { KURON_APP_DIR: app, KURON_DELEGATE_DIR: join(root, "jobs"), KURON_CLAUDE: join(here, "mac-fake-claude.mjs"), FAKE_LOG: log, FAKE_MS: "200" }, env);
  const { serveApp } = await import("../../lib/app/server.js");
  const host = await serveApp({ port: 0, folder: repo });
  const base = "http://127.0.0.1:" + host.port;
  const post = async (path, body) => {
    const r = await fetch(base + path, { method: "POST", headers: { "x-kuron-token": host.token, "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  let closed = false;
  return {
    host,
    calls: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []),
    press: (ev) => post("/api/app/event", ev),
    say: (text) => post("/api/app/send", { text }),
    close: () => { if (!closed) (closed = true), host.close(); },
    remove: () => rmSync(root, { recursive: true, force: true }),
  };
}
