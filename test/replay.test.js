import { test } from "node:test";
import assert from "node:assert/strict";
import { replay } from "../lib/replay.js";
import { evaluate } from "../lib/expr.js";

// a tiny ledger: posting adds a journal line, then every account's balance is recomputed from the journal (each)
const stage = () => ({
  tz: "Asia/Tokyo", values: { posted: 0 }, screens: [{ name: "s", device: "pc", parts: [{ kind: "button", label: "post", intent: "post" }] }],
  collections: { accounts: [{ id: "cash", bal: 0, bal_s: "0" }, { id: "sales", bal: 0, bal_s: "0" }], journal: [] },
  moves: { post: { rule: "post a sale", ways: [
    { name: "sale", if: "=num(inputs.amount) > 0", changes: [
      { op: "add", collection: "journal", item: { dr: "cash", cr: "sales", amount: "=num(inputs.amount)", at: "=hhmm()" } },
      { op: "each", collection: "accounts", set: { bal: "=sumif(collections.journal, \"amount\", \"dr\", row.id) - sumif(collections.journal, \"amount\", \"cr\", row.id)", bal_s: "=fmt(sumif(collections.journal, \"amount\", \"dr\", row.id) - sumif(collections.journal, \"amount\", \"cr\", row.id))" } }],
      values: { posted: "=values.posted + 1" }, reply: "posted" },
    { name: "bad", if: "=!(num(inputs.amount) > 0)", changes: [], reply: "an amount above 0" }] } },
});
const presses = [
  { at: "2026-12-11T00:05:00Z", intent: "post", inputs: { amount: "1200000" } },
  { at: "2026-12-11T00:06:00Z", intent: "post", inputs: { amount: "0" } },
  { at: "2026-12-11T00:07:00Z", intent: "post", inputs: { amount: "34500" } },
];

test("a replay plays declared moves in order, with each, at the press's time in the stage's zone", () => {
  const r = replay(stage(), presses);
  assert.deepEqual(r.steps.map((s) => s.how), ["rule", "rule", "rule"]);
  const acc = Object.fromEntries(r.data.collections.accounts.map((a) => [a.id, a]));
  assert.equal(acc.cash.bal, 1234500); assert.equal(acc.cash.bal_s, "1,234,500"); assert.equal(acc.sales.bal_s, "-1,234,500");
  assert.equal(r.data.values.posted, 2);
  assert.deepEqual(r.data.collections.journal.map((j) => j.at), ["09:05", "09:07"]); // Tokyo, not the machine's zone
  assert.equal(replay(stage(), presses).hash, r.hash, "the same presses give the same state");
});

test("time functions use the press's time and the stage's zone", () => {
  const c = { now: Date.parse("2026-12-31T16:30:00Z"), tz: "Asia/Tokyo" };
  assert.equal(evaluate("today()", c), "2027-01-01");
  assert.equal(evaluate("hhmm()", c), "01:30");
  assert.equal(evaluate("hhmm()", { ...c, tz: "UTC" }), "16:30");
});

test("a press no rule decides is left to a model, or taken from its record", () => {
  const s = stage(); delete s.moves;
  const p = [{ ...presses[0], after: { posted: 7, accounts: s.collections.accounts, journal: [] } }];
  assert.equal(replay(s, p).steps[0].how, "model");
  const r = replay(s, p, { recorded: true });
  assert.equal(r.steps[0].how, "recorded"); assert.equal(r.data.values.posted, 7);
});
