import test from "node:test";
import assert from "node:assert/strict";

test("the moves' expressions compute from the press and reach nothing else", async () => {
  const { evaluate, problems } = await import("../lib/expr.js");
  const ctx = { values: { pose: 5, clock: "12/5 12:43", total: 10 }, inputs: { amount: 2.5 }, item: { id: "a1" }, collections: { tasks: [{ id: "t1", done: true, price: 3 }, { id: "t2", done: false, price: 4 }] } };
  assert.equal(evaluate("mod(values.pose + 1, 6)", ctx), 0);
  assert.equal(evaluate("addmin(values.clock, 1)", ctx), "12/5 12:44");
  assert.equal(evaluate("round(values.total + inputs.amount, 1)", ctx), 12.5);
  assert.equal(evaluate("count(collections.tasks, \"done\", true)", ctx), 1);
  assert.equal(evaluate("sum(collections.tasks, \"price\")", ctx), 7);
  assert.equal(evaluate("inputs.amount > 2 ? \"big\" : \"small\"", ctx), "big");
  assert.throws(() => evaluate("process.exit(1)", ctx), /unknown name/);
  assert.throws(() => evaluate("values.constructor.constructor", ctx) ?? (() => { throw Error("unknown name") })(), /unknown name/);
  assert.equal(evaluate("values.__proto__", ctx), undefined);
  assert.deepEqual(problems({ values: { a: "=values.a +" } }).length, 1);
  assert.deepEqual(problems({ values: { a: "=values.a + 1", b: "plain" } }), []);
});

test("write_moves keeps ways for intents the stage sends and refuses the rest with the list", async () => {
  const { HANDS } = await import("../lib/hands.js");
  const { WorldCore } = await import("../lib/world-core.js");
  const hand = HANDS.find((h) => h.name === "write_moves");
  const world = new WorldCore({ values: { pose: 0 }, collections: {}, screens: [{ name: "s", device: "d", frame: "phone", parts: [{ kind: "button", text: "Next", intent: "next pose" }] }], timers: [{ name: "t", every: 10, intent: "tick" }] });
  const r = hand.run({ world }, { moves: [
    { intent: "next pose", rule: "go to the next of 6 poses", ways: [{ name: "next", when: "always", values: { pose: "=mod(values.pose + 1, 6)" } }] },
    { intent: "tick", ways: [{ name: "idle", when: "nothing is playing", if: "=values.pose == 0" }] },
    { intent: "no such thing", ways: [{ name: "x", when: "y", values: { a: 1 } }] },
  ] });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /not an intent/);
  assert.match(r.content[0].text, /"next pose"/);
  assert.equal(world.data.moves["next pose"].ways[0].values.pose, "=mod(values.pose + 1, 6)");
  assert.equal(world.data.moves.tick.ways[0].if, "=values.pose == 0");
  const bad = hand.run({ world }, { moves: [{ intent: "next pose", ways: [{ name: "n", when: "w", values: { pose: "=mod(values.pose +" } }] }] });
  assert.equal(bad.isError, true);
});

test("a press the playing model played is learned as a move, with what was typed as a reference", async () => {
  const { createFast } = await import("../lib/app/fast.js");
  const { WorldCore } = await import("../lib/world-core.js");
  const fast = createFast({ settings: { fastMode: true }, dir: () => "/tmp" });
  const world = new WorldCore({ values: { count: 3, label: "" }, collections: { notes: [{ id: "n1", text: "old" }] } });
  const before = JSON.parse(JSON.stringify({ values: world.data.values, collections: world.data.collections }));
  world.data.values.count = 4; world.data.values.label = "milk";
  world.data.collections.notes.push({ id: "n2", text: "milk" });
  const w = fast.learn({ intent: "add note", inputs: { text: "milk" } }, before, world, "Added.");
  assert.ok(w);
  assert.equal(w.values.count, "=values.count + 1");
  assert.equal(w.values.label, "{inputs.text}");
  assert.equal(w.changes[0].op, "add");
  assert.equal(w.changes[0].item.text, "{inputs.text}");
  assert.equal(fast.learn({ intent: "add note", inputs: { text: "milk" } }, before, world, "Added."), null); // the same way is not learned twice
  // a page rewritten is not a move
  const b2 = JSON.parse(JSON.stringify({ values: world.data.values, collections: world.data.collections }));
  world.data.values.page = "<div>new</div>";
  assert.equal(fast.learn({ intent: "redraw" }, b2, world, ""), null);
});
