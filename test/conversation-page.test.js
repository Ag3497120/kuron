// The conversation as it is drawn, and what the page says before and beside a press (jsdom, no model).
import nodeTest from "node:test";
import assert from "node:assert/strict";
import { page } from "./fixtures/page.mjs";
import { sleep, until } from "./fixtures/host.mjs";

// (what the last press set off reads the state once more, before the page is taken away)
const test = (name, run) => nodeTest(name, async (t) => { await run(t); await sleep(80) });

const OPUS = "claude-opus-5-6";
const conv = (more) => ({ id: "c1", title: "t", usage: {}, busy: false, queue: [], stages: [], reads: [], basis: null, messages: [], ...more });
const world = { data: { name: "棚", brief: "", values: {}, collections: {}, screens: [{ name: "S", device: "Mac", frame: "desktop", parts: [{ kind: "text", text: "x" }] }], timers: [], checks: [], moves: {}, probes: [{ name: "足し算", presses: [{ intent: "a" }] }] }, view: { values: {}, collections: {}, screens: [] } };
const host = (S, answers = {}) => async (path, body) => {
  for (const [k, v] of Object.entries(answers)) if (path.startsWith("/api/app/" + k)) { const r = typeof v === "function" ? v(body, path) : v; return Response.json(r, { status: r.error ? 400 : 200 }) }
  if (path === "/api/app/connections") return Response.json({ claude: { found: true, signedIn: true, version: "2" }, modules: [] });
  return Response.json(path === "/api/app/state" ? { settings: { cloudModel: OPUS, localModel: OPUS, recent: [] }, folder: { path: "/f", name: "f" }, conversations: [{ id: "c1", title: "t" }], conversation: conv(S.c), playing: [], world: S.world || null, scene: null, jobs: S.jobs || [], checks: S.checks || {}, checksTrouble: S.trouble || null, vision: null, decider: S.decider } : {});
};
const posts = (P, path) => P.calls.filter((c) => c.path === "/api/app/" + path && c.body).map((c) => c.body);
const press = (P, words, within = "body") => { const b = [...P.$(within).querySelectorAll("button")].find((x) => x.textContent.includes(words)); assert.ok(b, words); b.click(); return b };

test("tables, lists, headings, code and figures are drawn; nothing a model writes runs or loads", async (t) => {
  const text = [
    "## 比較", "", "| 名前 | 値段 |", "|---|---:|", "| `a|b` | **10** |", "| 2 | \\| |", "", "1. 一つ", "   - 中", "2. 二つ", "", "> 引用", "",
    "```js", "const a = 1; // **そのまま**", "```", "", "┌──┐", "│箱│", "└──┘", "",
    "```svg", '<svg viewBox="0 0 9 9"><title>図</title><script>alert(1)</script></svg>', "```", "",
    '<img src=x onerror="alert(1)"> [悪い](javascript:alert(1)) [良い](https://example.com/a)', "", "a | b と書いただけの行", "--- と続く行"].join("\n");
  const P = await page(t, host({ c: { messages: [{ role: "user", text: "見せて" }, { role: "assistant", text }] } })), b = P.$("#messages .msg.assistant .msg-body");
  assert.equal(b.querySelector(".md-h2").textContent, "比較");
  assert.deepEqual([...b.querySelectorAll("table tr")].map((r) => [...r.children].map((c) => c.textContent)), [["名前", "値段"], ["a|b", "10"], ["2", "|"]]);
  assert.ok(b.querySelector("td.to-right b"));
  assert.deepEqual([...b.querySelectorAll("ol > li")].map((l) => l.firstChild.textContent), ["一つ", "二つ"]);
  assert.equal(b.querySelector("ol ul li").textContent, "中");
  assert.equal(b.querySelector("blockquote").textContent, "引用");
  const pre = [...b.querySelectorAll("pre")].map((x) => x.textContent);
  assert.deepEqual(pre, ["const a = 1; // **そのまま**", "┌──┐\n│箱│\n└──┘"]);
  assert.deepEqual([...b.querySelectorAll(".wide")].map((x) => x.textContent).slice(-1), ["箱"], "a full-width character keeps two columns");
  const img = b.querySelector("img.md-svg");
  assert.ok(img.src.startsWith("data:image/svg+xml") && img.alt === "図", "a picture, where no script runs");
  assert.equal(b.querySelectorAll("script, svg, img:not(.md-svg)").length, 0);
  assert.deepEqual([...b.querySelectorAll("a")].map((a) => a.getAttribute("href")), ["https://example.com/a"]);
  assert.match(b.textContent, /<img src=x onerror=/);
  assert.match(b.textContent, /a \| b と書いただけの行/);
  press(P, "大きく見る", "#messages");
  assert.ok(P.$("#larger").open && P.$("#larger-body table"));
});

