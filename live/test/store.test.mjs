import { test } from "node:test";
import assert from "node:assert/strict";
import { makeD1, SCHEMA } from "./helpers/d1.mjs";
import { claimRun, releaseRun, getRun, finishRun, reserveBudget, settleBudget, budgetStatus } from "../server/store.js";

test("one run per account, and a released run can be claimed again", async () => {
  const db = makeD1(SCHEMA);
  assert.equal(await claimRun(db, 7, "2026-12-05T10:00:00Z"), true);
  assert.equal(await claimRun(db, 7, "2026-12-05T10:01:00Z"), false);
  assert.equal(await claimRun(db, 8, "2026-12-05T10:01:00Z"), true);
  const r = await getRun(db, 7);
  assert.equal(r.gh_id, 7);
  assert.equal(r.started_at, "2026-12-05T10:00:00Z");
  assert.equal(r.status, "running");
  await releaseRun(db, 7);
  assert.equal(await getRun(db, 7), null);
  assert.equal(await claimRun(db, 7, "2026-12-05T10:02:00Z"), true);
  assert.equal((await getRun(db, 8)).status, "running");
});

test("claims made at the same moment: exactly one wins", async () => {
  const db = makeD1(SCHEMA);
  const results = await Promise.all([1, 2, 3, 4].map(() => claimRun(db, 9, "2026-12-05T10:00:00Z")));
  assert.equal(results.filter((x) => x === true).length, 1);
  assert.equal(results.filter((x) => x === false).length, 3);
});

test("finishing a run records how it ended and what it cost", async () => {
  const db = makeD1(SCHEMA);
  await claimRun(db, 7, "2026-12-05T10:00:00Z");
  await finishRun(db, 7, { status: "done", inputTokens: 1200, outputTokens: 5400, costMicros: 56400, finishedAt: "2026-12-05T10:01:30Z" });
  const r = await getRun(db, 7);
  assert.equal(r.status, "done");
  assert.equal(r.input_tokens, 1200);
  assert.equal(r.output_tokens, 5400);
  assert.equal(r.cost_micros, 56400);
  assert.equal(r.finished_at, "2026-12-05T10:01:30Z");
  assert.equal(r.started_at, "2026-12-05T10:00:00Z");
  assert.equal(await claimRun(db, 7, "2026-12-05T11:00:00Z"), false);
});

test("an unknown account has no run", async () => {
  const db = makeD1(SCHEMA);
  assert.equal(await getRun(db, 12345), null);
  await releaseRun(db, 12345);
});

test("reservations respect the day cap and the total cap", async () => {
  const db = makeD1(SCHEMA);
  const caps = { dayCapMicros: 300000, totalCapMicros: 500000 };
  assert.equal(await reserveBudget(db, { day: "2026-12-05", micros: 130000, ...caps }), true);
  assert.equal(await reserveBudget(db, { day: "2026-12-05", micros: 130000, ...caps }), true);
  assert.equal(await reserveBudget(db, { day: "2026-12-05", micros: 130000, ...caps }), false);
  assert.equal(await reserveBudget(db, { day: "2026-12-05", micros: 40000, ...caps }), true);
  assert.equal(await reserveBudget(db, { day: "2026-12-06", micros: 130000, ...caps }), true);
  assert.equal(await reserveBudget(db, { day: "2026-12-06", micros: 100000, ...caps }), false);
  assert.equal(await reserveBudget(db, { day: "2026-12-06", micros: 70000, ...caps }), true);
  assert.equal(await reserveBudget(db, { day: "2026-12-07", micros: 1, ...caps }), false);
  assert.deepEqual(await budgetStatus(db, "2026-12-05"), { daySpent: 0, dayReserved: 300000, totalSpent: 0, totalReserved: 500000 });
  assert.deepEqual(await budgetStatus(db, "2026-12-06"), { daySpent: 0, dayReserved: 200000, totalSpent: 0, totalReserved: 500000 });
  assert.deepEqual(await budgetStatus(db, "2026-12-07"), { daySpent: 0, dayReserved: 0, totalSpent: 0, totalReserved: 500000 });
});

test("settling turns a reservation into what was spent, and frees the rest", async () => {
  const db = makeD1(SCHEMA);
  const caps = { dayCapMicros: 300000, totalCapMicros: 1000000 };
  assert.equal(await reserveBudget(db, { day: "2026-12-05", micros: 150000, ...caps }), true);
  assert.equal(await reserveBudget(db, { day: "2026-12-05", micros: 150000, ...caps }), true);
  assert.equal(await reserveBudget(db, { day: "2026-12-05", micros: 10000, ...caps }), false);
  await settleBudget(db, { day: "2026-12-05", reservedMicros: 150000, spentMicros: 52000 });
  assert.deepEqual(await budgetStatus(db, "2026-12-05"), { daySpent: 52000, dayReserved: 150000, totalSpent: 52000, totalReserved: 150000 });
  assert.equal(await reserveBudget(db, { day: "2026-12-05", micros: 98000, ...caps }), true);
  assert.equal(await reserveBudget(db, { day: "2026-12-05", micros: 1, ...caps }), false);
});

test("a settlement never leaves a negative reservation, and a refund spends nothing", async () => {
  const db = makeD1(SCHEMA);
  const caps = { dayCapMicros: 300000, totalCapMicros: 300000 };
  await reserveBudget(db, { day: "2026-12-05", micros: 100000, ...caps });
  await settleBudget(db, { day: "2026-12-05", reservedMicros: 250000, spentMicros: 0 });
  assert.deepEqual(await budgetStatus(db, "2026-12-05"), { daySpent: 0, dayReserved: 0, totalSpent: 0, totalReserved: 0 });
});

test("a day nobody used reads as zero, and the totals still count other days", async () => {
  const db = makeD1(SCHEMA);
  assert.deepEqual(await budgetStatus(db, "2026-12-09"), { daySpent: 0, dayReserved: 0, totalSpent: 0, totalReserved: 0 });
  await reserveBudget(db, { day: "2026-12-05", micros: 1000, dayCapMicros: 5000, totalCapMicros: 5000 });
  await settleBudget(db, { day: "2026-12-05", reservedMicros: 1000, spentMicros: 700 });
  assert.deepEqual(await budgetStatus(db, "2026-12-09"), { daySpent: 0, dayReserved: 0, totalSpent: 700, totalReserved: 0 });
});
