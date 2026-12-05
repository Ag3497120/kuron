// Check, in Chrome against the real desktop host: kuron for Mac's page loads app/i18n-table.js and app/i18n.js before
// its other scripts, the settings dialog has #lang-select, the face gets its words from KuronI18n.t, and in English
// (localStorage "kuron.lang" = "en") the frame reads English: Send, Implement this, the request box's placeholder.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chrome } from "./chrome.mjs";

const html = readFileSync(new URL("../../app/index.html", import.meta.url), "utf8");
// 12-05 night: the page names its files relative to itself, so the same page also runs under /kuron/try/ (the try site)
const order = ["app/i18n-table.js", "app/i18n.js", "ui/parts.js", "web/face.js", "app/app.js"].map((s) => html.indexOf('src="' + s + '"'));
assert.ok(order.every((i) => i >= 0), "every script is on the page: " + order.join(","));
assert.deepEqual([...order].sort((a, b) => a - b), order, "i18n-table.js, then i18n.js, before the other scripts");
const js = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
assert.ok(js.includes("T: (k) => (window.KuronI18n ? window.KuronI18n.t(k) : k),"), "the face's words come from KuronI18n.t");

const appDir = mkdtempSync(join(tmpdir(), "kuron-check-i18n-app-"));
const folder = mkdtempSync(join(tmpdir(), "kuron-check-i18n-folder-"));
process.env.KURON_APP_DIR = appDir;
process.env.KURON_DELEGATE_DIR = join(appDir, "jobs");
const { serveApp } = await import("../../lib/app/server.js");
const app = await serveApp({ port: 0, folder });
const c = await chrome();
try {
  await new Promise((r) => setTimeout(r, 6000));
  await c.open(app.url, 1500);
  await c.evaluate(`localStorage.setItem("kuron.lang", "en")`);
  await c.open(app.url, 2500);
  const got = await c.evaluate(`(() => { const $ = (id) => document.getElementById(id); return { lang: window.KuronI18n && window.KuronI18n.lang, send: $("send") && $("send").textContent.trim(), implement: $("implement") && $("implement").textContent.trim(), ask: $("ask") && $("ask").placeholder, select: $("lang-select") && $("lang-select").value }; })()`);
  assert.deepEqual(got, { lang: "en", send: "Send", implement: "Implement", ask: "Ask for something or a change (Enter to send, Shift+Enter for a new line)", select: "en" });
  assert.deepEqual(c.errors, [], "no errors on the page");
  console.log("i18n-app: ok");
} finally {
  c.close();
  app.close();
  rmSync(appDir, { recursive: true, force: true });
  rmSync(folder, { recursive: true, force: true });
}
process.exit(0);