test("what putting the stage back changes is said first, and saying no moves nothing", async (t) => {
  const S = { world, c: { stages: ["s1"], messages: [{ role: "user", text: "a", stage: "s1" }, { role: "assistant", text: "b" }] } };
  const P = await page(t, host(S, { "rewind/look": { changes: [{ what: "screen", name: "棚<b>", how: "gone" }, { what: "rows", name: "本", how: "changed", from: 3, to: 1 }] } }));
  P.$(".stage-back").click();
  await until(() => P.$("#before").open, "the question");
  assert.deepEqual([...P.window.document.querySelectorAll("#before-body li")].map((x) => x.textContent), ["画面 棚<b> 消えます", "一覧 本 3 件 → 1 件"]);
  P.$("#before-cancel").click();
  await until(() => !P.$("#before").open, "it to close");
  assert.deepEqual(posts(P, "rewind"), []);
});

test("asking again after a failure says what leaves the stage; when nothing does, it just asks", async (t) => {
  let changes = [{ what: "screen", name: "S", how: "gone" }];
  const S = { world, c: { stages: ["s1"], messages: [{ role: "user", text: "a", stage: "s1" }, { role: "assistant", text: "", tools: [], error: "止めました" }] } };
  const P = await page(t, host(S, { "rewind/look": () => ({ changes }) }));
  press(P, "やり直す", "#messages");
  await until(() => P.$("#before").open, "the question");
  P.$("#before-cancel").click();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(posts(P, "retry"), []);
  changes = [];
  press(P, "やり直す", "#messages");
  await until(() => posts(P, "retry").length, "the press");
  assert.deepEqual(posts(P, "retry"), [{ mode: "again" }]);
});

test("a spec is written only after its place and its contents were said", async (t) => {
  const S = { world, c: { messages: [{ role: "user", text: "a" }] } };
  const P = await page(t, host(S, { "spec/look": { path: "/Users/x/Downloads/棚 spec", screens: 1, rules: 2, rows: 3, said: 1 }, "spec/export": { path: "/Users/x/Downloads/棚 spec", pages: 0 } }));
  P.$("#spec-btn").click();
  await until(() => P.$("#before").open, "the question");
  assert.match(P.$("#before-body").textContent, /棚 spec/);
  assert.match(P.$("#before-body").textContent, /画面 1・決まり 2・一覧の行 3・あなたの発言 1 件/);
  assert.equal(P.calls.filter((c) => c.path === "/api/app/spec/export").length, 0);
  P.$("#before-go").click();
  await until(() => P.calls.some((c) => c.path === "/api/app/spec/export"), "the writing");
});

test("the dollars say what they are: list price, whose replies, and what is not in them", async (t) => {
  const usage = { in: 1200, out: 300, cacheRead: 0, cacheWrite: 0, cost: 1.5 };
  const P = await page(t, host({ c: { usage, messages: [{ role: "assistant", text: "a", usage, at: "2026-12-28T04:00:00Z" }] } }));
  assert.match(P.$("#cloud-usage").title, /請求額ではありません/);
  P.$("#cloud-usage").click();
  assert.ok(P.$("#use").open);
  assert.match(P.$("#use").textContent, /\$1\.50/);
  assert.match(P.$("#use").textContent, /請求額ではありません。サブスク/);
  assert.match(P.$("#use").textContent, /入っていないもの/);
});

test("before 'implement': what becomes the basis, what the AI added by itself, what was never pressed, and how it is checked", async (t) => {
  const look = { counts: { screens: 2, presses: 5, rules: 3, tables: 1 }, added: [{ what: "期限の色", why: "分かりやすさ" }], unsourced: [], untried: ["消す"], missing: [], checks: {} };
  const P = await page(t, host({ world, c: { messages: [{ role: "user", text: "a" }] } }, { "implement/look": look }));
  P.$("#implement").click();
  await until(() => /基準になるもの/.test(P.$("#implement-look").textContent), "what it rests on");
  const said = P.$("#implement-look").textContent;
  assert.match(said, /画面 2・押せる操作 5・決まり 3・確かめの表 1/);
  assert.match(said, /AI が自分で足したもの 1 件.*期限の色 — 分かりやすさ/);
  assert.match(said, /一度も押していない操作 1 件.*消す/);
  assert.match(said, /まだ許可されていません/);
});

