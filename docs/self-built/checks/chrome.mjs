// For the checks that must see the face in a browser: the Chrome on this Mac, headless, through the DevTools protocol
// (no extra packages). open(file) loads a page and waits for it; evaluate(js) returns a value; errors collects what
// the page threw or logged as an error.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = process.env.KURON_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// size: the window, "width,height" (the iPad-sized default suits the browser version)
export async function chrome({ size = "834,1194" } = {}) {
  const profile = mkdtempSync(join(tmpdir(), "kuron-check-chrome-"));
  const proc = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=" + size, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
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
    // real pointer and key input (trusted events), at page coordinates
    mouse: (type, x, y, extra = {}) => s("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...extra }),
    async click(x, y) {
      await s("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, buttons: 0 });
      await s("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
      await s("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
    },
    // modifiers: 1 Alt, 2 Ctrl, 4 Meta, 8 Shift
    async drag(x0, y0, x1, y1, steps = 10, modifiers = 0) {
      await s("Input.dispatchMouseEvent", { type: "mouseMoved", x: x0, y: y0, buttons: 0, modifiers });
      await s("Input.dispatchMouseEvent", { type: "mousePressed", x: x0, y: y0, button: "left", buttons: 1, clickCount: 1, modifiers });
      for (let i = 1; i <= steps; i++) {
        await s("Input.dispatchMouseEvent", { type: "mouseMoved", x: x0 + ((x1 - x0) * i) / steps, y: y0 + ((y1 - y0) * i) / steps, button: "left", buttons: 1, modifiers });
        await sleep(16);
      }
      await s("Input.dispatchMouseEvent", { type: "mouseReleased", x: x1, y: y1, button: "left", buttons: 0, clickCount: 1, modifiers });
    },
    // opts: { format: "jpeg", quality, clip: {x, y, width, height, scale} } for quick frames of a motion
    async shot(file, opts = {}) {
      const { data } = await s("Page.captureScreenshot", { format: "png", ...opts });
      writeFileSync(file, Buffer.from(data, "base64"));
    },
    // light or dark, as the system would ask for
    scheme: (value) => s("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }] }),
    // a key held down (and let go later), e.g. Space while dragging
    keyDown: ({ key, code, keyCode, modifiers = 0 }) => s("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers }),
    keyUp: ({ key, code, keyCode, modifiers = 0 }) => s("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers }),
    // key: {key, code, keyCode, modifiers (1 Alt, 2 Ctrl, 4 Meta, 8 Shift)}
    async key({ key, code, keyCode, modifiers = 0 }) {
      await s("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers });
      await s("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers });
    },
    close() {
      try {
        ws.close();
      } catch {}
      proc.kill();
      setTimeout(() => rmSync(profile, { recursive: true, force: true }), 300);
    },
  };
}
