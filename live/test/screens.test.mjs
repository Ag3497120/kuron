import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { show, showError, count, showTickets, showDone } from "../page/screens.js";
import { statusText, statsText, costText, fileName } from "../page/flow.js";

// The real page in jsdom; screens.js only changes what it shows.
const HTML = readFileSync(new URL("../page/index.html", import.meta.url), "utf8");
function page() {
  const doc = new JSDOM(HTML).window.document;
  return {
    doc,
    $: (id) => doc.getElementById(id),
    visible: () => [...doc.querySelectorAll(".panel")].filter((p) => !p.hidden).map((p) => p.id),
    errors: () => [...doc.querySelectorAll("#p-error [data-error]")].filter((p) => !p.hidden).map((p) => p.getAttribute("data-error")),
  };
}
const DESIGN = {
  title: "Tip <b>splitter</b>",
  summary: "Splits a bill.",
  page: "<!doctype html><html><body></body></html>",
  tickets: [
    { name: "split", params: ["bill", "people"], spec: "Returns bill / people.", checks: ["eq(split(10, 4), 2.5)"] },
    { name: "start", params: [], spec: "Wires the page.", checks: ["start()"] },
  ],
  start: "start",
};
const COST = { inputTokens: 1000, outputTokens: 5000, micros: 52000 };

test("show turns on exactly one panel", () => {
  const p = page();
  show(p.doc, "compose");
  assert.deepEqual(p.visible(), ["p-compose"]);
  show(p.doc, "error");
  assert.deepEqual(p.visible(), ["p-error"]);
  show(p.doc, "nothing-like-this");
  assert.deepEqual(p.visible(), []);
});

test("showError picks the paragraph by its code, with the detail and the retry button", () => {
  const p = page();
  showError(p.doc, "upstream", "", true);
  assert.deepEqual(p.visible(), ["p-error"]);
  assert.deepEqual(p.errors(), ["upstream"]);
  assert.equal(p.$("retry").hidden, false);
  assert.equal(p.$("error-detail").hidden, true);
  assert.equal(p.$("error-detail").textContent, "");

  showError(p.doc, "bad-json");
  assert.deepEqual(p.errors(), ["stopped empty bad-json bad-design"]);
  assert.equal(p.$("retry").hidden, true);

  showError(p.doc, "never-heard-of-it", "boom <i>x</i>");
  assert.deepEqual(p.errors(), ["other"]);
  assert.equal(p.$("error-detail").hidden, false);
  assert.equal(p.$("error-detail").textContent, "boom <i>x</i>");
  assert.equal(p.$("error-detail").children.length, 0);

  showError(p.doc, "used");
  assert.deepEqual(p.errors(), ["used"]);
  assert.equal(p.$("error-detail").hidden, true);
  assert.equal(p.$("error-detail").textContent, "");
});

test("count shows how long the idea is", () => {
  const p = page();
  p.$("idea").value = "hello";
  count(p.doc);
  assert.equal(p.$("idea-count").textContent, "5 / 400");
  p.$("idea").value = "";
  count(p.doc);
  assert.equal(p.$("idea-count").textContent, "0 / 400");
});

test("showTickets lists the tickets and returns what updates them from the build's events", () => {
  const p = page();
  const on = showTickets(p.doc, DESIGN);
  assert.equal(typeof on, "function");
  assert.deepEqual(p.visible(), ["p-building"]);
  assert.equal(p.$("b-title").textContent, "Tip <b>splitter</b>");
  assert.equal(p.$("b-title").children.length, 0);
  assert.equal(p.$("b-summary").textContent, "Splits a bill.");
  const items = () => [...p.$("tickets").children].map((li) => [li.tagName, li.textContent]);
  assert.deepEqual(items(), [["LI", "split — waiting"], ["LI", "start — waiting"]]);
  const a = { type: "attempt", ticket: "split", attempt: 1 };
  on(a);
  assert.deepEqual(items(), [["LI", "split — " + statusText(a)], ["LI", "start — waiting"]]);
  const passed = { type: "passed", ticket: "start", attempt: 2, lines: 3 };
  on(passed);
  assert.equal(items()[1][1], "start — passed on try 2 · 3 lines");
  on({ type: "attempt", ticket: "not-a-ticket", attempt: 1 });
  assert.equal(items().length, 2);

  showTickets(p.doc, { ...DESIGN, tickets: [DESIGN.tickets[1]] });
  assert.deepEqual(items(), [["LI", "start — waiting"]]);
});

test("showDone fills in the finished screen", () => {
  const p = page();
  const functions = ["function split() { return 1; }", "function start() { return 1; }"];
  const result = { functions, passed: ["split", "start"], skipped: [], startPassed: true, lines: 2 };
  showDone(p.doc, { design: DESIGN, cost: COST, result, html: "<p>the app</p>", url: "blob:kuron/7" });
  assert.deepEqual(p.visible(), ["p-done"]);
  assert.equal(p.$("d-title").textContent, "Tip <b>splitter</b>");
  assert.equal(p.$("d-title").children.length, 0);
  assert.equal(p.$("stats").textContent, statsText(result, DESIGN));
  assert.equal(p.$("cost").textContent, costText(COST));
  assert.equal(p.$("start-note").hidden, true);
  assert.equal(p.$("code").textContent, functions.join("\n\n"));
  assert.equal(p.$("app").getAttribute("srcdoc"), "<p>the app</p>");
  assert.equal(p.$("download").getAttribute("href"), "blob:kuron/7");
  assert.equal(p.$("download").getAttribute("download"), fileName(DESIGN.title));

  showDone(p.doc, { design: DESIGN, cost: null, result: { ...result, startPassed: false }, html: "<p>2</p>", url: "blob:kuron/8" });
  assert.equal(p.$("start-note").hidden, false);
  assert.equal(p.$("cost").textContent, "");
  assert.equal(p.$("download").getAttribute("href"), "blob:kuron/8");
});
