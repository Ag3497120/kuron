import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { buildTickets } from "../page/build.js";
import { ticketPrompt, describePage, countLines } from "../page/assemble.js";

globalThis.DOMParser = new JSDOM("").window.DOMParser;

const T = [
  { name: "add", params: ["a", "b"], spec: "Returns a + b.", checks: ["eq(add(1, 2), 3)"] },
  { name: "twice", params: ["x"], spec: "Returns add(x, x).", checks: ["eq(twice(2), 4)"] },
  { name: "start", params: [], spec: "Shows twice(2) in #out.", checks: ["start(); eq(text('#out'), '4')"] },
];
const DESIGN = { title: "T", summary: "S", page: '<body><output id="out">0</output></body>', tickets: T, start: "start" };
const SUMMARY = describePage(DESIGN.page);

// write answers from a list; check passes a candidate (the last function) only when it carries the mark /*ok*/.
function fakes(answers) {
  const prompts = [];
  const checks = [];
  const events = [];
  return {
    prompts,
    checks,
    events,
    write: async (prompt) => {
      prompts.push(prompt);
      const a = answers.shift();
      if (a instanceof Error) throw a;
      return a;
    },
    check: async (args) => {
      checks.push(args);
      const last = args.functions.at(-1);
      if (last.includes("/*THROWS*/")) throw new Error("frame failed");
      return last.includes("/*ok*/") ? { ok: true } : { ok: false, message: "expected 3, got -1" };
    },
    onEvent: (e) => events.push(e),
  };
}

test("each ticket is written, checked and kept; a failure goes back to the model with its last answer", async () => {
  const A = [
    "function add(a, b) { return a - b; }",
    "\n  function add(a, b) { return a + b; } /*ok*/  \n",
    "const twice = (x) => x * 2;",
    "function twice(x) {\n  return add(x, x); /*ok*/\n}",
    "function start() {\n\n  document.getElementById('out').textContent = String(twice(2)); /*ok*/\n}",
  ];
  const f = fakes([...A]);
  const r = await buildTickets(DESIGN, { write: f.write, check: f.check, onEvent: f.onEvent });
  const add = A[1].trim();
  assert.deepEqual(f.prompts, [
    ticketPrompt({ ticket: T[0], earlier: [], pageSummary: SUMMARY }),
    ticketPrompt({ ticket: T[0], earlier: [], pageSummary: SUMMARY, failure: { message: "expected 3, got -1", code: A[0] } }),
    ticketPrompt({ ticket: T[1], earlier: [T[0]], pageSummary: SUMMARY }),
    ticketPrompt({ ticket: T[1], earlier: [T[0]], pageSummary: SUMMARY, failure: { message: "the answer must declare function twice(...)", code: A[2] } }),
    ticketPrompt({ ticket: T[2], earlier: [T[0], T[1]], pageSummary: SUMMARY }),
  ]);
  assert.deepEqual(f.checks, [
    { page: DESIGN.page, functions: [A[0]], checks: T[0].checks },
    { page: DESIGN.page, functions: [add], checks: T[0].checks },
    { page: DESIGN.page, functions: [add, A[3]], checks: T[1].checks },
    { page: DESIGN.page, functions: [add, A[3], A[4]], checks: T[2].checks },
  ]);
  assert.deepEqual(r, { functions: [add, A[3], A[4]], passed: ["add", "twice", "start"], skipped: [], startPassed: true, lines: 1 + 3 + 3 });
  assert.equal(r.lines, countLines(add) + countLines(A[3]) + countLines(A[4]));
  assert.deepEqual(f.events, [
    { type: "attempt", ticket: "add", attempt: 1 },
    { type: "failed", ticket: "add", attempt: 1, message: "expected 3, got -1" },
    { type: "attempt", ticket: "add", attempt: 2 },
    { type: "passed", ticket: "add", attempt: 2, lines: 1 },
    { type: "attempt", ticket: "twice", attempt: 1 },
    { type: "failed", ticket: "twice", attempt: 1, message: "the answer must declare function twice(...)" },
    { type: "attempt", ticket: "twice", attempt: 2 },
    { type: "passed", ticket: "twice", attempt: 2, lines: 3 },
    { type: "attempt", ticket: "start", attempt: 1 },
    { type: "passed", ticket: "start", attempt: 1, lines: 3 },
  ]);
});

test("a ticket that never passes is skipped, and later tickets are told only about the functions that exist", async () => {
  const f = fakes(["function add(a, b) { return 0; }", "function add(a, b) { return 1; }", "function twice(x) { return x * 2; } /*ok*/", "function start() {} /*ok*/"]);
  const r = await buildTickets(DESIGN, { write: f.write, check: f.check, onEvent: f.onEvent, attempts: 2 });
  assert.deepEqual(r.passed, ["twice", "start"]);
  assert.deepEqual(r.skipped, ["add"]);
  assert.equal(r.startPassed, true);
  assert.equal(f.prompts[2], ticketPrompt({ ticket: T[1], earlier: [], pageSummary: SUMMARY }));
  assert.equal(f.prompts[3], ticketPrompt({ ticket: T[2], earlier: [T[1]], pageSummary: SUMMARY }));
  assert.deepEqual(f.events[4], { type: "skipped", ticket: "add" });
  assert.equal(f.events.filter((e) => e.type === "attempt").length, 4);
});

test("when start fails, the result says so", async () => {
  const f = fakes(["function add(a, b) { return a + b; } /*ok*/", "function twice(x) { return add(x, x); } /*ok*/", "function start() {}", "function start() {}", "function start() {}"]);
  const r = await buildTickets(DESIGN, { write: f.write, check: f.check });
  assert.deepEqual(r.skipped, ["start"]);
  assert.equal(r.startPassed, false);
  assert.equal(r.functions.length, 2);
});

test("a model error or a check that cannot run is a failed attempt; a stop ends the whole build", async () => {
  const f = fakes([new Error("boom"), "function add(a, b) { return 0; } /*THROWS*/", "function add(a, b) { return a + b; } /*ok*/", "function twice(x) { return add(x, x); } /*ok*/", "function start() {} /*ok*/"]);
  const r = await buildTickets(DESIGN, { write: f.write, check: f.check, onEvent: f.onEvent, attempts: 3 });
  assert.deepEqual(r.passed, ["add", "twice", "start"]);
  assert.deepEqual(f.events[1], { type: "failed", ticket: "add", attempt: 1, message: "the model gave no answer: boom" });
  assert.equal(f.prompts[1], ticketPrompt({ ticket: T[0], earlier: [], pageSummary: SUMMARY, failure: { message: "the model gave no answer: boom", code: "" } }));
  assert.deepEqual(f.events[3], { type: "failed", ticket: "add", attempt: 2, message: "the checks could not run: frame failed" });

  const stop = Object.assign(new Error("stopped by the visitor"), { name: "AbortError" });
  const g = fakes(["function add(a, b) { return a + b; } /*ok*/", stop]);
  await assert.rejects(buildTickets(DESIGN, { write: g.write, check: g.check }), (e) => e === stop);

  const c = new AbortController();
  c.abort();
  const h = fakes(["function add(a, b) { return a + b; } /*ok*/"]);
  await assert.rejects(buildTickets(DESIGN, { write: h.write, check: h.check, signal: c.signal }), { name: "AbortError" });
  assert.equal(h.prompts.length, 0);
});
