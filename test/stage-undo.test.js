// A press that fails takes back what it did to the stage, and nothing else.
import test from "node:test";
import assert from "node:assert/strict";
import { WorldCore, keepTrack } from "../lib/world.js";

const start = () => ({ name: "board", values: { score: 1, page: "<b>{score}</b>" }, collections: { cards: [{ id: "a", n: 1 }] }, screens: [{ name: "Main", device: "Mac", frame: "desktop", parts: [] }] });

test("a turn's changes are taken back part by part: values, items, a new collection, the id counter and the screens", () => {
  const w = new WorldCore(start()), before = JSON.stringify(w.data), told = [];
  w.on((what) => told.push(what));
  const t = keepTrack(w);
  t.around(() => w.apply({ values: { score: 2, extra: "new" }, changes: [{ op: "update", collection: "cards", id: "a", set: { n: 9 } }, { op: "add", collection: "log", item: { text: "x" } }] }));
  t.around(() => { w.data.screens = [...w.data.screens, { name: "Second", parts: [] }]; });
  t.around(() => w.apply({ values: { score: 3 } }));
  assert.equal(w.data.values.score, 3);
  assert.notEqual(JSON.stringify(w.data), before);
  assert.deepEqual(t.undo(), { back: 6, left: 0 });
  assert.deepEqual(w.data, JSON.parse(before));
  assert.equal(told.at(-1), "state", "the screen and the file hear of it");
  assert.deepEqual(t.undo(), { back: 0, left: 0 }, "only once");
});

test("what somebody else changed in the meantime stays", () => {
  const w = new WorldCore(start()), t = keepTrack(w);
  t.around(() => w.apply({ values: { score: 2, mine: "x", shared: 1 } }));
  // the designer writes a page and a value of its own, and changes one the press had changed
  w.apply({ values: { page: "<i>new</i>", theirs: 5, shared: 2 } });
  assert.deepEqual(t.undo(), { back: 2, left: 1 });
  assert.deepEqual(w.data.values, { score: 1, page: "<i>new</i>", shared: 2, theirs: 5 });
});

test("a part changed by somebody else between two of the turn's hands goes back to their version, not to an older one", () => {
  const w = new WorldCore(start()), t = keepTrack(w);
  t.around(() => w.apply({ values: { score: 2 } }));
  w.apply({ values: { score: 50 } });
  t.around(() => w.apply({ values: { score: 51 } }));
  assert.deepEqual(t.undo(), { back: 1, left: 0 });
  assert.equal(w.data.values.score, 50);
});

test("a turn that only reads, or puts back what it changed, leaves nothing to undo", () => {
  const w = new WorldCore(start()), t = keepTrack(w), told = [];
  t.around(() => w.overview());
  t.around(() => w.apply({ values: { score: 2 } }));
  t.around(() => w.apply({ values: { score: 1 } }));
  w.on((what) => told.push(what));
  assert.deepEqual(t.undo(), { back: 0, left: 0 });
  assert.deepEqual(told, []);
});
