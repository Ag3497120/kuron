// Check (kuron's site): the try site and the sharing site, end to end on this computer. The site is assembled with
// pages/build.mjs and served as GitHub Pages would serve it (/kuron/...); the Worker is the real one (live/server/router.js)
// with a stand-in for D1 and a stand-in model that answers as Haiku 5.5 would, in turns of kuron's hands.
// - The try page is kuron for Mac's own page with its host in the browser: no folder, no Implement, no checks pane.
// - Without a sign-in it shows what the site is and asks for consent before GitHub; after the sign-in (#s=) it opens.
// - A request makes the stage through the designer's hands; a press is played through the event hands; both reach the
//   Worker with role, tools and effort, and the visitor's ledger records them.
// - Writing a stage to share asks for the maker's name; home lists the idea.
// - The sharing site lists the sample stage with its owner and draws it in a sandboxed frame with kuron's face.
// No model is called.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, existsSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, extname, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { chrome } from "./chrome.mjs";

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms, what) => { const t0 = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t0 > ms) throw Error("timed out waiting for " + what); await sleep(200); } };
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".gif": "image/gif" };

// the site, as Pages serves it
const site = mkdtempSync(join(tmpdir(), "kuron-check-site-"));
const pages = createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (!u.pathname.startsWith("/kuron/")) { res.writeHead(404); return res.end(); }
  let f = normalize(join(site, u.pathname.slice("/kuron/".length)));
  if (!f.startsWith(site)) { res.writeHead(403); return res.end(); }
  if (existsSync(f) && statSync(f).isDirectory()) f = join(f, "index.html");
  if (!existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": MIME[extname(f)] || "application/octet-stream" });
  res.end(readFileSync(f));
});
await new Promise((r) => pages.listen(0, "127.0.0.1", r));
const ORIGIN = "http://127.0.0.1:" + pages.address().port;

