import assert from "node:assert/strict";
import test from "node:test";
import { createFast } from "../lib/app/fast.js";
import { evaluate } from "../lib/expr.js";
import { HANDS, shapeProblems } from "../lib/hands.js";
import { chooseWay, playWay, pressContext } from "../lib/moves.js";
import { replay, stateHash } from "../lib/replay.js";
import { WorldCore } from "../lib/world-core.js";
import { stageOf, readStage } from "../web/stage-format.js";

const declare = (world, ways) => HANDS.find((h) => h.name === "write_moves").run({ world }, { moves: [{ intent: "add", ways }] });
const stage = () => ({
  tz: "Asia/Tokyo",
  screens: [{ name: "main", device: "phone", frame: "phone", parts: [{ kind: "button", intent: "add", text: "+" }] }],
  values: { n: 0 },
  collections: { list: [{ id: "i1", kind: "a", value: 2 }], groups: [{ id: "a", total: 2 }, { id: "b", total: 0 }] },
});
const add = () => ({
  name: "append", when: "positive", if: "=num(inputs.n) > 0",
  changes: [
    { op: "add", collection: "list", item: { kind: "{inputs.kind}", value: "=num(inputs.n)" } },
    { op: "each", collection: "groups", where: "row.id == inputs.kind", set: { total: '=sumif(collections.list,"value","kind",row.id)' } },
  ],
  values: { n: "=sum(collections.groups,'total')", at: "=hhmm()", stamp: "=now" },
  reply: "total {values.n}",
});
const ev = { intent: "add", inputs: { n: "7", kind: "a" } };
const time = Date.parse("2026-12-11T15:00:00Z");

test("the public write_moves schema permits each, but the ordinary apply hand does not", () => {
  const schema = (name) => HANDS.find((h) => h.name === name).input;
  assert.deepEqual(shapeProblems(schema("write_moves"), { moves: [{ intent: "add", ways: [add()] }] }), []);
  assert.match(shapeProblems(schema("apply"), { changes: add().changes })[0], /op must be one of/);
});

test("the whole expression must parse, including delimiters, decimal fractions and commas", () => {
  for (const bad of ["1 + #2", "3)", "values..n", "num(1 2)", "max(0,)", "true === false", "'open", "1e999", "sumif(collections.list,'value')"])
    assert.throws(() => evaluate(bad, {}), bad);
  assert.equal(evaluate(".5 + 1.25e-1", {}), 0.625);
  assert.equal(evaluate("inputs.個数 * 2", { inputs: { 個数: 4 } }), 8);
  assert.equal(evaluate("sumif(collections.list,'value','kind','b')", stage()), 0);
  assert.equal(evaluate("sumif(collections.list,'value','kind','a')", { collections: { list: [] } }), 0);
});

test("the designer sees wrong sumif columns, malformed each predicates and incomplete operations before a press", () => {
  const w = new WorldCore(stage());
  assert.ok(!declare(w, [add()]).isError);
  const saved = structuredClone(w.data.moves);
  for (const [change, message] of [
    [{ op: "each", collection: "groups", set: { total: '=sumif(collections.list, "kind", "a", "value")' } }, /changes\[0\].set.total: sumif.*matchField.*no field "a"/],
    [{ op: "each", collection: "groups", where: "row.id = 'a'", set: { total: 1 } }, /changes\[0\].where/],
    [{ op: "update", collection: "groups", id: "b" }, /changes\[0\].set is missing/],
  ]) {
    const result = declare(w, [{ name: "alternative", when: "otherwise" }, { ...add(), changes: [change] }]);
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, message);
    assert.deepEqual(w.data.moves, saved, "a broken branch must not replace some or all of a valid intent");
  }
  const way = add();
  way.changes.push({ op: "each", collection: "list", set: { weight: "=row.value * 2" } });
  way.values.n = '=sumif(collections.list,"weight","kind","a")';
  assert.ok(!declare(w, [way]).isError, "fields created by preceding changes can be summed");
  assert.deepEqual(w.data.collections, stage().collections);
});

test("one press commits once and in order, and explicit row ids cannot collide with generated ones", () => {
  const saved = [], seen = [];
  const w = new WorldCore(stage(), (data) => saved.push(structuredClone(data)));
  w.on(() => seen.push(w.view()));
  const result = playWay(w, add(), pressContext(w.data, ev, time));
  assert.deepEqual(result, { reply: "total 9" });
  assert.deepEqual(seen, [w.view()]);
  assert.deepEqual(saved, [w.data]);
  assert.equal(w.data.values.at, "00:00");
  assert.deepEqual(w.data.collections.list.map((x) => x.id), ["i1", "i2"]);
  assert.deepEqual(w.data.collections.groups.map((x) => x.total), [9, 0]);
  const batch = w.apply({ changes: ["i3", "i3", 5, "5"].map((id) => ({ op: "add", collection: "list", item: { id } })) });
  assert.deepEqual(batch.done.map((x) => x.id), ["i3", "i4", "5", "i5"]);
});

test("late errors leave no partial rows, ids, events or saves, even with dynamic fields or a missing reply value", () => {
  const w = new WorldCore(stage(), () => assert.fail("persisted an intermediate state"));
  w.on(() => assert.fail("published an intermediate state"));
  const before = structuredClone(w.data);
  for (const way of [
    { ...add(), reply: "{inputs.missing}" },
    { ...add(), values: { total: '=sumif(collections.list,"kind",inputs.kind,"value")' } },
    { ...add(), changes: [...add().changes, { op: "remove", collection: "groups", id: "missing" }] },
    { ...add(), values: { first: "=first(collections.list)", invalid: "=1/0" } },
  ]) {
    assert.ok(playWay(w, way, pressContext(w.data, ev, time)).problem);
    assert.deepEqual(w.data, before);
  }
  const result = chooseWay([{ ...add(), if: "=broken()" }, { name: "else" }], {});
  assert.equal(result.way, null);
  assert.match(result.problem, /broken/);
  assert.equal(chooseWay([{ ...add(), source: "learned" }], ev).way, null);
});

