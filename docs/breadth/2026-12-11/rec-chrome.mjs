// The recorder's Chrome: kuron's check helper (.kuron/checks/chrome.mjs) plus what filming needs: the raw protocol,
// typed text, a page size fixed in CSS pixels, frames cut from the page at any zoom (clip + scale renders the page
// again at that scale, so text stays sharp), and a transparent background for captions.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = process.env.KURON_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function chrome({ width = 1600, height = 900, gpu = false } = {}) {
  const profile = mkdtempSync(join(tmpdir(), "kuron-rec-chrome-"));
  const args = ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--window-size=" + width + "," + height, "about:blank"];
  if (!gpu) args.splice(5, 0, "--disable-gpu");
  const proc = spawn(CHROME, args, { stdio: ["ignore", "ignore", "pipe"] });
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
  const send = (method, params = {}, sessionId, ms = 60000) =>
    new Promise((ok, fail) => {
      const id = ++n;
      const timer = setTimeout(() => (waiting.delete(id), fail(Error("Chrome did not answer " + method + " within " + ms / 1000 + " s"))), ms);
      waiting.set(id, { ok: (v) => (clearTimeout(timer), ok(v)), fail: (e) => (clearTimeout(timer), fail(e)) });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const s = (method, params, ms) => send(method, params, sessionId, ms);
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
  await s("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await s("Page.setBypassCSP", { enabled: true });
  return {
    errors,
    send: s,
    async open(url, settleMs = 800) {
      const done = new Promise((ok) => (loaded = ok));
      await s("Page.navigate", { url });
      await Promise.race([done, sleep(15000)]);
      await sleep(settleMs);
    },
    evaluate: async (expression) => {
      const r = await s("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw Error("in the page: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result.value;
    },
    mouse: (type, x, y, extra = {}) => s("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1, ...extra }),
    async click(x, y, modifiers = 0) {
      await s("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, buttons: 0, modifiers });
      await s("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1, modifiers });
      await sleep(40);
      await s("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1, modifiers });
    },
    insertText: (text) => s("Input.insertText", { text }),
    key: async ({ key, code, keyCode, modifiers = 0 }) => {
      await s("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers });
      await s("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers });
    },
    wheel: (x, y, deltaY) => s("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY }),
    // a frame of the page: rect {x, y, w, h} in CSS pixels, drawn out to outW pixels wide
    async frame(rect, outW, quality = 88) {
      const { data } = await s("Page.captureScreenshot", { format: "jpeg", quality, clip: { x: rect.x, y: rect.y, width: rect.w, height: rect.h, scale: outW / rect.w }, optimizeForSpeed: true }, 8000);
      return Buffer.from(data, "base64");
    },
    async png(file, clip) {
      const { data } = await s("Page.captureScreenshot", { format: "png", ...(clip ? { clip: { ...clip, scale: clip.scale || 1 } } : {}) });
      writeFileSync(file, Buffer.from(data, "base64"));
    },
    transparent: () => s("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } }),
    scheme: (value) => s("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }] }),
    close() {
      try {
        ws.close();
      } catch {}
      proc.kill();
      setTimeout(() => rmSync(profile, { recursive: true, force: true }), 300);
    },
  };
}
