// Check (kuron for Mac, edit mode's microscope): the screens become a stack of layers in 3D. Drawn by the Mac app's
// own page in Chrome against the Mac host in this process, with real pointer input; claude is a stand-in.
// - The microscope shows one device at a time (the bar at the top switches it); the conversation steps aside; the
//   layers rise out of the screen; each element is lifted above the one it sits in, straight up, as stairs, or spread
//   sideways (by the gap slider); the section slider hides what is deeper; Alt+drag turns the device; the wheel zooms.
// - The level monitor: only the chosen level can be touched (a press picks that level's element under the pointer),
//   or every level; a press chooses (outlined, in the design panel and the layers list); dragging moves it in its
//   plane (left/top), Shift+drag and 手前へ lift it (z-index); no press is played.
// - Closing draws the layers back into the screen (still turning back while they go), then the stage is as it was.
//   No model is called.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chrome } from "./chrome.mjs";
import { macHost, sleep, until, world } from "./mac-setup.mjs";

const page = `<div class="wrap" style="padding:10px;font-family:sans-serif;background:#fff;color:#111">
  <h2 class="title">掲示板 {count} 件</h2>
  <p class="foot">お<b class="mid">わ</b>り</p>
  <button class="send" data-intent="送る">送る</button>
</div>`;
const H = await macHost(world({
  values: { pg: page, count: "2" },
  screens: [
    { name: "A", device: "受付", frame: "website", parts: [{ kind: "page", value: "pg" }] },
    { name: "B", device: "スマホ", frame: "phone", parts: [{ kind: "heading", text: "見出し" }, { kind: "button", text: "押す", intent: "押した" }] },
  ],
}), { FAKE_MS: "150" });
const c = await chrome({ size: "1600,1100" });
const wsRoot = join(process.env.KURON_APP_DIR, "ws");
const pg = () => JSON.parse(readFileSync(join(wsRoot, readdirSync(wsRoot)[0], "worlds", "c1.json"), "utf8")).values.pg;
const SH = `[...document.querySelectorAll(".pg")].map((h) => h.shadowRoot).find((r) => r && r.querySelector(".send"))`;
const at = (css) => c.evaluate(`(() => { const n = (${SH})?.querySelector(${JSON.stringify(css)}); if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()`);
const style = (css, prop) => c.evaluate(`(() => { const n = (${SH})?.querySelector(${JSON.stringify(css)}); return n ? getComputedStyle(n)[${JSON.stringify(prop)}] : null })()`);
const presses = () => H.calls().filter((x) => x.role === "event").length;
const click = (js) => c.evaluate(`(() => { const n = ${js}; if (!n) return false; n.click(); return true })()`);
const byText = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((b) => b.textContent === ${JSON.stringify(text)})`;
const range = (i, v) => c.evaluate(`(() => { const r = document.querySelectorAll(".k3-ctl input[type=range]")[${i}]; r.value = ${JSON.stringify(String(v))}; r.dispatchEvent(new Event("input")); return true })()`);
const chosen = () => c.evaluate(`document.querySelector("#d-sel .d-what b")?.textContent`);
const figures = () => c.evaluate(`[...document.querySelectorAll("figure[data-dev]")].map((f) => f.dataset.dev)`);
try {
  await c.open(H.host.url);
  await until(() => c.evaluate(`!!${SH}`), 20000, "the page on the stage");
  assert.deepEqual(await figures(), ["受付", "スマホ"], "two devices side by side before the microscope");
  await click(`document.getElementById("edit-btn")`);
  await until(() => c.evaluate(`!document.getElementById("edit-bar").hidden`), 5000, "the bar");

  // on: one device, the conversation aside, the layers risen
  await click(`document.getElementById("edit-3d")`);
  await until(() => c.evaluate(`document.getElementById("view-area").classList.contains("ked-3d") && document.getElementById("chat").hidden`), 5000, "the microscope on");
  await until(async () => (await style(".send", "translate")) === "0px 0px 28px", 5000, "the layers risen: " + (await style(".send", "translate")));
  assert.deepEqual(await figures(), ["受付"], "one device at a time");
  assert.deepEqual(await c.evaluate(`[...document.querySelectorAll(".k3-devs .k3-dev")].map((b) => b.textContent + (b.classList.contains("on") ? "*" : ""))`), ["A*", "B"], "the device bar");
  assert.match(await c.evaluate(`document.querySelector("figure[data-dev]").style.transform`), /rotateX\(-18deg\) rotateY\(28deg\)/, "the device turned");
  // how the layers lie: stairs to the side, spread sideways, straight up
  await click(byText(".k3-modes button", "階段"));
  await until(async () => (await style(".send", "translate")) === "25px -14px 14px", 5000, "stairs: " + (await style(".send", "translate")));
  await click(byText(".k3-modes button", "横並び"));
  await until(async () => (await style(".send", "translate")) === "39px 0px 4px", 5000, "sideways: " + (await style(".send", "translate")));
  await click(byText(".k3-modes button", "積む"));
  await until(async () => (await style(".send", "translate")) === "0px 0px 28px", 5000, "straight up again");
  // the gap and the section
  await range(0, 40);
  await until(async () => (await style(".send", "translate")) === "0px 0px 40px", 5000, "a wider gap");
  await range(1, 2);
  await until(async () => (await style(".send", "visibility")) === "hidden" && (await style(".wrap", "visibility")) === "visible", 5000, "a section at depth 2");
  await range(1, 99);
  await until(async () => (await style(".send", "visibility")) === "visible", 5000, "every layer again");
  // Alt+drag turns the device
  let p = await at(".title");
  await c.drag(p.x, p.y, p.x + 100, p.y, 8, 1);
  await until(() => c.evaluate(`/rotateY\\((6[5-9]|7\\d)(\\.\\d+)?deg\\)/.test(document.querySelector("figure[data-dev]").style.transform)`), 5000, "turned by the drag: " + (await c.evaluate(`document.querySelector("figure[data-dev]").style.transform`)));
  await click(byText(".k3-ctl button", "正面"));
  await sleep(600);

  // seeing the whole: the wheel moves the view, ⌘+wheel zooms, ＋ and － zoom, Space+drag moves it, 全体 fits it
  const T = () => c.evaluate(`(() => { const t = document.querySelector("figure[data-dev]").style.transform, m = /translate\\((-?[\\d.]+)px, (-?[\\d.]+)px\\).*scale\\(([\\d.]+)\\)/.exec(t); return m ? { x: +m[1], y: +m[2], z: +m[3] } : null })()`);
  const inside = () => c.evaluate(`(() => { const a = document.getElementById("view-area").getBoundingClientRect(), r = (${SH}); let L = 1e9, T = 1e9, R = -1e9, B = -1e9; for (const n of [document.querySelector("figure[data-dev]"), ...r.querySelectorAll("*")]) { if (n.tagName === "STYLE") continue; const b = n.getBoundingClientRect(); if (b.width <= 0 && b.height <= 0) continue; L = Math.min(L, b.left); T = Math.min(T, b.top); R = Math.max(R, b.right); B = Math.max(B, b.bottom) } return L >= a.left - 2 && T >= a.top - 2 && R <= a.right + 2 && B <= a.bottom + 2 })()`);
  await click(`document.querySelector(".k3-nav .k3-fit")`);
  await sleep(500);
  assert.ok(await inside(), "全体: everything drawn is inside the stage");
  const t0 = await T();
  await c.mouse("mouseWheel", 700, 500, { deltaX: 0, deltaY: 240, buttons: 0 });
  await until(async () => { const t = await T(); return t && Math.abs(t.y - (t0.y - 240)) < 2 && Math.abs(t.z - t0.z) < 1e-6 }, 3000, "the wheel moved the view up: " + JSON.stringify(await T()));
  await c.mouse("mouseWheel", 700, 500, { deltaX: 0, deltaY: -200, buttons: 0, modifiers: 4 });
  await until(async () => (await T()).z > t0.z * 1.2, 3000, "⌘+wheel zoomed in: " + JSON.stringify(await T()));
  const z1 = (await T()).z;
  await click(byText(".k3-nav button", "－"));
  await until(async () => Math.abs((await T()).z - z1 * 0.8) < 0.01, 3000, "－ zoomed out");
  assert.equal(await c.evaluate(`document.querySelector(".k3-zoom").textContent`), Math.round(z1 * 0.8 * 100) + "%", "the zoom is shown");
  const t1 = await T();
  await c.keyDown({ key: " ", code: "Space", keyCode: 32 });
  await c.drag(900, 600, 840, 560);
  await c.keyUp({ key: " ", code: "Space", keyCode: 32 });
  await until(async () => { const t = await T(); return Math.abs(t.x - (t1.x - 60)) < 2 && Math.abs(t.y - (t1.y - 40)) < 2 }, 3000, "Space+drag moved the view: " + JSON.stringify(await T()));
  assert.equal(await chosen(), undefined, "moving the view chose nothing");
  await c.key({ key: "0", code: "Digit0", keyCode: 48 });
  await sleep(500);
  assert.ok(await inside(), "0: the whole in view again");
  assert.equal(presses(), 0, "looking around plays nothing");

  // the level monitor: level 2 to start with, so a press on the heading picks the wrap it sits in
  assert.equal(await c.evaluate(`document.querySelector(".k3-mon-title").textContent`), "触れる段: 2");
  assert.deepEqual(await c.evaluate(`[...document.querySelectorAll(".k3-lv")].map((r) => r.querySelector("b").textContent + (r.classList.contains("on") ? "*" : ""))`), ["4", "3", "2*", "1"], "one row per level, deepest on top");
  p = await at(".title");
  await c.click(p.x, p.y);
  await until(async () => (await chosen()) === "<div>", 5000, "the wrap chosen at level 2: " + (await chosen()));
  await click(`[...document.querySelectorAll(".k3-lv")].find((r) => r.querySelector("b").textContent === "3")`);
  await sleep(300);
  p = await at(".title");
  await c.click(p.x, p.y);
  await until(async () => (await chosen()) === "<h2>", 5000, "the heading chosen at level 3");
  assert.ok(await c.evaluate(`(${SH}).querySelector(".title").hasAttribute("data-k3sel") && (${SH}).querySelector(".title").hasAttribute("data-k3on")`), "outlined, on the touchable level");
  assert.ok(await c.evaluate(`!!document.querySelector(".k3-lv.on.here")`), "the monitor marks the chosen element's level");
  assert.ok(await c.evaluate(`[...document.querySelectorAll("#d-layers .d-layer.on")].some((b) => b.textContent.startsWith("<h2"))`), "the layers list shows it");
  // level 3 locked: a press on the bold word picks its paragraph; with every level it picks the word itself
  p = await at(".mid");
  await c.click(p.x, p.y);
  await until(async () => (await chosen()) === "<p>", 5000, "the paragraph at level 3: " + (await chosen()));
  await click(`document.querySelector(".k3-all")`);
  await sleep(300);
  p = await at(".mid");
  await c.click(p.x, p.y);
  await until(async () => (await chosen()) === "<b>", 5000, "the word with every level touchable: " + (await chosen()));
  await click(`[...document.querySelectorAll(".k3-lv")].find((r) => r.querySelector("b").textContent === "3")`);
  await sleep(300);

  // dragging moves the heading in its plane; Shift+drag and 手前へ lift it
  p = await at(".title");
  await c.click(p.x, p.y);
  await until(async () => (await chosen()) === "<h2>", 5000, "the heading chosen again");
  const h2 = () => (/<h2[^>]*class="title"[^>]*>/.exec(pg()) || [""])[0];
  p = await at(".title");
  await c.drag(p.x, p.y, p.x + 40, p.y + 20);
  await until(() => { const m = /style="([^"]*)"/.exec(h2()); if (!m) return false; const l = /left:(-?\d+)px/.exec(m[1]), t = /top:(-?\d+)px/.exec(m[1]); return /position:relative/.test(m[1]) && l && t && +l[1] > 25 && +l[1] < 70 && +t[1] > 10 && +t[1] < 40 }, 8000, "the heading moved in its plane: " + h2());
  await sleep(500);
  p = await at(".title");
  await c.drag(p.x, p.y, p.x, p.y - 50, 8, 8);
  await until(() => /z-index:2\b/.test(h2()), 8000, "lifted to z-index 2: " + h2());
  await click(`[...document.querySelectorAll("#d-sel button")].find((b) => b.textContent === "手前へ")`);
  await until(() => /z-index:3\b/.test(h2()), 8000, "z-index 3 after 手前へ: " + h2());
  assert.equal(presses(), 0, "nothing was played in the microscope");

  // the other device
  await click(byText(".k3-devs .k3-dev", "B"));
  await until(async () => JSON.stringify(await figures()) === JSON.stringify(["スマホ"]), 5000, "the phone alone");
  await until(async () => (await chosen()) === undefined, 3000, "no element chosen on the other device");

  // off: drawn back into the screen, then the stage as it was
  await click(byText(".k3-devs .k3-dev", "A"));
  await until(async () => (await style(".send", "translate")) === "0px 0px 40px", 5000, "back on the first device");
  await click(`document.getElementById("edit-3d")`);
  await sleep(250);
  const mid = await style(".send", "translate"), z = +((/(-?[\d.]+)px$/.exec(mid || "") || [])[1] ?? NaN);
  assert.ok(await c.evaluate(`document.getElementById("view-area").classList.contains("ked-3d")`), "still drawing back after 0.25 s");
  assert.ok(z < 40 && z >= 0, "the layers are on their way into the screen: " + mid);
  await until(() => c.evaluate(`!document.getElementById("view-area").classList.contains("ked-3d") && !document.getElementById("chat").hidden`), 5000, "the microscope off");
  await until(async () => (await style(".send", "translate")) === "none", 5000, "no lift left");
  assert.deepEqual(await figures(), ["受付", "スマホ"], "both devices again");
  assert.equal(await c.evaluate(`document.querySelector("figure[data-dev]").style.transform`), "", "the device faces front again");
  assert.deepEqual(c.errors.filter((x) => !/favicon/.test(x)), [], "no errors in the page");
  console.log("mac-3d: ok");
} finally {
  c.close();
  H.close();
  H.remove();
}
process.exit(0);