test("a saved row is a snapshot, and each reads the list before its own batch", () => {
  const w = new WorldCore(stage());
  const way = { changes: [
    { op: "add", collection: "history", item: { before: "=first(collections.groups)" } },
    { op: "each", collection: "groups", set: { total: "=sum(collections.groups,'total') + 1" } },
  ] };
  assert.equal(playWay(w, way, pressContext(w.data, {})).problem, undefined);
  assert.equal(w.data.collections.history[0].before.total, 2);
  assert.deepEqual(w.data.collections.groups.map((r) => r.total), [3, 3]);
});

test("a shared stage, the live host and replay use the identical press time and need no model", async (t) => {
  const w = new WorldCore(stage());
  declare(w, [add()]);
  const shared = readStage(stageOf(w.data, { by: "test" }));
  assert.deepEqual(shared.problems, []);
  const fetch = t.mock.method(globalThis, "fetch", () => { throw Error("should not reach a model") });
  const fast = createFast({ settings: { fastMode: true }, dir: () => assert.fail("no playbook") });
  const r = await fast.play(ev, w, {}, time);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(r.model, "rule");
  const replayed = replay(shared.stage, [{ ...ev, at: new Date(time).toISOString() }]);
  assert.equal(replayed.hash, stateHash(w.data));
  assert.equal(replayed.data.values.stamp, time);
  assert.deepEqual(replayed.data.collections, w.data.collections);
});

test("recorded collections, array values and the id counter survive a model turn without altering the record", () => {
  const s = stage();
  delete s.tz;
  s.moves = { add: { ways: [add()] } };
  const recorded = { intent: "add", hadImages: true, nextId: 21, collectionNames: ["list", "groups", "history"],
    after: { history: [{ id: "i20" }], labels: ["a", "b"], groups: s.collections.groups } };
  const before = structuredClone(recorded);
  const r = replay(s, [recorded, { ...ev, at: "2026-12-11T15:00:00" }], { recorded: true });
  assert.deepEqual(r.steps.map((x) => x.how), ["recorded", "rule"]);
  assert.equal(r.data.values.stamp, time);
  assert.equal(r.data.values.at, "15:00");
  assert.equal(r.data.collections.list.at(-1).id, "i21");
  assert.deepEqual(r.data.collections.history, recorded.after.history);
  assert.deepEqual(r.data.values.labels, recorded.after.labels);
  assert.deepEqual(recorded, before);
  assert.notEqual(r.hash, stateHash({ ...r.data, nextId: 1 }));
});

test("local bindings, filtered rows and conditional changes stay inside a single press", () => {
  const w = new WorldCore(stage());
  const way = {
    name: "filter", when: "always",
    changes: [
      { op: "let", set: { selected: "=where(collections.list, row.value >= num(inputs.limit))" } },
      { op: "let", set: { ids: '=pluck(local.selected,"id")' } },
      { op: "add", if: "=len(local.ids) > 0", collection: "history", item: { first: "=first(local.ids)", copy: "{local.selected}" } },
      { op: "each", collection: "list", where: '=has(local.selected, "id", row.id)', set: { value: 0 } },
    ],
    values: { n: "=len(local.ids)" }, reply: '=join(local.ids,"/")',
  };
  const schema = HANDS.find((h) => h.name === "write_moves").input;
  assert.deepEqual(shapeProblems(schema, { moves: [{ intent: "add", ways: [way] }] }), []);
  assert.ok(!declare(w, [way]).isError);
  const run = (limit) => playWay(w, way, pressContext(w.data, { inputs: { limit } }));
  assert.deepEqual(run(3), { reply: "" });
  assert.equal(w.data.collections.history, undefined);
  assert.deepEqual(run(2), { reply: "i1" });
  assert.equal(w.data.values.n, 1);
  assert.equal(w.data.collections.list[0].value, 0);
  assert.deepEqual(w.data.collections.history[0].copy, stage().collections.list);
  assert.equal(w.data.local, undefined);
  assert.equal(w.data.values.local, undefined);
  assert.match(playWay(w, { values: { leak: "=local.ids" } }, pressContext(w.data, {})).problem, /local.ids/);
  assert.equal(declare(w, [{ ...way, changes: [{ op: "let" }] }]).isError, true);
  assert.equal(declare(w, [{ ...way, changes: [{ op: "remove", collection: "list", id: "i1", if: "true =" }] }]).isError, true);
});

test("grouped sums distinguish types and cannot leak stale totals into a later change", () => {
  const w = new WorldCore({ collections: {
    data: [{ id: "s1", g: 1, n: 3 }, { id: "s2", g: "1", n: 5 }, { id: "s3", g: 1, n: -1 }],
    rows: [{ id: "r1", key: 1 }, { id: "r2", key: "1" }, { id: "r3", key: 2 }],
  } });
  const group = '=sumif(collections.data, "n", "g", row.key)';
  const r = playWay(w, { changes: [
    { op: "each", collection: "rows", set: { before: group } },
    { op: "update", collection: "data", id: "s1", set: { n: 12 } },
    { op: "each", collection: "rows", set: { after: group } },
  ] }, pressContext(w.data, {}));
  assert.equal(r.problem, undefined);
  assert.deepEqual(w.data.collections.rows.map(({ before, after }) => [before, after]), [[2, 11], [5, 5], [0, 0]]);
});
