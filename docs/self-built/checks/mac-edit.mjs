// Check (kuron for Mac, edit mode): the person changes the stage by hand. Drawn by the Mac app's own page in Chrome,
// against the Mac host in this process, with real pointer and key input; claude is a stand-in (mac-fake-claude.mjs).
// - The bar opens with "choose and move" on; only while a tool is on does touching the stage edit it (no press is
//   played); with no tool on, presses are played as usual.
// - Choosing, dragging before another element, the handle that widens, words in place (values in braces stay names),
//   a row of a list chosen in all its copies, Delete, ⌘Z, arrow keys; parts of an ordinary screen move and new
//   building blocks are put after the chosen one; a device's form and platform change and hold.
// - Box and ask: the elements in the box go to the designer with the person's words (and the edits so far).
// - Closing tells the designer what changed; the designer's question (ask_person) shows with answers to press, and a
//   press sends the answer. No model is called.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chrome } from "./chrome.mjs";
import { macHost, sleep, until, world } from "./mac-setup.mjs";
import { HANDS } from "../../lib/hands.js";
import { World } from "../../lib/world.js";

const page = `<div class="wrap" style="padding:10px;font-family:sans-serif;background:#fff;color:#111">
  <h2 class="title">掲示板 {count} 件</h2>
  <ul class="list">
    <template data-each="posts"><li class="row"><span class="t">{title}</span> <button class="open" data-intent="開く">開く</button></li></template>
  </ul>
  <p class="foot">おわり</p>
  <button class="send" data-intent="送る" style="display:block;width:120px">送る</button>
</div>`;
const H = await macHost(world({
  values: { pg: page, count: "2" },
  collections: { posts: [{ id: "p1", title: "一つ目" }, { id: "p2", title: "二つ目" }] },
  screens: [
    { name: "A", device: "受付", frame: "website", parts: [{ kind: "page", value: "pg" }] },
    { name: "B", device: "スマホ", frame: "phone", parts: [{ kind: "heading", text: "見出し" }, { kind: "text", text: "説明" }, { kind: "button", text: "押す", intent: "押した" }] },
  ],
}), { FAKE_MS: "150" });
const c = await chrome({ size: "1600,1100" });
const wsRoot = join(process.env.KURON_APP_DIR, "ws");
const W = () => JSON.parse(readFileSync(join(wsRoot, readdirSync(wsRoot)[0], "worlds", "c1.json"), "utf8"));
const pg = () => W().values.pg;
const B = () => W().screens.find((s) => s.name === "B");
const SH = `[...document.querySelectorAll(".pg")].map((h) => h.shadowRoot).find((r) => r && r.querySelector(".send"))`;
const where = (find) => `(() => { const n = ${find}; if (!n) return null; n.scrollIntoView({ block: "center", inline: "center" }); const b = n.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height } })()`;
const inPage = (css, i = 0) => c.evaluate(where(`(${SH})?.querySelectorAll(${JSON.stringify(css)})[${i}]`));
const inDoc = (css) => c.evaluate(where(`document.querySelector(${JSON.stringify(css)})`));
const inPhone = (css) => c.evaluate(where(`[...document.querySelectorAll("figure[data-dev]")].find((f) => f.dataset.dev === "スマホ")?.querySelector(${JSON.stringify(css)})`));
const clickEl = (js) => c.evaluate(`(() => { const n = ${js}; if (!n) return false; n.click(); return true })()`);
const button = (box, text) => `[...document.querySelectorAll(${JSON.stringify(box + " button")})].find((b) => b.textContent.trim() === ${JSON.stringify(text)})`;
const presses = () => H.calls().filter((x) => x.role === "event").length;
const chats = () => H.calls().filter((x) => x.role === "chat");
const boxes = () => c.evaluate(`[...document.querySelectorAll(".ked-box")].filter((b) => !b.hidden).length`);
const KEY = { Delete: { key: "Delete", code: "Delete", keyCode: 46 }, Up: { key: "ArrowUp", code: "ArrowUp", keyCode: 38 }, Undo: { key: "z", code: "KeyZ", keyCode: 90, modifiers: 4 } };
try {
  await c.open(H.host.url);
  await until(() => c.evaluate(`!!${SH}`), 20000, "the page on the stage");

  // the stage plays presses as usual before edit mode
  let p = await inPage(".send");
  await c.click(p.x, p.y);
  await until(() => presses() === 1, 10000, "a press before edit mode");

  // the bar opens with "choose and move" on, and the design tab opens beside the stage
  await clickEl(`document.getElementById("edit-btn")`);
  await until(() => c.evaluate(`!document.getElementById("edit-bar").hidden && document.querySelector('#edit-bar [data-tool="move"]').classList.contains("on")`), 5000, "the bar with the move tool on");
  assert.ok(await c.evaluate(`!document.querySelector('#mon-tabs [data-tab="design"]').hidden && !document.getElementById("design-pane").hidden`), "the design tab is open");
  await sleep(400);

  // touching the stage chooses instead of pressing
  p = await inPage(".send");
  await c.click(p.x, p.y);
  await until(async () => (await boxes()) === 1, 5000, "the chosen element's frame");
  await sleep(600);
  assert.equal(presses(), 1, "no press is played while a tool is on");
  assert.equal(await c.evaluate(`document.querySelector("#d-sel .d-what b")?.textContent`), "<button>", "the design panel shows what was chosen");

  // drag it before the heading
  p = await inPage(".send");
  const h2 = await inPage(".title");
  await c.drag(p.x, p.y, h2.x, h2.top + 3);
  await until(() => pg().indexOf('class="send"') < pg().indexOf("<h2"), 8000, "the button moved before the heading");
  assert.ok(pg().includes(`<h2 class="title">掲示板 {count} 件</h2>`), "the rest of the page is as written");
  assert.equal(presses(), 1, "dragging plays nothing");

  // the handle on the right widens it
  await until(async () => !!(await c.evaluate(`(() => { const h = document.querySelector(".ked-e"); return h && !h.hidden && h.getBoundingClientRect().width > 0 })()`)), 8000, "the handles of the moved button");
  await sleep(300);
  const e = await c.evaluate(`(() => { const b = document.querySelector(".ked-e").getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()`);
  await c.drag(e.x, e.y, e.x + 60, e.y);
  await until(() => { const m = /class="send"[^>]*width:(\d+)px/.exec(pg()); return m && +m[1] > 160 && +m[1] < 200 }, 8000, "the button 60px wider: " + (/class="send"[^>]*>/.exec(pg()) || [""])[0]);

  // words in place: the heading's own words, with the value's name in braces
  await clickEl(`document.querySelector('#edit-bar [data-tool="text"]')`);
  p = await inPage(".title");
  await c.click(p.x, p.y);
  await until(() => c.evaluate(`document.querySelector(".ked-editor")?.value === "掲示板 {count} 件"`), 5000, "the words of the heading, with {count}");
  await c.evaluate(`(() => { const t = document.querySelector(".ked-editor"); t.value = "お知らせ {count} 件"; t.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return true })()`);
  await until(() => pg().includes(`<h2 class="title">お知らせ {count} 件</h2>`), 8000, "the new words of the heading");

  // a row of the list is chosen in all its copies
  await clickEl(`document.querySelector('#edit-bar [data-tool="move"]')`);
  await sleep(300);
  p = await inPage(".open");
  await c.click(p.x, p.y);
  await until(async () => (await boxes()) === 2, 5000, "both rows framed");

  // Delete, then ⌘Z
  p = await inPage(".foot");
  await c.click(p.x, p.y);
  await sleep(300);
  await c.key(KEY.Delete);
  await until(() => !pg().includes("おわり"), 8000, "the paragraph removed by Delete");
  await c.key(KEY.Undo);
  await until(() => pg().includes(`<p class="foot">おわり</p>`), 8000, "the paragraph back after ⌘Z");
  const waiting = () => JSON.parse(readFileSync(join(wsRoot, readdirSync(wsRoot)[0], "conversations", "c1.json"), "utf8")).handEdits || [];
  assert.ok(!waiting().some((n) => /消した|元に戻した/.test(n)), "an edit taken back before it was sent leaves nothing to send: " + JSON.stringify(waiting()));

  // with no tool on, the stage plays presses even while the bar is open
  await clickEl(`document.querySelector('#edit-bar [data-tool="move"]')`);
  await until(() => c.evaluate(`!document.querySelector("#edit-bar .on")`), 3000, "no tool on");
  await sleep(300);
  p = await inPage(".send");
  await c.click(p.x, p.y);
  await until(() => presses() === 2, 10000, "a press with the bar open and no tool on");
  await clickEl(`document.querySelector('#edit-bar [data-tool="move"]')`);
  await sleep(400);

  // an ordinary screen: its parts move, and a building block goes after the chosen part
  p = await inPhone(".c-heading");
  await c.click(p.x, p.y);
  await until(() => c.evaluate(`document.querySelector("#d-sel .d-what b")?.textContent === "heading"`), 5000, "the heading part chosen");
  await clickEl(button("#d-sel", "後ろへ"));
  await until(() => B().parts.map((x) => x.kind).join() === "text,heading,button", 8000, "the heading after the text: " + B().parts.map((x) => x.kind));
  p = await inPhone(".c-btn");
  await c.click(p.x, p.y);
  await until(() => c.evaluate(`document.querySelector("#d-sel .d-what b")?.textContent === "button"`), 5000, "the button part chosen");
  await clickEl(button("#d-blocks", "ボタン"));
  await until(() => B().parts.length === 4 && B().parts[3].kind === "button" && B().parts[3].intent === "新しいボタン", 8000, "a new button after the chosen one");

  // the device's form and platform, chosen by the person, hold
  const pickModel = (name) => c.evaluate(`(() => { const l = [...document.querySelectorAll("#d-devices .d-device")].find((x) => x.querySelector("span").textContent === "スマホ"); const s = l.querySelector("select"); s.value = [...s.options].find((o) => o.textContent.startsWith(${JSON.stringify(name)})).value; s.dispatchEvent(new Event("change")); return true })()`);
  await pickModel("iPhone 15");
  await until(() => B().frame === "phone" && B().platform === "iPhone 15" && B().viewport?.w === 393 && B().viewport?.h === 852, 8000, "an iPhone 15 at its real size: " + JSON.stringify(B()).slice(0, 220));
  await until(() => c.evaluate(`(() => { const f = [...document.querySelectorAll("figure[data-dev]")].find((x) => x.dataset.dev === "スマホ"); const s = f && f.querySelector(".scr"); return s && s.offsetWidth === 393 && s.offsetHeight === 852 })()`), 5000, "its screen drawn 393×852");
  await pickModel("MacBook Air 13″");
  await until(() => B().frame === "website" && B().platform === "MacBook Air 13″（1440×900） · Chrome" && B().viewport?.w === 1440 && B().chosen?.frame === "website", 8000, "the phone is now a MacBook in Chrome: " + JSON.stringify(B()).slice(0, 220));
  await until(() => c.evaluate(`(() => { const f = [...document.querySelectorAll("figure[data-dev]")].find((x) => x.dataset.dev === "スマホ"); const s = f && f.querySelector(".scr"); return s && s.offsetWidth === 1440 && +f.dataset.fit < 1 && f.getBoundingClientRect().width < 1440 })()`), 5000, "a 1440-wide screen scaled down to fit the stage");
  await until(() => c.evaluate(`[...document.querySelectorAll("figcaption")].some((f) => f.textContent.startsWith("スマホ（MacBook Air 13″（1440×900） · Chrome）"))`), 5000, "the frame's caption shows the model");

  // box and ask: what is inside the box goes to the designer with the words, and with the edits made so far
  await clickEl(`document.querySelector('#edit-bar [data-tool="box"]')`);
  await sleep(300);
  p = await inPage(".foot");
  await c.drag(p.left - 8, p.top - 6, p.right + 8, p.bottom + 6);
  await until(() => c.evaluate(`document.querySelector(".ked-ask .ked-ask-what")?.textContent.includes("おわり")`), 5000, "the ask box naming the paragraph");
  await c.evaluate(`(() => { const f = document.querySelector(".ked-ask"); f.querySelector("input").value = "ここを赤くして"; f.requestSubmit(); return true })()`);
  const asked = await until(() => chats().find((x) => x.input.includes("[舞台で印を付けたところ]")), 10000, "the request with the marked place");
  assert.match(asked.input, /ここを赤くして/);
  assert.match(asked.input, /おわり/, "the marked element's HTML goes with it");
  assert.match(asked.input, /The person changed the stage by hand in edit mode/, "the edits so far go with the person's message");
  assert.match(asked.input, /\[device スマホ\]/, "the device change is among them");
  await until(() => c.evaluate(`document.getElementById("pending").hidden && !document.getElementById("ask").disabled`), 5000, "nothing waiting after the edits went with the message");
  await until(() => c.evaluate(`!document.querySelector(".ked-ask")`), 5000, "the ask box gone after sending");

  // one more edit (arrow up); closing sends nothing: the request box waits until the person sends the edits
  await clickEl(`document.querySelector('#edit-bar [data-tool="move"]')`);
  await sleep(300);
  p = await inPage(".foot");
  await c.click(p.x, p.y);
  await sleep(300);
  await c.key(KEY.Up);
  await until(() => pg().indexOf('class="foot"') < pg().indexOf('class="list"'), 8000, "the paragraph moved up by the arrow key");
  await until(() => c.evaluate(`!document.getElementById("busy") || document.getElementById("busy").hidden`), 10000, "the designer's turn done");
  process.env.FAKE_ASK = JSON.stringify({ question: "送るボタンを上に動かしたので、仕様の順番も変えますか？", options: ["はい", "いいえ"] });
  const before2 = chats().length;
  await clickEl(`document.getElementById("edit-close")`);
  await sleep(1200);
  assert.equal(chats().length, before2, "closing edit mode sends nothing by itself");
  assert.ok(await c.evaluate(`!document.getElementById("pending").hidden && document.getElementById("ask").disabled && document.getElementById("send").disabled && document.getElementById("implement").disabled`), "the request box and Implement wait while an edit is not sent");
  assert.match(await c.evaluate(`document.getElementById("pending").textContent`), /手で直したこと 1 件/, "the bar says how many");
  await c.evaluate(`(() => { const b = document.getElementById("pending"); b.querySelector(".pending-note").value = ""; [...b.querySelectorAll("button")].find((x) => x.textContent === "これまでの編集を送る").click(); return true })()`);
  const told = await until(() => chats().find((x) => /The person changed the stage by hand in edit mode \(1 change, in order\)/.test(x.input)), 10000, "the notice of the hand edit, sent by the press");
  await until(() => c.evaluate(`document.getElementById("pending").hidden`), 8000, "the bar gone after sending");
  delete process.env.FAKE_ASK;
  assert.match(told.input, /動かした/, "the notice says what was done: " + told.input.slice(0, 300));
  assert.ok(await c.evaluate(`document.getElementById("edit-bar").hidden && document.querySelector('#mon-tabs [data-tab="design"]').hidden`), "the bar and the design tab are closed");
  await until(() => c.evaluate(`!!document.querySelector(".msg.ask")`), 10000, "the designer's question in the conversation");
  await clickEl(button(".msg.ask", "はい"));
  await until(() => chats().find((x) => x.input.includes("への答え: はい")), 10000, "the answer sent as the person's message");

  // after closing, presses are played again
  const before = presses();
  p = await inPage(".send");
  await c.click(p.x, p.y);
  await until(() => presses() === before + 1, 10000, "a press after edit mode");
  assert.deepEqual(c.errors.filter((x) => !/favicon/.test(x)), [], "no errors in the page");
} finally {
  delete process.env.FAKE_ASK;
  c.close();
  H.close();
  H.remove();
}

