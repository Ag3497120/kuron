import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { HANDS, shapeProblems } from "../lib/hands.js";
import { playDeclared } from "../lib/moves.js";
import { replay, stateHash } from "../lib/replay.js";
import { WorldCore } from "../lib/world-core.js";
import { readStage } from "../web/stage-format.js";

// Keep the prototype-specific expectations in tests. The stages contain declarations only.
function example(name) {
  const file = new URL("../docs/breadth/2026-12-16/" + name + ".kuron.json", import.meta.url);
  const { stage, problems, notes } = readStage(readFileSync(file, "utf8"));
  assert.deepEqual([...problems, ...notes], []);
  const world = new WorldCore({ ...stage, moves: {} });
  const hand = HANDS.find((h) => h.name === "write_moves");
  const args = { moves: Object.entries(stage.moves).map(([intent, m]) => ({ intent, ...m })) };
  assert.deepEqual(shapeProblems(hand.input, args), []);
  const result = hand.run({ world }, args);
  assert.ok(!result.isError, result.content[0].text);
  const presses = [];
  function press(intent, inputs = {}, collection, id) {
    const at = Date.UTC(2026, 11, 16) + 5000 * presses.length;
    const item = collection && world.data.collections[collection].find((row) => row.id === id);
    if (collection) assert.ok(item);
    const ev = { intent, inputs, at, ...(item ? { item: { collection, ...item } } : {}) };
    presses.push(ev);
    const r = playDeclared(world, ev, at);
    assert.ok(r.way, intent + " " + (r.problem || "needs a model"));
    return r;
  }
  function checkReplay() {
    const r = replay(stage, presses);
    assert.ok(r.steps.every((s) => s.how === "rule"));
    assert.equal(r.hash, stateHash(world.data));
    assert.deepEqual(r.data.collections, world.data.collections);
    assert.deepEqual(r.data.values, world.data.values);
  }
  return { world, press, checkReplay };
}

test("warehouse: one order even after repeated presses, no partial fulfilment, and audit catches a discrepancy", () => {
  const { world, press, checkReplay } = example("warehouse");
  const pick = (id) => press("ピッキング", {}, "shipments", id);
  const stock = () => world.data.collections.items.find((row) => row.id === "A-100").qty;
  pick("S-2");
  assert.equal(stock(), 40);
  assert.equal(pick("S-2").way, "done");
  press("出荷指示を作成", { sku: "A-100", ship_qty: "10" });
  pick(world.data.collections.shipments.at(-1).id);
  assert.equal(stock(), 30);
  assert.equal(world.data.collections.orders.filter((x) => x.sku === "A-100").length, 1);
  assert.equal(pick("S-3").way, "short");
  assert.equal(world.data.collections.items[2].qty, 80);
  press("入荷", { qty: "200" }, "items", "A-100");
  assert.equal(stock(), 230);
  assert.ok(!world.data.collections.orders.some((x) => x.sku === "A-100"));
  assert.match(press("監査").reply, /全品目一致/);
  checkReplay();
  world.data.collections.items[0].qty++;
  assert.match(press("監査").reply, /A-100 差 1/);
});

test("three cars: controls and timer agree with replay, closed doors before moving and eventual idle", () => {
  const { world, press, checkReplay } = example("elevator");
  const tick = () => press(world.data.timers[0].intent);
  const floor = (intent, n, inputs) => press(intent, inputs, "floors", "f" + n);
  press("運転を一時停止・再開");
  const paused = stateHash(world.data);
  assert.equal(tick().way, "paused");
  assert.equal(stateHash(world.data), paused);
  press("運転を一時停止・再開");
  for (let i = 0; i < 120; i++) {
    if (i % 3 === 0) floor("乗り場の上ボタンを押す", 1 + i % 9);
    if (i % 4 === 0) floor("乗り場の下ボタンを押す", 2 + i % 9);
    if (i % 5 === 0) floor("行き先ボタンを押す", 1 + (i * 7) % 10, { car: "ABC"[i % 3] });
    const before = world.data.values;
    tick();
    const after = world.data.values;
    for (const car of "abc") {
      const f = car + "_floor", d = car + "_door";
      assert.ok(after[f] >= 1 && after[f] <= 10);
      assert.ok(Math.abs(before[f] - after[f]) <= 1);
      if (before[d] === "開" || after[d] === "開") assert.equal(before[f], after[f]);
    }
  }
  for (let i = 0; i < 80 && tick().way !== "idle"; i++) {}
  assert.equal(tick().way, "idle");
  assert.ok(world.data.collections.floors.every((f) => !(f.a || f.b || f.c || f.up || f.down)));
  checkReplay();
});

test("ledger: a rejected entry changes no accounts, and posting then cancelling restores every balance", () => {
  const { world, press, checkReplay } = example("ledger");
  const before = structuredClone(world.data.collections);
  const post = (amount, credit = "売上") => press("科目を選んで記帳する", { amount, debit: "現金", credit, date: "2026-12-16", memo: "例" });
  assert.equal(post("0").way, "reject");
  assert.equal(post("1200", "現金").way, "reject");
  assert.deepEqual(world.data.collections, before);
  assert.equal(post("1200").way, "post");
  const v = world.data.values;
  assert.equal(v.total_debit, 8180000);
  assert.equal(v.total_credit, 8180000);
  assert.equal(v.total_assets, v.liab_equity);
  assert.equal(v.total_assets, 4622400);
  press("この仕訳を取り消す", {}, "entries", world.data.collections.entries.at(-1).id);
  assert.deepEqual(world.data.collections, before);
  assert.equal(world.data.values.total_debit, 8178800);
  assert.equal(world.data.values.total_credit, 8178800);
  checkReplay();
  assert.equal(playDeclared(world, { intent: "取引の文章から仕訳する" }).reply, undefined);
});
