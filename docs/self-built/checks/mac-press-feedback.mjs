// Check (kuron for Mac): a press on a page the designer wrote shows the same signs as a press of an ordinary button:
// at once, the device that shows the page is covered with "thinking · <the press>" and the seconds counting up; when
// the system has played it, the cover goes and its one-line reply shows on that device; and a pressable element of a
// page sinks while it is held down (:active in the page's own base style). Before, a page press only faded the page,
// so presses looked dead while the event model took its 5 to 10 seconds. Drawn by the Mac app's own page in Chrome,
// The screens must sit in a .kface box (web/face.css is scoped to it, as in web/shell.html), or none of the face's
// looks apply (device frames, the cover, the faded waiting page, toasts). Against the Mac host in this process; claude is a slow stand-in (mac-fake-claude.mjs, 3 s, reply "ok"). No model.
import assert from "node:assert/strict";
import { chrome } from "./chrome.mjs";
import { macHost, sleep, until, world } from "./mac-setup.mjs";

const page = `<div class="b"><button class="send" data-intent="書き込む">送る</button></div>`;
const H = await macHost(world({ values: { pg: page }, screens: [{ name: "A", device: "iPad", frame: "website", parts: [{ kind: "page", value: "pg" }] }] }), { FAKE_MS: "3000" });
const c = await chrome();
const shadow = `[...document.querySelectorAll("*")].find((e) => e.shadowRoot && e.shadowRoot.querySelector('[data-intent="書き込む"]'))`;
const cover = `(() => { const b = document.querySelector(".kface .cpubusy"); return b ? { text: b.textContent, em: b.querySelector("em")?.textContent || "", position: getComputedStyle(b).position } : null; })()`;
try {
  await c.open(H.host.url);
  await until(() => c.evaluate(`!!${shadow}`), 20000, "the page on the stage");
  const styles = await c.evaluate(`[...${shadow}.shadowRoot.querySelectorAll("style")].map((s) => s.textContent).join(" ")`);
  assert.match(styles, /\[data-intent\][^{]*:active[^{]*\{[^}]*transform/, "a pressable element of a page sinks while held down (:active with a transform in the page's base style)");
  await c.evaluate(`(${shadow}.shadowRoot.querySelector('[data-intent="書き込む"]').click(), true)`);
  const first = await until(() => c.evaluate(cover), 1500, "the busy cover right after the press");
  assert.match(first.text, /書き込む/, "the cover names the press: " + first.text);
  assert.equal(first.position, "absolute", "the face styles (web/face.css, scoped to .kface) apply: the cover lies over the screen");
  await sleep(1600);
  const later = await c.evaluate(cover);
  assert.ok(later, "the cover stays while the press is played");
  assert.ok(parseFloat(later.em) >= 1, "the seconds count up on the cover: " + JSON.stringify(later));
  await until(async () => !(await c.evaluate(cover)), 15000, "the cover to go when the press has been played");
  const said = await until(() => c.evaluate(`(() => { const t = [...document.querySelectorAll(".kface .toast")].find((x) => !x.hidden); return t && t.textContent; })()`), 3000, "the reply on the device");
  assert.equal(said, "ok", "the system's one-line reply shows on the device");
  assert.equal(H.calls().filter((x) => x.role === "event").length, 1, "one press, one play");
  console.log("mac-press-feedback: ok");
} finally {
  c.close();
  H.close();
  H.remove();
}
process.exit(0);