test("a proposed check is shown as the very command, can be corrected, and goes nowhere without the press", async (t) => {
  const S = { c: { messages: [{ role: "ask", at: "T1", text: "test があります", options: [], check: { name: "単体", run: "npm test", timeoutSec: 300 } }] } };
  const P = await page(t, host(S)), run = P.$(".check-run");
  assert.equal(run.value, "npm test");
  assert.equal(posts(P, "checks/answer").length, 0);
  run.value = "npm run test:unit";
  press(P, "このコマンドを許可する", "#messages");
  await until(() => posts(P, "checks/answer").length, "the press");
  assert.deepEqual(posts(P, "checks/answer"), [{ at: "T1", allow: true, run: "npm run test:unit" }]);
});

test("a place outside that was refused can be added with a press, and what was added can be taken away", async (t) => {
  const S = { c: { reads: ["/other/docs"], messages: [{ role: "assistant", text: "読めません", outside: ["/other/plan.md"] }] } }, P = await page(t, host(S));
  assert.match(P.$("#messages .outside").textContent, /断りました.*\/other\/plan\.md/);
  press(P, "読めるようにする", "#messages");
  await until(() => posts(P, "reads").length, "the press");
  assert.deepEqual(posts(P, "reads")[0], { add: "/other/plan.md" });
  assert.equal(P.$("#reads").hidden, false);
  assert.match(P.$("#reads").textContent, /docs/);
  P.$("#reads button").click();
  await until(() => posts(P, "reads").length === 2, "the press");
  assert.deepEqual(posts(P, "reads")[1], { remove: "/other/docs" });
});

test("the jobs say what they were built from; those from an earlier stage stand apart, and 'passed' says what it means", async (t) => {
  const job = (id, created) => ({ id, state: "passed", goal: id, created, revision: 1, attempt: "1/3", check: "unit" });
  const S = { world, jobs: [job("new", "2026-12-28T02:00:00Z"), job("old", "2026-12-27T02:00:00Z")], c: { basis: { at: "2026-12-28T01:00:00Z", screens: 1, presses: 1, rules: 0, tables: 1, changed: true } } };
  const P = await page(t, host(S, { "tables/play": { tables: [{ name: "足し算", presses: 1, state: "broken", problem: "n は 2 のはずが 3" }] }, "job?": { status: { ...S.jobs[0] }, events: [], revisions: [{ revision: 1 }], files: ["a.mjs", "out/index.html"] }, "job/log": { check: "unit", run: "npm test", revision: 1, attempt: 1, exit: 0, cut: 0, text: "ok 1 - a" } }));
  assert.match(P.$("#basis").textContent, /画面 1・決まり 0・確かめの表 1/);
  assert.match(P.$("#basis").textContent, /この基準から変わっています/);
  assert.match(P.$("#basis").textContent, /見た目の違い.*までは確かめていません/);
  assert.deepEqual([...P.window.document.querySelectorAll("#jobs > .job .job-goal")].map((x) => x.textContent), ["new"]);
  assert.match(P.$(".jobs-old").textContent, /前の基準の分 1 件.*old/);
  press(P, "もう一度流す", "#tables");
  await until(() => /食い違った/.test(P.$("#tables").textContent), "the tables");
  assert.match(P.$("#tables").textContent, /n は 2 のはずが 3/);
  await until(() => P.$("#job-detail .jd-title"), "the job");
  press(P, "確かめの出力", "#job-detail");
  await until(() => P.$("#diff").open, "what it printed");
  assert.match(P.$("#diff-body").textContent, /\$ npm test\n（版 1・1 回目・終了コード 0）ok 1 - a/);
  press(P, "index.html をブラウザで開く", "#job-detail");
  await until(() => posts(P, "job/open").length, "the press");
  assert.deepEqual(posts(P, "job/open"), [{ id: "new", path: "out/index.html" }]);
});

test("the right column folds away, says what waits there, and stays folded when the app is opened again", async (t) => {
  const S = { world, jobs: [{ id: "j", state: "needs-cloud", goal: "g", created: "2026-12-28T02:00:00Z", revision: 1, attempt: "1/3", check: "unit" }] };
  let P = await page(t, host(S));
  assert.deepEqual([P.$("#monitor").hidden, P.$("#monitor-open").hidden], [false, true]);
  P.$("#monitor-fold").click();
  assert.deepEqual([P.$("#monitor").hidden, P.$("#monitor-open").hidden, P.$("#monitor-badge").textContent, P.window.localStorage.getItem("kuron.fold")], [true, false, "1", "1"]);
  P.$("#monitor-open").click();
  assert.deepEqual([P.$("#monitor").hidden, P.$("#monitor-badge").hidden, P.window.localStorage.getItem("kuron.fold")], [false, false, "0"]);
});

