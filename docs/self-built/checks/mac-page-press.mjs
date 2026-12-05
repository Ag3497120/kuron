// Check (kuron for Mac): a button on a page the designer wrote (write_page) reaches the host as a press, with what was
// typed, and a press that fails shows its error on the screen (the toast) instead of vanishing. Drawn by the Mac app's
// own page (app/index.html) in Chrome, against the Mac host in this process; claude is a stand-in that writes down
// every call (mac-fake-claude.mjs). Before the fix, app/app.js gave the face no onLive, so such presses were dropped.
import assert from "node:assert/strict";
import { chrome } from "./chrome.mjs";
import { macHost, until, world } from "./mac-setup.mjs";

const page = `<div class="b"><input name="note" placeholder="note"><button class="send" data-intent="書き込む">送る</button></div>`;
const H = await macHost(world({ values: { pg: page }, screens: [{ name: "A", device: "iPad", frame: "website", parts: [{ kind: "page", value: "pg" }] }] }));
const c = await chrome();
const shadow = `[...document.querySelectorAll("*")].find((e) => e.shadowRoot && e.shadowRoot.querySelector('[data-intent="書き込む"]'))`;
const act = (text) => `(() => { const r = ${shadow}.shadowRoot, i = r.querySelector('input[name="note"]'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event("input", { bubbles: true })); r.querySelector('[data-intent="書き込む"]').click(); return true })()`;
try {
  await c.open(H.host.url);
  await until(() => c.evaluate(`!!${shadow}`), 20000, "the page on the stage");
  await c.evaluate(act("駐車場は近隣へ"));
  const got = await until(() => H.calls().find((x) => x.role === "event"), 15000, "a press on the page to reach the host");
  assert.match(got.input, /EVENT: 書き込む/, "the press carries its intent: " + got.input.slice(0, 200));
  assert.match(got.input, /駐車場は近隣へ/, "the press carries what was typed: " + got.input.slice(0, 200));
  process.env.FAKE_FAIL = "1";
  await c.evaluate(act("もう一度"));
  const shown = await until(() => c.evaluate(`(() => { const t = document.getElementById("toast"); return t && !t.hidden && t.textContent })()`), 15000, "a failed press to show on the screen");
  assert.match(shown, /failed on purpose/, "the error of a failed press is shown: " + shown);
  console.log("mac-page-press: ok");
} finally {
  delete process.env.FAKE_FAIL;
  c.close();
  H.close();
  H.remove();
}
process.exit(0);
