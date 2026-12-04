import { test } from "node:test";
import assert from "node:assert/strict";
import { screenFor, statusText, statsText, costText, windowText, fileName, loadDesign, saveDesign } from "../page/flow.js";

const me = (o) => ({ open: true, budget: true, signedIn: true, used: false, login: "octo", ...o });

test("which screen comes first", () => {
  const cases = [
    ["unsupported", null, "unsupported"],
    ["unavailable", me(), "unsupported"],
    ["something new", me(), "unsupported"],
    ["available", null, "server"],
    ["downloadable", me({ used: true }), "used"],
    ["available", me({ used: true, open: false, budget: false }), "used"],
    ["available", me({ open: false }), "closed"],
    ["available", me({ signedIn: false, used: undefined, open: false }), "closed"],
    ["available", me({ budget: false }), "budget"],
    ["downloadable", me(), "model"],
    ["downloading", me({ signedIn: false, used: undefined }), "model"],
    ["available", me({ signedIn: false, used: undefined }), "signin"],
    ["available", me(), "compose"],
  ];
  for (const [nano, m, screen] of cases) assert.equal(screenFor({ nano, me: m }), screen, JSON.stringify([nano, m]));
});

test("what each ticket shows while it is built", () => {
  assert.equal(statusText({ type: "attempt", ticket: "add", attempt: 2 }), "writing, try 2");
  assert.equal(statusText({ type: "failed", ticket: "add", attempt: 1, message: "expected 3, got -1" }), "try 1 failed: expected 3, got -1");
  assert.equal(statusText({ type: "failed", ticket: "add", attempt: 3, message: "x".repeat(200) }), "try 3 failed: " + "x".repeat(140) + "…");
  assert.equal(statusText({ type: "failed", ticket: "add", attempt: 3, message: "y".repeat(140) }), "try 3 failed: " + "y".repeat(140));
  assert.equal(statusText({ type: "passed", ticket: "add", attempt: 1, lines: 1 }), "passed on try 1 · 1 line");
  assert.equal(statusText({ type: "passed", ticket: "add", attempt: 2, lines: 12 }), "passed on try 2 · 12 lines");
  assert.equal(statusText({ type: "skipped", ticket: "add" }), "skipped: no try passed its checks");
  assert.equal(statusText({ type: "other" }), "");
});

test("the result in one line, and what the design cost", () => {
  assert.equal(statsText({ passed: ["a", "b"], lines: 17 }, { tickets: [1, 2, 3] }), "2 of 3 functions passed their checks · 17 lines written by Gemini Nano on this computer");
  assert.equal(statsText({ passed: ["a"], lines: 1 }, { tickets: [1] }), "1 of 1 function passed its checks · 1 line written by Gemini Nano on this computer");
  assert.equal(statsText({ passed: [], lines: 0 }, { tickets: [1, 2] }), "0 of 2 functions passed their checks · 0 lines written by Gemini Nano on this computer");
  assert.equal(costText({ inputTokens: 4321, outputTokens: 12000, micros: 128642 }), "Sonnet 5.5 designed it once: 4,321 input and 12,000 output tokens, about $0.129");
  assert.equal(costText({ inputTokens: 900, outputTokens: 0, micros: 1800 }), "Sonnet 5.5 designed it once: 900 input and 0 output tokens, about $0.002");
  assert.equal(costText(null), "");
  assert.equal(costText(undefined), "");
});

test("when the trial runs, and the name of the downloaded file", () => {
  assert.equal(windowText({ start: "2026-12-05T00:00:00Z", end: "2026-12-19T00:00:00.000Z" }), "The trial runs from 2026-12-05 00:00 to 2026-12-19 00:00 (UTC).");
  assert.equal(windowText({ start: null, end: "not a date" }), "The trial runs from ? to ? (UTC).");
  assert.equal(fileName("Tip Splitter!"), "tip-splitter.html");
  assert.equal(fileName("  Ｔｉｐ  calc 2 "), "tip-calc-2.html");
  assert.equal(fileName("割り勘アプリ"), "kuron-app.html");
  assert.equal(fileName("a".repeat(60)), "a".repeat(40) + ".html");
  assert.equal(fileName(""), "kuron-app.html");
});

function memory() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}
const DATA = {
  design: { title: "T", summary: "S", page: "<body></body>", tickets: [{ name: "a", params: [], spec: "s", checks: ["ok(1)"] }], start: "a" },
  cost: { inputTokens: 1, outputTokens: 2, micros: 22 },
};

test("the design is kept in this browser, and anything unusable reads as nothing", () => {
  const s = memory();
  assert.equal(loadDesign(s), null);
  assert.equal(saveDesign(s, DATA), true);
  assert.equal(s.m.get("kuron.live.design"), JSON.stringify(DATA));
  assert.deepEqual(loadDesign(s), DATA);
  for (const bad of ["{not json", "null", "[]", JSON.stringify({ design: { page: 1 } }), JSON.stringify({ design: { ...DATA.design, tickets: [] } }), JSON.stringify({ design: { ...DATA.design, start: 3 } })]) {
    s.setItem("kuron.live.design", bad);
    assert.equal(loadDesign(s), null, bad);
  }
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(loadDesign(blocked), null);
  assert.equal(saveDesign(blocked, DATA), false);
  assert.equal(loadDesign(null), null);
  assert.equal(saveDesign(undefined, DATA), false);
});
