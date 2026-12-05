// Check (kuron for Mac): the home (机上の空論) lists the ideas shaped so far, opens one, starts a new one; the logo goes
// home from a conversation; a press outside the settings closes them; the settings say how kuron reaches its models
// (Claude, Ollama, d1-3B); a press read by the playing model leaves the pages' HTML out of what it reads. In Chrome
// against the Mac host in this process; claude is a stand-in. No model is called.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { chrome } from "./chrome.mjs";
import { macHost, sleep, until, world } from "./mac-setup.mjs";

const page = `<div class="wrap"><p>MARK-OF-THE-PAGE ${"x".repeat(600)}</p><button data-intent="押す">押す</button></div>`;
const H = await macHost(world({ name: "ちかく伝言板", brief: "近くの人に届く伝言板。", values: { pg: page }, screens: [{ name: "A", device: "端末", frame: "website", parts: [{ kind: "page", value: "pg" }] }] }), { FAKE_MS: "150" });
const c = await chrome({ size: "1500,1000" });
const convs = () => readdirSync(join(process.env.KURON_APP_DIR, "ws", readdirSync(join(process.env.KURON_APP_DIR, "ws"))[0], "conversations")).length;
try {
  await c.open(H.host.url);
  await until(() => c.evaluate(`!!document.getElementById("home-btn")`), 15000, "the page");
  // a first message, so the conversation is an idea of its own
  await H.say("伝言板を作りたい");
  await until(() => H.calls().some((x) => x.role === "chat"), 10000, "the first turn");
  await sleep(500);

  // the playing model reads the stage without the page's own HTML
  await H.press({ intent: "押す", screen: "A", inputs: {} });
  const ev = await until(() => H.calls().find((x) => x.role === "event"), 10000, "a press");
  assert.ok(!ev.input.includes("MARK-OF-THE-PAGE"), "the page's HTML is left out of the press");
  assert.match(ev.input, /a page or drawing of \d+ characters, not shown/, "and said to be there, with its size");

  // home: the logo goes there; the idea is a card; it opens again
  await c.evaluate(`location.reload()`);
  await sleep(1500);
  await c.evaluate(`document.getElementById("home-btn").click()`);
  await until(() => c.evaluate(`!document.getElementById("home").hidden && document.getElementById("panes").hidden`), 5000, "the home instead of the conversation");
  assert.equal(await c.evaluate(`document.querySelector(".home-title h1").textContent`), "机上の空論");
  const cards = await until(() => c.evaluate(`[...document.querySelectorAll("#home-grid .idea:not(.idea-new)")].map((x) => x.textContent)`), 5000, "the idea cards");
  assert.equal(cards.length, 1, "one idea: " + JSON.stringify(cards));
  assert.match(cards[0], /ちかく伝言板/, "the card names the stage");
  assert.match(cards[0], /形にした/, "shaped on the stage, not built");
  assert.match(cards[0], /いま開いている/, "the one open now");
  await c.evaluate(`[...document.querySelectorAll("#home-filter .tab")].find((b) => b.dataset.f === "built").click()`);
  assert.equal(await c.evaluate(`document.querySelectorAll("#home-grid .idea:not(.idea-new)").length`), 0, "nothing built yet");
  await c.evaluate(`[...document.querySelectorAll("#home-filter .tab")].find((b) => b.dataset.f === "all").click()`);
  await c.evaluate(`document.querySelector("#home-grid .idea:not(.idea-new)").click()`);
  await until(() => c.evaluate(`document.getElementById("home").hidden && !document.getElementById("panes").hidden`), 5000, "back in the conversation");
  // a new idea from home: a new conversation, and the conversation view
  const before = convs();
  await c.evaluate(`document.getElementById("home-btn").click()`);
  await until(() => c.evaluate(`!document.getElementById("home").hidden`), 5000, "home again");
  await c.evaluate(`document.querySelector(".idea-new-main").click()`);
  await until(() => convs() === before + 1 && c.evaluate(`document.getElementById("home").hidden`), 5000, "a new conversation");

  // the settings: つなぐ shows three ways, and a press outside closes them
  await c.evaluate(`document.getElementById("settings-btn").click()`);
  await until(() => c.evaluate(`document.getElementById("settings").open`), 3000, "the settings");
  const rows = await until(() => c.evaluate(`(() => { const r = [...document.querySelectorAll("#connect-rows .connect-row b")].map((b) => b.textContent); return r.length === 3 && r })()`), 10000, "three ways to reach models");
  assert.deepEqual(rows, ["Claude（サブスク）", "Ollama（この Mac のモデル）", "高速モード（d1-3B）"]);
  await c.click(8, 8);
  await until(() => c.evaluate(`!document.getElementById("settings").open`), 3000, "closed by a press outside");
  await c.evaluate(`document.getElementById("settings-btn").click()`);
  await until(() => c.evaluate(`document.getElementById("settings").open`), 3000, "the settings again");
  const inside = await c.evaluate(`(() => { const b = document.querySelector("#settings h2").getBoundingClientRect(); return { x: b.left + 4, y: b.top + 4 } })()`);
  await c.click(inside.x, inside.y);
  await sleep(300);
  assert.ok(await c.evaluate(`document.getElementById("settings").open`), "a press inside does not close them");
  assert.deepEqual(c.errors.filter((x) => !/favicon/.test(x)), [], "no errors in the page");
  console.log("mac-home: ok");
} finally {
  c.close();
  H.close();
  H.remove();
}
process.exit(0);
