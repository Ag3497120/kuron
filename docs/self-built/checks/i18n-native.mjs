// Check, in Chrome: app/i18n.js tells the Mac shell its language when the page starts (the "kuron" message handler gets
// {type: "setLang", lang}), so the menus follow; KuronI18n.text(s) gives a frame text in the language (for texts that
// leave the page, such as a notification's), and the same text in Japanese. Without the Mac shell nothing is sent.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chrome } from "./chrome.mjs";

const K = fileURLToPath(new URL("../../", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "kuron-check-i18n-native-"));
const page = (stub) => `<!doctype html><meta charset="utf-8">
${stub ? `<script>window.posted = []; window.webkit = { messageHandlers: { kuron: { postMessage: (m) => window.posted.push(m) } } };</script>` : ""}
<script src="file://${K}app/i18n-table.js"></script><script src="file://${K}app/i18n.js"></script>
<body><button id="send" type="button">送る</button></body>`;
writeFileSync(join(dir, "mac.html"), page(true));
writeFileSync(join(dir, "web.html"), page(false));
const c = await chrome();
try {
  const mac = join(dir, "mac.html");
  await c.open(mac);
  await c.evaluate(`localStorage.setItem("kuron.lang", "en")`);
  await c.open(mac);
  const en = await c.evaluate(`({ posted: window.posted.filter((m) => m.type === "setLang").map((m) => ({ type: m.type, lang: m.lang })), passed: window.KuronI18n.text("実装の単位が確かめに通りました"), cloud: window.KuronI18n.text("実装の単位がクラウドの判断を待っています"), plain: window.KuronI18n.text("kuron"), send: document.getElementById("send").textContent })`);
  assert.deepEqual(en, { posted: [{ type: "setLang", lang: "en" }], passed: "A job passed its check", cloud: "A job is waiting for the cloud model", plain: "kuron", send: "Send" });
  await c.evaluate(`localStorage.setItem("kuron.lang", "ja")`);
  await c.open(mac);
  const ja = await c.evaluate(`({ posted: window.posted.filter((m) => m.type === "setLang").map((m) => ({ type: m.type, lang: m.lang })), passed: window.KuronI18n.text("実装の単位が確かめに通りました") })`);
  assert.deepEqual(ja, { posted: [{ type: "setLang", lang: "ja" }], passed: "実装の単位が確かめに通りました" });
  await c.open(join(dir, "web.html"));
  const web = await c.evaluate(`({ webkit: typeof window.webkit, lang: window.KuronI18n.lang })`);
  assert.deepEqual(web, { webkit: "undefined", lang: "ja" });
  assert.deepEqual(c.errors, [], "no errors on the page");
  console.log("i18n-native: ok");
} finally {
  c.close();
  rmSync(dir, { recursive: true, force: true });
}
