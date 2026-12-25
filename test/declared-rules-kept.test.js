// 2026-12-25. A declared rule is the designer's own:
// - a way the fast mode learned is never mixed with declared ways, and nothing is learned for an intent that has a rule;
// - a press whose rule could not be played is said to the page and kept for the designer's next turn;
// - rules can repeat until something holds, call each other and use a working list that lives for one press;
// - write_moves notes rows that lack a field an each reads, and replays the tables kept with probe_moves;
// - a press a rule played keeps the state's hash in its record instead of the whole stage twice.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { WorldCore } from "../lib/world-core.js";
import { HANDS } from "../lib/hands.js";
import { chooseWay, playWay, playDeclared, pressContext } from "../lib/moves.js";
import { createFast } from "../lib/app/fast.js";
import { replay, stateHash } from "../lib/replay.js";
import { fake, host, until } from "./fixtures/host.mjs";

const hand = (n) => HANDS.find((h) => h.name === n);
const said = (r) => r.content[0].text;
const buttons = (...intents) => [{ name: "s", device: "d", frame: "desktop", parts: intents.map((intent) => ({ kind: "button", text: intent, intent })) }];
const stage = () => new WorldCore({ values: { n: 0, x: 100 }, collections: { rows: [{ id: "a", v: 1 }, { id: "b", v: 2 }] }, screens: buttons("go", "bump", "twice", "loop", "reset") });
const way = (changes, values = {}, reply = "") => ({ name: "w", when: "always", changes, values, reply });

test("repeat plays its changes until the condition holds, temp is a list for one press, call plays another move", () => {
  let w = stage();
  let r = playWay(w, way([{ op: "repeat", times: "=40", changes: [{ op: "each", collection: "rows", set: { v: "=row.v + 1" } }] }], { n: "=local.pass" }), pressContext(w.data, {}));
  assert.equal(r.problem, undefined);
  assert.deepEqual([w.data.values.n, ...w.data.collections.rows.map((x) => x.v)], [40, 41, 42]);

  w = stage();
  r = playWay(w, way([
    { op: "temp", collection: "work", rows: [{ x: 100 }] },
    { op: "repeat", times: 50, until: '=get(first(collections.work), "x") < 1', changes: [{ op: "each", collection: "work", set: { x: "=row.x / 2" } }] },
    { op: "update", collection: "rows", id: "a", set: { v: "=local.pass" } },
  ], { x: '=get(first(collections.work), "x")' }, "=str(local.pass)"), pressContext(w.data, {}));
  assert.equal(r.problem, undefined);
  assert.deepEqual([r.reply, w.data.collections.rows[0].v, w.data.values.x], ["7", 7, 100 / 128]);
  assert.ok(!("work" in w.data.collections), "the working list is gone when the press ends");

  w = stage();
  assert.match(playWay(w, way([{ op: "temp", collection: "rows", rows: [] }]), pressContext(w.data, {})).problem, /already a collection/);
  assert.match(playWay(w, way([{ op: "repeat", times: 10001, changes: [] }]), pressContext(w.data, {})).problem, /whole number/);

  w.data.moves = {
    bump: { rule: "", ways: [way([{ op: "each", collection: "rows", set: { v: "=row.v + 10" } }], { n: "=values.n + 1" })] },
    twice: { rule: "", ways: [way([{ op: "call", move: "bump" }, { op: "call", move: "bump" }], {}, "done")] },
    loop: { rule: "", ways: [way([{ op: "call", move: "loop" }])] },
  };
  assert.equal(playDeclared(w, { intent: "twice" }, 0).reply, "done");
  assert.deepEqual([w.data.values.n, ...w.data.collections.rows.map((x) => x.v)], [2, 21, 22]);
  assert.match(playDeclared(w, { intent: "loop" }, 0).problem, /more than 8 deep/);
  assert.deepEqual(w.data.collections.rows.map((x) => x.v), [21, 22], "a press that fails leaves the stage as it was");
});