test("a check's fields say what is wrong beside them; one is removed after a question; a broken file is said", async (t) => {
  const S = { checks: { 単体: { run: "npm test", timeoutSec: 300 } } };
  let P = await page(t, host(S, { checks: (b) => (b.remove ? { checks: {} } : { error: "名前は、文字か数字で始まる" }) }));
  await P.open();
  const f = P.$("#check-form").elements;
  f.cname.value = "-"; f.crun.value = "true";
  P.$("#check-form").dispatchEvent(new P.window.Event("submit", { cancelable: true, bubbles: true }));
  await until(() => /名前は/.test(P.$("#check-said").textContent), "what was wrong");
  press(P, "消す", "#checks");
  await until(() => P.$("#before").open, "the question");
  assert.match(P.$("#before-body").textContent, /単体.*npm test/);
  P.$("#before-go").click();
  await until(() => posts(P, "checks").some((b) => b.remove === "単体"), "the press");
  P = await page(t, host({ trouble: "Unexpected end of JSON input" }));
  await P.open();
  assert.match(P.$("#checks").textContent + P.$("#check-said").textContent, /checks\.json を読めません/);
});

test("in English nothing of all this is left in Japanese", async (t) => {
  const usage = { in: 1200, out: 300, cost: 1.5 }, job = { id: "new", state: "passed", goal: "g", created: "2026-12-28T02:00:00Z", revision: 1, attempt: "1/3", check: "unit" };
  const S = { world: { ...world, data: { ...world.data, name: "Shelf", probes: [{ name: "add", presses: [] }] } }, jobs: [job, { ...job, id: "o", created: "2026-12-26T00:00:00Z" }], checks: { unit: { run: "npm test", timeoutSec: 300 } }, c: { usage, reads: ["/other/docs"], stages: ["s1"], basis: { at: "2026-12-28T01:00:00Z", screens: 1, presses: 1, rules: 0, tables: 1, changed: true },
    messages: [{ role: "user", text: "a", stage: "s1" }, { role: "assistant", text: "|a|b|\n|-|-|\n|1|2|", outside: ["/x"], usage, at: "2026-12-28T04:00:00Z", notes: ["安全の判定で止まり、claude-fable-5-2 から claude-opus-5-6 に切り替わって続けました（分類: cyber）", "会話が長くなり、Claude Code が前の部分を要約しました（150000 トークンの所で）。細かい決まりは、舞台とブリーフに残っている物が頼りです"] }, { role: "ask", at: "T", text: "why", options: [], check: { name: "e2e", run: "x" } }] } };
  const P = await page(t, host(S, { "rewind/look": { changes: [{ what: "screen", name: "S", how: "gone" }, { what: "rows", name: "r", how: "changed", from: 3, to: 1 }, { what: "brief", name: "", how: "changed" }] }, "implement/look": { counts: { screens: 2, presses: 5, rules: 3, tables: 1 }, added: ["x"], unsourced: ["x"], untried: ["x"], missing: ["x"], checks: {} }, "spec/look": { path: "/d", screens: 1, rules: 2, rows: 3, said: 1 }, "tables/play": { tables: [{ name: "add", presses: 1, state: "holds" }] },
    "job?": { status: job, events: [], revisions: [{ revision: 1 }], files: ["index.html"] }, "job/log": { check: "unit", run: "npm test", revision: 1, attempt: 1, exit: 0, cut: 5, text: "" } }), { lang: "en" });
  const seen = [], look = (sel) => {
    for (const root of P.window.document.querySelectorAll(sel)) {
      for (const e of [root, ...root.querySelectorAll("*")]) for (const a of ["title", "placeholder", "aria-label"]) if (/[\u3040-\u30ff\u3400-\u9fff]/.test(e.getAttribute(a) || "")) seen.push(e.getAttribute(a));
      const w = P.window.document.createTreeWalker(root, P.window.NodeFilter.SHOW_TEXT);
      for (let n; (n = w.nextNode()); ) if (/[\u3040-\u30ff\u3400-\u9fff]/.test(n.nodeValue)) seen.push(n.nodeValue.trim());
    }
  };
  const wait = () => new Promise((r) => setTimeout(r, 30));
  await until(() => P.$("#job-detail .jd-title"), "the job");
  press(P, "Play again", "#tables"); await wait();
  look("#messages"); look("#composer"); look("#monitor"); look(".stage-head");
  P.$(".stage-back").click(); await wait(); look("#before"); P.$("#before-cancel").click(); await wait();
  P.$("#spec-btn").click(); await wait(); look("#before"); P.$("#before-cancel").click(); await wait();
  P.$("#implement").click(); await wait(); look("#implement-dlg");
  P.$("#cloud-usage").click(); await wait(); look("#use"); look("#cloud-usage");
  press(P, "Check output", "#job-detail"); await wait(); look("#diff");
  await P.open(); await wait(); look("#checks"); look("#check-form");
  assert.deepEqual([...new Set(seen)], []);
});
