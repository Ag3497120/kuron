// The small decision model of the fast mode: Liquid AI d1-3B, run by tools/d1/server.py on this Mac. It only chooses among the
// ways it is given, and says how sure it is; kuron plays the way (lib/app/fast.js). What the file answers is written in
// lib/addons.js.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", ".."), D1 = join(homedir(), ".kuron", "d1");
const NAME = "d1-3B", defaults = { fastPort: 4891, fastPython: join(D1, "venv", "bin", "python"), fastModel: join(D1, "models", "d1-3B") };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const installed = (opt) => existsSync(opt("fastPython") || defaults.fastPython) && existsSync(opt("fastModel") || defaults.fastModel);

// its server: started on first use, stopped with the host. opt(key): a setting as it is now · emit(event): to the app
function open({ opt, emit = () => {} }) {
  let child = null, starting = null;
  async function healthy() {
    try { return (await fetch(`http://127.0.0.1:${opt("fastPort")}/health`, { signal: AbortSignal.timeout(1500) })).ok } catch { return false }
  }
  function start() {
    if (starting) return starting;
    starting = (async () => {
      const port = opt("fastPort"), py = opt("fastPython"), model = opt("fastModel");
      if (!existsSync(py) || !existsSync(model)) throw Error("d1-3B が見つかりません（" + model + "）");
      child = spawn(py, ["-I", join(ROOT, "tools", "d1", "server.py"), "--port", String(port), "--model", model], { stdio: ["ignore", "ignore", "pipe"] });
      let err = "";
      child.stderr.on("data", (d) => (err = (err + d).slice(-3000)));
      child.on("exit", () => (child = null));
      const t0 = Date.now();
      while (Date.now() - t0 < 120000) {
        if (await healthy()) { emit({ type: "fast", phase: "ready", seconds: Math.round((Date.now() - t0) / 1000) }); return port }
        if (!child) throw Error("d1-3B のサーバーが止まりました: " + err.trim().split("\n").slice(-2).join(" ").slice(0, 300));
        await sleep(500);
      }
      throw Error("d1-3B のサーバーが 2 分で起きませんでした");
    })().catch((e) => { emit({ type: "fast", phase: "error", error: e.message }); throw e }).finally(() => (starting = null));
    return starting;
  }
  async function ask(state, questions) {
    const r = await fetch(`http://127.0.0.1:${opt("fastPort")}/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ state, questions }), signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw Error("d1-3B: " + r.status);
    return r.json();
  }
  return { healthy, start, ask, close: () => child?.kill() };
}

export default {
  id: "d1",
  decider: { name: NAME, defaults, installed, open },
  async status(opt) {
    const ok = installed(opt);
    return { ok, name: "高速モード（d1-3B）", state: ok ? "準備できています" : "まだ入っていません", how: ok ? "" : "d1-3B を ~/.kuron/d1 に入れると、高速モードが使えます（入れなくても kuron は使えます）。" };
  },
};