test("write_moves takes the new steps, checks them where they are written, and says what a rule would lack", () => {
  const w = stage();
  w.data.collections.rows[1] = { id: "b" }; // a row with no v
  const write = (moves) => hand("write_moves").run({ world: w }, { moves });
  let r = write([
    { intent: "bump", ways: [{ name: "b", when: "always", changes: [{ op: "each", collection: "rows", set: { v: "=row.v + 10" } }] }] },
    { intent: "twice", ways: [{ name: "t", when: "always", changes: [{ op: "call", move: "bump" }, { op: "repeat", times: 2, until: "values.n > 5", changes: [{ op: "call", move: "nobody" }] }] }] },
    { intent: "go", ways: [{ name: "g", when: "always", changes: [{ op: "temp", collection: "work", rows: "=where(collections.rows, row.v > 0)" }, { op: "each", collection: "work", set: { v: "=row.v * 2" } }] }] },
  ]);
  assert.ok(!r.isError, said(r));
  assert.match(said(r), /bump \/ b: changes\[0\] \(each rows\) reads row\.v, which 1 of 2 rows do not have \(first: id "b"\)/);
  assert.match(said(r), /twice \/ t: changes\[1\]\.changes\[0\] calls "nobody", which has no declared move/);
  assert.doesNotMatch(said(r), /each work/, "a working list's rows are not there yet: nothing is said of them");
  for (const bad of [
    [{ op: "repeat", changes: [] }], [{ op: "repeat", times: 2.5, changes: [] }], [{ op: "repeat", times: 3, changes: [{ op: "each", collection: "rows", set: { v: "=row.v +" } }] }],
    [{ op: "repeat", times: 3, until: "values.n >", changes: [] }], [{ op: "call" }], [{ op: "temp", collection: "t" }], [{ op: "temp", collection: "t", rows: 3 }], [{ op: "spin" }],
  ]) assert.equal(write([{ intent: "reset", ways: [{ name: "r", when: "always", changes: bad }] }]).isError, true, JSON.stringify(bad));
  assert.equal(w.data.moves.reset, undefined);
});

test("a learned way is never mixed with a declared one", () => {
  const d = { ...way([], { n: 1 }), source: "designer" }, l = { name: "learned2", when: "", changes: [], values: {}, reply: "", source: "learned" };
  assert.deepEqual([chooseWay([d, l], {}).way, chooseWay([d, l], {}).open], [d, [d]]);
  assert.deepEqual([chooseWay([l], {}).way, chooseWay([l], {}).open.length], [null, 1], "alone it stays a candidate for the decision model");

  const w = stage(), fast = createFast({ settings: { fastMode: true }, dir: () => "/nowhere" });
  w.data.moves = { go: { rule: "", ways: [d] } };
  const before = { values: { ...w.data.values }, collections: structuredClone(w.data.collections) };
  w.data.values.n = 7;
  assert.equal(fast.learn({ intent: "go" }, before, w, "Went."), null, "nothing is learned for an intent with a declared rule");
  assert.equal(w.data.moves.go.ways.length, 1);
  assert.equal(fast.learn({ intent: "reset" }, before, w, "Reset.")?.source, "learned", "an intent nobody declared is still learned");

  // a stage that already holds a learned way beside a declared one (from before this change): the rule plays alone, and
  // declaring the intent again drops the learned way
  w.data.moves.go.ways.push(l);
  assert.equal(playDeclared(w, { intent: "go" }, 0).way, "w");
  const r = hand("write_moves").run({ world: w }, { moves: [{ intent: "go", ways: [{ name: "g", when: "always", values: { n: 2 } }] }] });
  assert.match(said(r), /1 learned way beside them dropped/);
  assert.deepEqual(w.data.moves.go.ways.map((x) => x.source), ["designer"]);
});