// define_screen keeps the person's choice: another form is refused until the person is asked; leaving the platform
// out keeps it
const w = new World(null, world({ screens: [{ name: "B", device: "スマホ", frame: "website", platform: "Windows・Chrome", chosen: { frame: "website", platform: "Windows・Chrome" }, parts: [] }] }));
const define = HANDS.find((h) => h.name === "define_screen");
const no = define.run({ world: w }, { name: "B", device: "スマホ", frame: "phone", parts: [{ kind: "text", text: "x" }] });
assert.ok(no.isError && /the person chose Windows・Chrome/.test(no.content[0].text), "another form is refused: " + JSON.stringify(no));
const yes = define.run({ world: w }, { name: "B", device: "スマホ", frame: "website", parts: [{ kind: "text", text: "x" }] });
assert.ok(!yes.isError, JSON.stringify(yes));
assert.equal(w.data.screens[0].platform, "Windows・Chrome", "the platform is kept");
assert.equal(w.data.screens[0].chosen.frame, "website", "the choice is kept");
const other = define.run({ world: w }, { name: "C", device: "スマホ", frame: "phone", parts: [{ kind: "text", text: "y" }] });
assert.ok(other.isError, "a new screen of the same device keeps the chosen form too");
assert.ok(HANDS.find((h) => h.name === "ask_person" && h.roles.includes("chat")), "the designer has ask_person");
console.log("mac-edit: ok");
process.exit(0);
