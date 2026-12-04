import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { describePage, ticketPrompt, checkCode, buildDoc, buildApp, countLines } from "../page/assemble.js";

globalThis.DOMParser = new JSDOM("").window.DOMParser;

const PAGE = `<!doctype html><html><head><style>#go{color:red}</style></head><body>
<h1>Tip  splitter</h1>
<input id="bill" type="number" value="0" placeholder="Bill">
<input id="name">
<select id="tip"><option>10%</option><option> 15% </option></select>
<textarea id="notes" placeholder="Notes"></textarea>
<button id="go">Split
   it</button>
<output id="each">0.00</output>
<div id="list"></div>
<div id="wrap"><span id="inner">x</span></div>
</body></html>`;

test("the page as a short list of the elements the code can reach", () => {
  assert.equal(describePage(PAGE), [
    '#bill <input type=number value="0" placeholder="Bill">',
    "#name <input type=text>",
    '#tip <select> "10%, 15%"',
    '#notes <textarea placeholder="Notes">',
    '#go <button> "Split it"',
    '#each <output> "0.00"',
    "#list <div>",
    '#wrap <div> "x"',
    '#inner <span> "x"',
  ].join("\n"));
});

test("long text is cut at 40 characters, and at most 40 elements are listed", () => {
  assert.equal(describePage(`<p id="p">${"a".repeat(60)}</p>`), `#p <p> "${"a".repeat(40)}"`);
  const many = Array.from({ length: 50 }, (_, i) => `<i id="e${i}"></i>`).join("");
  const lines = describePage(`<body>${many}</body>`).split("\n");
  assert.equal(lines.length, 40);
  assert.equal(lines[39], "#e39 <i>");
  assert.equal(describePage("<p>no ids</p>"), "(no elements with an id)");
});

const TICKET = { name: "splitBill", params: ["bill", "people"], spec: "Returns bill divided by people, rounded to cents. People below 1 count as 1.", checks: ["eq(splitBill(10, 4), 2.5)", "eq(splitBill(9, 0), 9)"] };

test("the prompt for a first attempt", () => {
  const p = ticketPrompt({ ticket: TICKET, earlier: [], pageSummary: "#each <output>" });
  assert.equal(p, [
    "Page elements:",
    "#each <output>",
    "",
    "Earlier functions you can call:",
    "none",
    "",
    "Write: function splitBill(bill, people)",
    "What it does:",
    "Returns bill divided by people, rounded to cents. People below 1 count as 1.",
    "",
    "Checks it must pass:",
    "1. eq(splitBill(10, 4), 2.5)",
    "2. eq(splitBill(9, 0), 9)",
  ].join("\n"));
});

test("the prompt lists earlier functions by their first sentence, and a retry shows the failure", () => {
  const earlier = [
    { name: "clamp", params: ["n", "lo", "hi"], spec: "Returns n limited to lo..hi. Used everywhere." },
    { name: "fmt", params: ["x"], spec: "金額を文字列にする。小数は 2 桁。" },
    { name: "noStop", params: [], spec: "x".repeat(200) },
  ];
  const p = ticketPrompt({ ticket: TICKET, earlier, pageSummary: "(no elements with an id)", failure: { message: "expected 9, got Infinity", code: "function splitBill(bill, people) { return bill / people; }" } });
  assert.ok(p.includes("Earlier functions you can call:\n- clamp(n, lo, hi): Returns n limited to lo..hi.\n- fmt(x): 金額を文字列にする。\n- noStop(): " + "x".repeat(160) + "\n\nWrite: function splitBill(bill, people)"), p);
  assert.ok(p.endsWith("2. eq(splitBill(9, 0), 9)\n\nYour last answer failed: expected 9, got Infinity\nYour last answer was:\nfunction splitBill(bill, people) { return bill / people; }\nWrite the function again, fixed."), p);
});

test("code checks before anything runs", () => {
  assert.equal(checkCode("function splitBill(bill, people) { return bill / people; }", "splitBill"), null);
  assert.equal(checkCode("function   splitBill (a,b){return a}", "splitBill"), null);
  assert.equal(checkCode("function $money(x) { return x; }", "$money"), null);
  assert.match(checkCode("", "f"), /empty/);
  assert.match(checkCode(undefined, "f"), /empty/);
  assert.match(checkCode("const f = (x) => x;", "f"), /function f\(/);
  assert.match(checkCode("function g(x) { return x; }", "f"), /function f\(/);
  assert.match(checkCode("function money(x) { return x; }", "$money"), /function \$money\(/);
  assert.match(checkCode("function f(x) { return x; ", "f"), /does not parse/);
  assert.match(checkCode("import x from 'y';\nfunction f() {}", "f"), /import or export/);
  assert.match(checkCode("export function f() {}", "f"), /import or export/);
});

test("checking code never runs it", () => {
  globalThis.__ran = false;
  assert.equal(checkCode("function f() {}\nglobalThis.__ran = true;", "f"), null);
  assert.equal(globalThis.__ran, false);
});

test("the document gets one script element per piece, before the end of the body", () => {
  const doc = buildDoc({ page: "<html><body><p id=a>x</p></BODY></html>", scripts: ["function a() { return '</script>'; }", "function b() {}"] });
  assert.equal(doc, "<html><body><p id=a>x</p><script>\nfunction a() { return '<\\/script>'; }\n</script>\n<script>\nfunction b() {}\n</script></BODY></html>");
  assert.equal(buildDoc({ page: "<p>no body</p>", scripts: ["x()"] }), "<p>no body</p><script>\nx()\n</script>");
});

test("the finished app calls start once", () => {
  const doc = buildApp({ page: "<body></body>", functions: ["function start() {}"], start: "start" });
  assert.equal(doc, "<body><script>\nfunction start() {}\n</script>\n<script>\ntry { start(); } catch (e) { console.error(e); }\n</script></body>");
});

test("lines of code", () => {
  assert.equal(countLines("a\n\n  \nb\nc"), 3);
  assert.equal(countLines(""), 0);
});