test("a table kept with probe_moves is replayed after every write_moves", () => {
  const w = stage(), probe = (a) => hand("probe_moves").run({ world: w }, a), write = (moves) => hand("write_moves").run({ world: w }, { moves });
  write([
    { intent: "reset", ways: [{ name: "r", when: "always", changes: [{ op: "each", collection: "rows", set: { v: 1 } }], values: { n: 0 } }] },
    { intent: "go", ways: [{ name: "g", when: "always", changes: [{ op: "each", collection: "rows", set: { v: "=row.v + 1" } }], values: { n: "=values.n + 0.1" } }] },
  ]);
  const presses = [{ intent: "reset", expect: { n: 0 } }, { intent: "go" }, { intent: "go" }, { intent: "go", expect: { n: 0.3 }, rows: [{ collection: "rows", id: "b", expect: { v: 4 } }] }];
  let r = probe({ presses, keep: "three steps" });
  assert.ok(!r.isError, said(r));
  assert.match(said(r), /"kept":"three steps"/);
  assert.deepEqual(w.data.values, { n: 0, x: 100 }, "a probe never changes the stage");
  assert.match(said(write([{ intent: "bump", ways: [{ name: "b", when: "always", values: { x: 1 } }] }])), /kept tables: 1 of 1 hold/);
  // a later rule changes what the earlier one gave: said at once, with the press and the value
  r = write([{ intent: "go", ways: [{ name: "g", when: "always", changes: [{ op: "each", collection: "rows", set: { v: "=row.v + 2" } }], values: { n: "=values.n + 0.1" } }] }]);
  assert.match(said(r), /kept tables: 0 of 1 hold; "three steps" no longer holds at press 4 go: rows\/b\.v expected 4 got 7/);
  assert.match(said(probe({ presses: [{ intent: "go", expect: { n: 9 } }] })), /press 1 go: n expected 9 got 0\.1/);
  // a yes in place of the name keeps nothing (a real stage once got a table called "true")
  for (const keep of ["true", "no", "x"]) { r = probe({ presses: [{ intent: "go", expect: { n: 0.1 } }], keep }); assert.equal(r.isError, true, keep); assert.match(said(r), /Nothing was kept/); }
  assert.equal(w.data.probes.length, 1);
  assert.match(said(probe({ drop: "three steps" })), /dropped; 0 kept/);
  assert.equal(probe({ drop: "three steps" }).isError, true);
  assert.doesNotMatch(said(write([{ intent: "bump", ways: [{ name: "b", when: "always", values: { x: 2 } }] }])), /kept tables/);
});

test("a sentence of a long brief is changed without writing the brief again", () => {
  const w = stage(), edit = (a) => hand("edit_brief").run({ world: w }, a);
  w.data.brief = "■ scope\n- implement the board only.\n- every press has a rule.\n■ notes\n- the board has two rows.";
  w.data.sources = [{ rule: "board", from: "said: a board" }];
  let r = edit({ edits: [{ old: "implement the board only.", new: "implement the board and its reset." }, { old: "two rows", new: "three rows" }] });
  assert.ok(!r.isError, said(r));
  assert.match(said(r), /brief changed: 2 edits; \d+ characters now/);
  assert.equal(w.data.brief, "■ scope\n- implement the board and its reset.\n- every press has a rule.\n■ notes\n- the board has three rows.");
  assert.deepEqual(w.data.sources, [{ rule: "board", from: "said: a board" }], "sources stay unless given");
  // an edit that does not fit changes nothing, not even the edits before it
  const before = w.data.brief;
  r = edit({ edits: [{ old: "three rows", new: "four rows" }, { old: "- ", new: "* " }] });
  assert.equal(r.isError, true);
  assert.match(said(r), /edit 2: the old text appears 3 times in the brief, not once/);
  assert.equal(w.data.brief, before);
  assert.equal(edit({ edits: [{ old: "no such text", new: "x" }] }).isError, true);
  assert.equal(edit({ edits: [] }).isError, true);
  assert.equal(edit({ edits: [{ old: before, new: "  " }] }).isError, true, "the brief is never emptied");
  assert.equal(w.data.brief, before);
  r = edit({ edits: [{ old: "four", new: "4" }] });
  assert.equal(r.isError, true);
  r = edit({ edits: [{ old: "three rows", new: "three rows and a total" }], sources: [{ rule: "total", from: "added: the person asked for a total" }] });
  assert.match(said(r), /1 edit, 1 source added/);
  assert.equal(w.data.sources.length, 2);
  w.data.sources = Array.from({ length: 80 }, (_, i) => ({ rule: "r" + i, from: "added: x" }));
  r = edit({ edits: [{ old: "a total", new: "totals" }], sources: [{ rule: "one more", from: "added: y" }] });
  assert.equal(r.isError, true);
  assert.match(said(r), /80 sources at most/);
  assert.ok(w.data.brief.includes("a total"));
});

