// For the checks that must see the face in a browser: the Chrome on this Mac, headless, through the DevTools protocol
// (no extra packages). open(file) loads a page and waits for it; evaluate(js) returns a value; errors collects what
// the page threw or logged as an error.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = process.env.KURON_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function chrome() {
  const profile = mkdtempSync(join(tmpdir(), "kuron-check-chrome-"));
  const proc = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=834,1194", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const wsUrl = await new Promise((ok, fail) => {
    let err = "";
    const timer = setTimeout(() => fail(Error("Chrome did not start: " + err.slice(-300))), 20000);
    proc.stderr.on("data", (d) => {
      err += d;
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
      if (m) (clearTimeout(timer), ok(m[1]));
    });
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((ok, fail) => ((ws.onopen = ok), (ws.onerror = fail)));
  let n = 0;
  const waiting = new Map();
  const listeners = new Set();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) {
      const { ok, fail } = waiting.get(m.id);
      waiting.delete(m.id);
      m.error ? fail(Error(m.error.message)) : ok(m.result);
    } else for (const l of listeners) l(m);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((ok, fail) => {
      const id = ++n;
      const timer = setTimeout(() => (waiting.delete(id), fail(Error("Chrome did not answer " + method + " within 30 s"))), 30000);
      waiting.set(id, { ok: (v) => (clearTimeout(timer), ok(v)), fail: (e) => (clearTimeout(timer), fail(e)) });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const s = (method, params) => send(method, params, sessionId);
  const errors = [];
  let loaded = null;
  listeners.add((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") errors.push(String(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text).slice(0, 300));
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300));
    if (m.method === "Page.loadEventFired") loaded?.();
  });
  await s("Page.enable");
  await s("Runtime.enable");
  return {
    errors,
    async open(file, settleMs = 800) {
      const done = new Promise((ok) => (loaded = ok));
      await s("Page.navigate", { url: /^[a-z]+:\/\//.test(file) ? file : "file://" + file });
      await Promise.race([done, sleep(15000)]);
      await sleep(settleMs);
    },
    evaluate: async (expression) => (await s("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value,
    close() {
      try {
        ws.close();
      } catch {}
      proc.kill();
      setTimeout(() => rmSync(profile, { recursive: true, force: true }), 300);
    },
  };
}
