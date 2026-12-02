// Check, in Chrome: app/i18n.js with app/i18n-table.js. In English (localStorage "kuron.lang" = "en") the frame's
// Japanese becomes English: whole texts, attributes (placeholder, title, aria-label), texts with numbers (the cost
// band, a kuron notice), and what is added later; never the person's or the designer's message bodies, the stage
// (#view-area), code or the logo. KuronI18n.t gives the face's words in the language; #lang-select shows it. In
// Japanese nothing changes.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chrome } from "./chrome.mjs";

const K = fileURLToPath(new URL("../../", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "kuron-check-i18n-"));
const file = join(dir, "i18n.html");
writeFileSync(
  file,
  `<!doctype html><meta charset="utf-8">
<script src="file://${K}app/i18n-table.js"></script><script src="file://${K}app/i18n.js"></script>
<body>
<span class="logo">空</span>
<button id="send" type="button">送る</button>
<button id="new" title="新しい会話 (⌘N)" aria-label="新しい会話">+</button>
<textarea id="ask" placeholder="要望・直してほしいところ（Enter で送る、Shift+Enter で改行）"></textarea>
<div id="band">クラウド claude-opus-5-5 · 25.0k 入力 · 6187 出力 · キャッシュ 85.1k · 定価で $0.34</div>
<div class="msg kuron"><p id="notice">実装の単位「Create logic.js」(job 0123456789ab) があなたの判断を待っています。必要なら delegate_update で仕様を直してください。このあとに出した実装の単位は、これが通るか delegate_stop で止めるまで待ちます。</p></div>
<div class="msg assistant"><div class="msg-body" id="said">送るボタンを押すと保存します。</div></div>
<div class="msg user"><div class="msg-body" id="mine">閉じるボタンを左に</div></div>
<div id="view-area"><b id="stage-word">送る</b></div>
<code id="code">送る</code>
<select id="lang-select"><option value="ja">日本語</option><option value="en">English</option></select>
</body>`,
);
const c = await chrome();
try {
  await c.open(file);
  await c.evaluate(`localStorage.setItem("kuron.lang", "en")`);
  await c.open(file);
  const en = await c.evaluate(`(async () => {
    const later = document.createElement("button"); later.id = "later"; later.textContent = "閉じる"; document.body.append(later);
    await new Promise((ok) => setTimeout(ok, 100));
    const $ = (id) => document.getElementById(id);
    return { lang: window.KuronI18n && window.KuronI18n.lang, html: document.documentElement.lang, send: $("send").textContent, title: $("new").title, aria: $("new").getAttribute("aria-label"), ask: $("ask").placeholder,
      band: $("band").textContent, notice: $("notice").textContent, said: $("said").textContent, mine: $("mine").textContent, stage: $("stage-word").textContent, code: $("code").textContent,
      logo: document.querySelector(".logo").textContent, later: $("later").textContent, t: window.KuronI18n.t("lvPenClear"), unknown: window.KuronI18n.t("noSuchKey"), select: $("lang-select").value };
  })()`);
  assert.deepEqual(en, {
    lang: "en",
    html: "en",
    send: "Send",
    title: "New conversation (⌘N)",
    aria: "New conversation",
    ask: "Ask for something or a change (Enter to send, Shift+Enter for a new line)",
    band: "Cloud claude-opus-5-5 · 25.0k in · 6187 out · cache 85.1k · list price $0.34",
    notice: "The job “Create logic.js” (job 0123456789ab) needs you. If needed, revise its spec with delegate_update. The jobs started after it wait until it passes or is stopped with delegate_stop.",
    said: "送るボタンを押すと保存します。",
    mine: "閉じるボタンを左に",
    stage: "送る",
    code: "送る",
    logo: "空",
    later: "Close",
    t: "Clear",
    unknown: "noSuchKey",
    select: "en",
  });
  await c.evaluate(`localStorage.setItem("kuron.lang", "ja")`);
  await c.open(file);
  const ja = await c.evaluate(`({ lang: window.KuronI18n.lang, send: document.getElementById("send").textContent, band: document.getElementById("band").textContent.slice(0, 5), t: window.KuronI18n.t("lvPenClear"), select: document.getElementById("lang-select").value })`);
  assert.deepEqual(ja, { lang: "ja", send: "送る", band: "クラウド ", t: "書き直す", select: "ja" });
  assert.deepEqual(c.errors, [], "no errors on the page");
  console.log("i18n-unit: ok");
} finally {
  c.close();
  rmSync(dir, { recursive: true, force: true });
}