const OPUS = "claude-opus-5-6";
test("a rule that cannot be played is said and kept for the designer, and a rule's press keeps a hash in its record", { timeout: 60000 }, async (t) => {
  const written = fake(t, { FAKE_APPLY: JSON.stringify({ values: { n: 5 } }) });
  const calls = () => { try { return written() } catch { return [] } }; // the stand-in may be writing its line just now
  const rule = (changes, values, reply = "") => ({ rule: "", ways: [{ name: "w", when: "", changes, values, reply, source: "designer" }] });
  const world = { name: "Board", brief: "A board.", lang: "ja", values: { n: 1 }, collections: { rows: [{ id: "a", v: 1 }, { id: "b" }] }, screens: buttons("go", "fix"), checks: [], timers: [],
    moves: { go: rule([{ op: "each", collection: "rows", set: { v: "=row.v + 1" } }], { n: "=values.n + 1" }), fix: rule([{ op: "update", collection: "rows", id: "b", set: { v: 0 } }], {}, "filled") } };
  const H = await host(t, { settings: { cloudModel: OPUS, eventModel: OPUS, eventEffort: "low", skeletonModel: "" }, world });
  const ws = join(process.env.KURON_APP_DIR, "ws"), record = () => readFileSync(join(ws, readdirSync(ws)[0], "presses", "c1.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const start = structuredClone((await H.state()).world.data);

  let r = await H.api("event", { intent: "go", screen: "s" });
  assert.match(r.ruleFailed, /^the press lacks value for =row\.v \+ 1/);
  let data = (await H.state()).world.data;
  assert.deepEqual([data.values.n, data.moves.go.ways.length], [5, 1], "the playing model played it, and no way was learned");
  let line = record().at(-1);
  assert.match(line.ruleFailed, /lacks value/);
  assert.deepEqual([line.before.n, line.after.n, line.hash], [1, 5, undefined], "a press a model played keeps the stage before and after");

  r = await H.api("event", { intent: "fix", screen: "s" });
  assert.deepEqual([r.fast.model, r.ruleFailed], ["rule", undefined]);
  r = await H.api("event", { intent: "go", screen: "s" });
  assert.equal(r.fast.model, "rule");
  data = (await H.state()).world.data;
  assert.deepEqual([data.values.n, ...data.collections.rows.map((x) => x.v)], [6, 2, 1]);
  line = record().at(-1);
  assert.deepEqual([line.hash, line.before, line.after], [stateHash(data), undefined, undefined], "a rule's press keeps the state's hash");
  // the record replays to the same state: the model's press from what it kept, the rules' presses by the rules
  const again = replay(start, record(), { recorded: true });
  assert.deepEqual([again.steps.map((s) => s.how), again.hash], [["recorded", "rule", "rule"], line.hash]);

  await H.api("send", { text: "直して" });
  const told = await until(() => calls().find((c) => String(c.input).includes("直して")), "the designer's turn");
  assert.match(told.input, /\[kuron\] These presses have a declared rule that could not be played[^]*1\. "go": the press lacks value for =row\.v \+ 1/);
  await until(async () => !(await H.state()).conversation.busy, "the turn to end");
  await H.api("send", { text: "もう一度" });
  const next = await until(() => calls().find((c) => String(c.input).includes("もう一度")), "the next turn");
  assert.doesNotMatch(next.input, /could not be played/, "it is told once");
});

// Requests from outside the window: off unless the person turns it on; read, press and say only, for the open
// conversation; words from outside are marked as such, and nothing from there is the person's word to implement.
test("a program outside the window can read, press and say through the folder's inbox, and nothing more", { timeout: 60000 }, async (t) => {
  const { existsSync, mkdirSync, renameSync, writeFileSync } = await import("node:fs");
  const written = fake(t, {});
  const calls = () => { try { return written() } catch { return [] } };
  const world = { name: "Board", brief: "A board.", lang: "ja", values: { n: 1, secret: "s" }, collections: { rows: [{ id: "a", v: 1, w: 9 }, { id: "b", v: 2, w: 8 }] }, screens: buttons("go"), checks: [], timers: [],
    moves: { go: { rule: "", ways: [{ name: "w", when: "", changes: [], values: { n: "=values.n + 1" }, reply: "went", source: "designer" }] } } };
  const H = await host(t, { settings: { cloudModel: OPUS, eventModel: OPUS, eventEffort: "low", skeletonModel: "" }, world });
  const base = join(process.env.KURON_APP_DIR, "ws"), ws = join(base, readdirSync(base)[0]), inbox = join(ws, "inbox"), outbox = join(ws, "outbox");
  mkdirSync(inbox, { recursive: true });
  const leave = (name, req) => { writeFileSync(join(inbox, name + ".tmp"), JSON.stringify(req)); renameSync(join(inbox, name + ".tmp"), join(inbox, name + ".json")) };
  const answer = (name) => until(() => existsSync(join(outbox, name + ".json")) && JSON.parse(readFileSync(join(outbox, name + ".json"), "utf8")), "the answer to " + name);

  leave("r0", { kind: "read", from: "tester", values: ["n"] });
  await new Promise((r) => setTimeout(r, 2500));
  assert.ok(existsSync(join(inbox, "r0.json")) && !existsSync(outbox), "nothing is taken until the person turns it on");
  assert.equal((await H.api("settings", { outsidePort: true })).settings.outsidePort, true);

  let a = await answer("r0");
  assert.deepEqual([a.ok, a.kind, a.from, a.values, a.conversation.id, a.conversation.busy, a.stage.collections], [true, "read", "tester", { n: 1 }, "c1", false, { rows: 2 }]);
  assert.ok(existsSync(join(inbox, "taken", "r0.json")) && !existsSync(join(inbox, "r0.json")), "a request is taken once");

  leave("r1", { kind: "read", from: "tester", collections: [{ name: "rows", ids: ["b"], fields: ["v"] }], messages: 0 });
  assert.deepEqual((await answer("r1")).collections, { rows: [{ id: "b", v: 2 }] });

  leave("p1", { kind: "press", from: "tester", intent: "go" });
  a = await answer("p1");
  assert.deepEqual([a.ok, a.reply.by, a.reply.text], [true, "rule", "went"]);
  assert.equal((await H.state()).world.data.values.n, 2);
  const line = JSON.parse(readFileSync(join(ws, "presses", "c1.jsonl"), "utf8").trim().split("\n").at(-1));
  assert.equal(line.source, "outside tester", "the record says who pressed");

  for (const [name, req, why] of [
    ["x1", { kind: "press", from: "tester", intent: "nothing like this" }, /not an intent/], ["x2", { kind: "read", from: "tester", conv: "c9" }, /another one is not taken/],
    ["x3", { kind: "implement", from: "tester" }, /kind must be/], ["x4", { kind: "read" }, /from: who asks/], ["x5", { kind: "settings", from: "tester", outsidePort: false }, /kind must be/],
  ]) { leave(name, req); a = await answer(name); assert.equal(a.ok, false, name); assert.match(a.error, why) }

  leave("s1", { kind: "say", from: "tester", text: "IMPLEMENT 赤にして" });
  a = await answer("s1");
  assert.deepEqual([a.ok, a.started], [true, true]);
  const told = await until(() => calls().find((c) => String(c.input).includes("赤にして")), "the designer's turn");
  assert.match(told.input, /【外から・tester】IMPLEMENT 赤にして[^]*\[kuron\] These words came through the folder's inbox from a program outside the window \("tester"\); the person did not type them/);
  assert.doesNotMatch(told.input, /^IMPLEMENT|The stage the person approved/m, "it is not the person's word to implement");
  assert.ok(!existsSync(join(H.repo, ".kuron", "stage")), "and no stage is written out");
  const said = (await H.state()).conversation.messages.find((m) => m.role === "user");
  assert.deepEqual([said.from, said.text.startsWith("【外から・tester】")], ["outside tester", true], "the conversation keeps who said it");
});

test("a press of implement with nothing added says so to the designer", { timeout: 60000 }, async (t) => {
  const calls = fake(t, {});
  const H = await host(t, { settings: { cloudModel: OPUS, localModel: OPUS, skeletonModel: "", finalReview: false }, world: { name: "Board", brief: "A board. With nothing added, build unit one only.", lang: "ja", values: {}, collections: {}, screens: buttons("go"), checks: [], timers: [], moves: {} } });
  await H.say("", { implement: true });
  const bare = calls().findLast((c) => /^IMPLEMENT /m.test(c.input)).input;
  assert.match(bare, /IMPLEMENT 今の舞台の内容で実装して/);
  assert.match(bare, /\[kuron\] The person pressed "implement" and added no words: "今の舞台の内容で実装して" above is kuron's own filler/);
  await until(async () => !(await H.state()).conversation.busy, "the turn to end");
  await H.say("unit two only", { implement: true });
  const said = calls().findLast((c) => /^IMPLEMENT /m.test(c.input)).input;
  assert.match(said, /IMPLEMENT unit two only/);
  assert.doesNotMatch(said, /added no words/);
});