// the Worker, with a stand-in model: the designer writes a page, its value and a screen, then says so; a press adds one
const { route } = await import(join(root, "live/server/router.js"));
const { makeD1, SCHEMA } = await import(join(root, "live/test/helpers/d1.mjs"));
const { signSession } = await import(join(root, "live/server/session.js"));
const SECRET = "k".repeat(32), DB = makeD1(SCHEMA), calls = [];
const PAGE = `<div style="background:#fff;color:#111;padding:16px"><h1 id="ttl">数える板</h1><p id="cnt">{count}</p><button data-intent="数える">数える</button></div>`;
function standIn(req) {
  calls.push(req);
  const last = req.messages[req.messages.length - 1], after = Array.isArray(last.content) && last.content.some((b) => b.type === "tool_result");
  const use = (name, input, id) => ({ type: "tool_use", id, name, input });
  const usage = { input_tokens: 3000, output_tokens: 300 };
  if (req.output_config.effort === "low") return after ? { stop_reason: "end_turn", content: [{ type: "text", text: "1 になりました" }], usage } : { stop_reason: "tool_use", content: [use("apply", { values: { count: 1 } }, "e1")], usage };
  if (after) return { stop_reason: "end_turn", content: [{ type: "text", text: "数える板を舞台に置きました。" }], usage };
  return { stop_reason: "tool_use", content: [{ type: "thinking", thinking: "", signature: "sig" }, use("write_brief", { name: "数える板", lang: "ja", brief: "押すと 1 増える板。" }, "t0"), use("write_page", { value: "board", html: PAGE }, "t1"), use("apply", { values: { count: 0 } }, "t2"), use("define_screen", { name: "板", device: "スマホ", frame: "phone", parts: [{ kind: "page", value: "board" }] }, "t3")], usage };
}
const env = { SESSION_SECRET: SECRET, LIVE_ORIGIN: ORIGIN, LIVE_PAGE_URL: ORIGIN + "/kuron/live/", TRY_PAGE_URL: ORIGIN + "/kuron/try/", LIVE_START: "2000-01-01T00:00:00Z", LIVE_END: "2999-01-01T00:00:00Z", GITHUB_CLIENT_ID: "cid", DB };
const deps = { now: () => new Date(), fetch: async () => new Response("{}"), waitUntil: () => {}, callModel: async (req) => standIn(req) };
const worker = createServer(async (req, res) => {
  let body = "";
  for await (const ch of req) body += ch;
  const r = await route(new Request("http://api.test" + req.url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body }), env, deps);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((r) => worker.listen(0, "127.0.0.1", r));
const API = "http://127.0.0.1:" + worker.address().port;
execFileSync(process.execPath, [join(root, "pages/build.mjs"), site], { env: { ...process.env, KURON_TRY_API: API }, stdio: "ignore" });

const c = await chrome({ size: "1500,1000" });
try {
  // 0. the site's language: Japanese chosen here (the checks below read Japanese; English and Chinese are checked last)
  await c.open(ORIGIN + "/kuron/", 600);
  await c.evaluate(`localStorage.setItem("kuron.site.lang", "ja"); localStorage.setItem("kuron.lang", "ja")`);
  // 1. no sign-in: what the site is, consent first, then GitHub (back to the try page)
  await c.open(ORIGIN + "/kuron/try/");
  await until(() => c.evaluate(`!!document.getElementById("try-gate")`), 10000, "the way in");
  const gate = await c.evaluate(`document.getElementById("try-gate").textContent`);
  for (const w of ["18 歳以上", "Anthropic とは関係ありません", "人の情報は書かないでください", "Claude Haiku 5.5"]) assert.ok(gate.includes(w), "the way in says: " + w);
  const link = await c.evaluate(`(() => { const a = [...document.querySelectorAll("#try-gate a")].find((x) => /GitHub/.test(x.textContent)); return { href: a.href, off: a.getAttribute("aria-disabled") } })()`);
  assert.equal(link.href, API + "/api/live/login?to=try");
  assert.equal(link.off, "true", "consent comes before the sign-in");
  assert.ok(await c.evaluate(`getComputedStyle(document.getElementById("implement")).display === "none" && getComputedStyle(document.getElementById("monitor")).display === "none" && getComputedStyle(document.getElementById("folder-btn")).display === "none"`), "no Implement, no checks pane, no folder");

  // 2. back from GitHub: the token is kept, the address cleaned, the page opens
  const tok = await signSession({ id: 7, login: "octo", exp: Math.floor(Date.now() / 1000) + 3600 }, SECRET);
  // (another address, so the page loads again: a change of the part after # alone would not)
  await c.open(ORIGIN + "/kuron/try/index.html#s=" + tok, 1500);
  await sleep(800);
  assert.ok(await c.evaluate(`!document.getElementById("try-gate") && location.hash === "" && localStorage.getItem("kuron.try.token") !== null`), "signed in: no gate, the token kept out of the address");

  // 3. a request: the designer makes the stage through kuron's hands
  await c.evaluate(`document.getElementById("ask").value = "押すと数が増える板を作って"; document.getElementById("send").click()`);
  const found = (sel) => `(() => { const walk = (r) => { for (const n of r.querySelectorAll("*")) { if (n.matches(${JSON.stringify(sel)})) return n; if (n.shadowRoot) { const f = walk(n.shadowRoot); if (f) return f; } } return null; }; return walk(document); })()`;
  await until(() => c.evaluate(`!!${found("#ttl")}`), 15000, "the stage the designer made");
  assert.ok(await c.evaluate(`[...document.querySelectorAll(".msg")].some((m) => /数える板を舞台に置きました/.test(m.textContent))`), "the designer's reply");
  const chat = calls.find((x) => x.output_config.effort === "medium");
  assert.equal(chat.model, "claude-haiku-5-5");
  assert.ok(chat.tools.some((t) => t.name === "write_page") && !chat.tools.some((t) => /^delegate_|^parts_|vision/.test(t.name)), "the designer's hands: the stage's own, no jobs, no catalog");
  assert.match(chat.system, /kuron's web version/);
  const second = calls[calls.indexOf(chat) + 1];
  assert.equal(second.messages[1].content[0].type, "thinking", "the model's reply goes back as it came, thinking included");

  // 4. a press: the event model plays it, and the page follows the world
  await c.evaluate(`${found('[data-intent="数える"]')}.click()`);
  await until(() => c.evaluate(`(${found("#cnt")}?.textContent || "").trim() === "1"`), 15000, "the press played");
  assert.ok(calls.some((x) => x.output_config.effort === "low" && x.max_tokens === 4000), "a press went as an event turn");
  const u = await DB.prepare("SELECT calls, spent_micros, reserved_micros FROM try_usage WHERE gh_id = ?1").bind(7).first();
  assert.ok(u.calls >= 4 && u.spent_micros > 0 && u.reserved_micros === 0, "the visitor's ledger: " + JSON.stringify(u));

  // 5. sharing asks for the maker's name; home lists the idea
  await c.evaluate(`document.getElementById("share-btn").click()`);
  await until(() => c.evaluate(`document.getElementById("share-dlg").open`), 5000, "the share dialog");
  await c.evaluate(`document.getElementById("share-by").value = "octo"; document.getElementById("share-go").click()`);
  await until(() => c.evaluate(`/書き出しました: ダウンロード: 数える板\\.kuron\\.json/.test(document.getElementById("toast").textContent)`), 5000, "the file written as a download");
  await c.evaluate(`document.getElementById("home-btn").click()`);
  await until(() => c.evaluate(`[...document.querySelectorAll("#home-grid .idea:not(.idea-new)")].some((n) => /数える板/.test(n.textContent))`), 5000, "the idea on home");
  assert.equal(await c.evaluate(`[...document.querySelectorAll(".idea-other")].map((x) => x.textContent).join("|")`), "共有された舞台を開く…", "no other folders on the web");
  assert.deepEqual(c.errors.filter((x) => !/favicon|Failed to load resource/.test(x)), [], "no errors in the try page");

  // 6. the sharing site: the sample with its owner, drawn in the sandboxed frame by kuron's face
  await c.open(ORIGIN + "/kuron/share/", 1200);
  const card = await until(() => c.evaluate(`document.querySelector("#stages .card")?.textContent`), 5000, "the shared stages");
  assert.match(card, /ひとこと伝言板（見本）/);
  assert.match(card, /アイデア: kuron（見本）/);
  await c.open(ORIGIN + "/kuron/share/view.html?s=hitokoto-board.kuron.json", 1500);
  await until(() => c.evaluate(`document.body.dataset.drawn === "1"`), 10000, "the preview drawn");
  assert.match(await c.evaluate(`document.getElementById("owner").textContent`), /このアイデアは kuron（見本） のものです/);
  assert.equal(await c.evaluate(`document.getElementById("preview").getAttribute("sandbox")`), "allow-scripts", "the preview has no origin of its own");
  await c.open(ORIGIN + "/kuron/", 800);
  assert.ok(await c.evaluate(`!!document.querySelector('a[href="try/"]') && !!document.querySelector('a[href="share/"]')`), "the top page leads to both");

  // 7. English and Chinese: the switch at the top changes the page's words and is remembered; the try page's way in follows
  assert.equal(await c.evaluate(`document.querySelector("h1").textContent`), "机上の空論を、まず舞台に。");
  await c.evaluate(`document.querySelector('[data-lang="en"]').click()`);
  assert.equal(await c.evaluate(`document.querySelector("h1").textContent`), "Try your idea as a working system first.");
  assert.equal(await c.evaluate(`document.documentElement.lang`), "en");
  await c.evaluate(`document.querySelector('[data-lang="zh"]').click()`);
  assert.equal(await c.evaluate(`document.querySelector("h1").textContent`), "先把空想放上舞台。");
  assert.equal(await c.evaluate(`localStorage.getItem("kuron.site.lang") + "/" + localStorage.getItem("kuron.lang")`), "zh/en", "Chinese for the site, English for the app's own page");
  await c.open(ORIGIN + "/kuron/share/", 1200);
  assert.match(await until(() => c.evaluate(`document.querySelector("#stages .card")?.textContent`), 5000, "the cards in Chinese"), /想法：kuron（見本）/);
  await c.evaluate(`localStorage.setItem("kuron.site.lang", "en"); localStorage.setItem("kuron.lang", "en"); localStorage.removeItem("kuron.try.token")`);
  await c.open(ORIGIN + "/kuron/try/index.html?en=1", 1500);
  await until(() => c.evaluate(`!!document.getElementById("try-gate")`), 10000, "the way in, in English");
  const en = await c.evaluate(`document.getElementById("try-gate").textContent`);
  for (const w of ["aged 18 or over", "not affiliated with Anthropic", "Sign in with GitHub to start"]) assert.ok(en.includes(w), "the way in in English says: " + w);
  assert.equal(await c.evaluate(`document.getElementById("send").textContent.trim()`), "Send", "the app's own page in English");
  assert.deepEqual(c.errors.filter((x) => !/favicon|Failed to load resource/.test(x)), [], "no errors on the site");
  console.log("try-site: ok");
} finally {
  c.close();
  pages.close();
  worker.close();
  rmSync(site, { recursive: true, force: true });
}
process.exit(0);
