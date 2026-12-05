// Check (kuron for Mac): when the world changes (here a timer tick whose event sets a value), the screens on the stage
// are drawn again in place, as the browser version does with face.set: the new value shows, the stage keeps where it
// was scrolled to, and what is being typed in a page stays. Before the fix, app/app.js built the screens anew on every
// change, so the stage jumped back to the top and typed text was lost; and the face, which draws its device frames
// anew on every change, must keep where a device's screen was scrolled to. Drawn by the Mac app's own page in Chrome,
// against the Mac host in this process; claude is a stand-in (mac-fake-claude.mjs) that sets the value. No model.
import assert from "node:assert/strict";
import { chrome } from "./chrome.mjs";
import { macHost, until, world } from "./mac-setup.mjs";

const page = `<div class="b"><p class="n">tick {count}</p><input name="draft" placeholder="draft"><div style="height:3000px"></div><p>end</p></div>`;
const H = await macHost(world({ values: { pg: page, count: "0" }, timers: [{ name: "tick", every: 5, intent: "時間が進む" }], screens: [{ name: "A", device: "iPad", frame: "website", parts: [{ kind: "page", value: "pg" }] }] }), { FAKE_SET_VALUE: "count" });
const c = await chrome();
const shadow = `[...document.querySelectorAll("*")].find((e) => e.shadowRoot && e.shadowRoot.querySelector('input[name="draft"]'))`;
// where the page scrolls: inside the device frame once the face styles apply, else the stage area
const scroller = `(() => { let n = ${shadow}; while (n && n !== document.body) { const cs = getComputedStyle(n); if (/(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 50) return n; n = n.parentElement; } return document.getElementById("view-area"); })()`;
const look = `(() => { const h = ${shadow}; if (!h) return null; const r = h.shadowRoot; return { tick: r.querySelector(".n").textContent, draft: r.querySelector('input[name="draft"]').value, top: ${scroller}.scrollTop }; })()`;
try {
  await c.open(H.host.url);
  await until(() => c.evaluate(`!!${shadow}`), 20000, "the page on the stage");
  await c.evaluate(`(() => { const i = ${shadow}.shadowRoot.querySelector('input[name="draft"]'); i.value = "下書き"; i.dispatchEvent(new Event("input", { bubbles: true })); ${scroller}.scrollTop = 600; return true; })()`);
  const before = await c.evaluate(look);
  assert.ok(before.top > 100, "the stage can be scrolled for this check: " + JSON.stringify(before));
  const after = await until(async () => { const v = await c.evaluate(look); return v && v.tick !== before.tick ? v : null; }, 20000, "the timer's change to show on the stage");
  assert.equal(after.draft, "下書き", "what was being typed stays: " + JSON.stringify(after));
  assert.ok(Math.abs(after.top - before.top) <= 5, "the stage stays where it was scrolled to: " + JSON.stringify({ before, after }));
  console.log("mac-stage-update: ok");
} finally {
  c.close();
  H.close();
  H.remove();
}
process.exit(0);
