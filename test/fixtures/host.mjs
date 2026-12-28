// Shared by the tests that run kuron with a stand-in for claude (fake-claude.mjs): the stand-in's flags and what it
// wrote down, and the desktop app's host over a throwaway folder. No model is called.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

process.env.KURON_CLAUDE = join(dirname(fileURLToPath(import.meta.url)), "fake-claude.mjs");
// Nor is the Ollama of the machine the tests run on asked for anything: there is none, unless a test makes one of its own
// (read when lib/llm.js loads).
process.env.KURON_OLLAMA = "http://127.0.0.1:1";
// The clock as it was before a test takes it in hand (t.mock.timers): what waits here, and the cleaning up after a test
// that failed with the clock still stopped, goes on.
const { setTimeout: later } = globalThis;
export const sleep = (ms) => new Promise((r) => later(r, ms));
export async function until(f, what, ms = 15000) {
  for (const t0 = Date.now(); ; await sleep(20)) {
    const v = await f();
    if (v) return v;
    if (Date.now() - t0 > ms) throw Error("timed out waiting for " + what);
  }
}
export const temp = (t, name) => {
  const d = mkdtempSync(join(tmpdir(), "kuron-" + name + "-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
};
export function environment(t, vars) {
  const was = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  const set = (o) => { for (const [k, v] of Object.entries(o)) v === undefined ? delete process.env[k] : (process.env[k] = v) };
  set(vars);
  t.after(() => set(was));
}
// Flags of the stand-in for one test, taken back after it; the returned function gives the lines it wrote down. Its
// sessions keep their totals from turn to turn, as claude's do.
const FLAGS = ["FAKE_HANG", "FAKE_FAIL", "FAKE_APPLY", "FAKE_JSON", "FAKE_JSON_FOR", "FAKE_HANDS", "FAKE_AGENT_HANDS", "FAKE_TEXT", "FAKE_WORKFLOW", "FAKE_ANSWERED_BY", "FAKE_STDERR", "FAKE_ONLY_TOTALS"];
export function fake(t, flags = {}) {
  const dir = temp(t, "calls"), file = join(dir, "calls.jsonl");
  environment(t, { ...Object.fromEntries(FLAGS.map((k) => [k, undefined])), FAKE_NO_JOB: "1", ...flags, FAKE_ARGS_OUT: file, FAKE_TOTALS: dir });
  return () => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
}
export const arg = (call, name) => (call.args.includes(name) ? call.args[call.args.indexOf(name) + 1] : null);
export const gone = (pid) => { try { process.kill(pid, 0); return false } catch { return true } };

// The desktop app's host over a folder with one conversation. settings: what its settings file holds before it starts;
// world: its stage. again(): the same app closed and started once more.
export async function host(t, { settings = null, world = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), "kuron-app-")), app = join(root, "app"), repo = join(root, "repo"), file = join(app, "settings.json");
  mkdirSync(repo);
  const real = realpathSync(repo), ws = join(app, "ws", createHash("sha256").update(real).digest("hex").slice(0, 16)), at = new Date().toISOString();
  for (const d of ["conversations", "worlds"]) mkdirSync(join(ws, d), { recursive: true });
  writeFileSync(join(ws, "conversations", "c1.json"), JSON.stringify({ id: "c1", title: "test", created: at, updated: at, session: randomUUID(), started: false, messages: [], usage: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, turns: 0 } }));
  if (world) writeFileSync(join(ws, "worlds", "c1.json"), JSON.stringify(world));
  if (settings) writeFileSync(file, typeof settings === "string" ? settings : JSON.stringify(settings));
  environment(t, { KURON_APP_DIR: app, KURON_DELEGATE_DIR: join(root, "jobs"), KURON_SHARE_OUT: join(root, "out") });
  const { serveApp } = await import("../../lib/app/server.js");
  let up = null;
  const start = async () => { up = await serveApp({ port: 0, folder: repo }) };
  // the host writes a world a moment after its last change: the folder goes after that
  t.after(async () => (up?.close(), await sleep(300), rmSync(root, { recursive: true, force: true })));
  await start();
  const api = async (path, body) => {
    // (a reading whose kept connection the host closed at that very moment is asked once more; nothing that acts is)
    const ask = (url, how) => fetch(url, how).catch((e) => (!body && e.cause?.code === "ECONNRESET" ? fetch(url, how) : Promise.reject(e)));
    const r = await ask("http://127.0.0.1:" + up.port + "/api/app/" + path, { method: body ? "POST" : "GET", headers: { "x-kuron-token": up.token, "content-type": "application/json" }, body: body && JSON.stringify(body) });
    return r.json();
  };
  const state = () => api("state");
  return {
    repo: real, api, state,
    base: () => "http://127.0.0.1:" + up.port,
    token: () => up.token,
    file: () => JSON.parse(readFileSync(file, "utf8")),
    again: async () => { up.close(); await start() },
    // what the host tells the page from now on, in a list that grows
    events: async () => {
      const list = [], reader = (await fetch("http://127.0.0.1:" + up.port + "/api/app/events?token=" + up.token)).body.getReader(), words = new TextDecoder();
      t.after(() => reader.cancel().catch(() => {}));
      (async () => {
        for (let buf = ""; ; ) {
          const { value, done } = await reader.read();
          if (done) return;
          buf += words.decode(value, { stream: true });
          for (let i; (i = buf.indexOf("\n\n")) >= 0; buf = buf.slice(i + 2)) list.push(JSON.parse(buf.slice(buf.indexOf("data: ") + 6, i)));
        }
      })().catch(() => {});
      await until(() => list.length, "the host to listen");
      return list;
    },
    // one message, answered to its end; the reply as the conversation keeps it
    say: async (text, more = {}) => {
      const before = (await state()).conversation.messages.length, r = await api("send", { text, ...more });
      if (r.error) return r;
      return (await until(async () => { const { conversation: c } = await state(); return !c.busy && c.messages.length > before + 1 && c }, "the reply")).messages.at(-1);
    },
  };
}
