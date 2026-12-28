// What is told before it is done, and what the jobs rest on, at the host. No model is called.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fake, host, until } from "./fixtures/host.mjs";
import { between, declaredHash } from "../lib/app/basis.js";

const screen = (name, more = []) => ({ name, device: "Mac", frame: "desktop", parts: [{ kind: "button", text: "足す", intent: "add one" }, ...more] });
const world = (more = {}) => ({ name: "棚", brief: "b", values: { n: 1 }, collections: { items: [{ id: "a" }] }, screens: [screen("S")], timers: [], checks: [], moves: {}, ...more });

test("what differs between two stands of a stage is named, and pressing about is not a change of what is declared", () => {
  const a = world(), b = world({ values: { n: 2 }, collections: { items: [{ id: "a" }, { id: "b" }] }, screens: [screen("S", [{ kind: "text", text: "x" }]), screen("T")], brief: "c" });
  assert.deepEqual(between(a, a), []);
  assert.deepEqual(between(b, a), [
    { what: "screen", name: "S", how: "changed" }, { what: "screen", name: "T", how: "gone" },
    { what: "rows", name: "items", how: "changed", from: 2, to: 1 }, { what: "value", name: "n", how: "changed", from: "2", to: "1" }, { what: "brief", name: "", how: "changed" }]);
  assert.equal(declaredHash(a), declaredHash({ ...a, values: { n: 9 }, collections: { items: [] } }));
  assert.notEqual(declaredHash(a), declaredHash(b));
});

test("what going back would change is told without changing it", async (t) => {
  fake(t, { FAKE_HANDS: JSON.stringify({ TWO: [["apply", { values: { n: 2 } }]] }) });
  const H = await host(t, { world: world() });
  await H.say("TWO");
  const { conversation: c } = await H.state();
  assert.deepEqual((await H.api("rewind/look?id=" + c.stages[0])).changes, [{ what: "value", name: "n", how: "changed", from: "1", to: "2" }].map((x) => ({ ...x, from: "2", to: "1" })));
  assert.equal((await H.state()).world.data.values.n, 2, "only looked at");
  assert.match((await H.api("rewind/look?id=nothere")).error, /もう残っていません/);
  assert.match((await H.api("rewind/look?id=" + encodeURIComponent("../../settings"))).error, /もう残っていません/);
});

test("where a spec would go and what is in it is told before a file is written", async (t) => {
  fake(t);
  const H = await host(t, { world: world() }), look = await H.api("spec/look");
  assert.deepEqual([look.screens, look.rules, look.rows, look.said], [1, 0, 1, 0]);
  assert.match(look.path, /棚 spec$/);
  assert.equal(existsSync(look.path), false);
  assert.equal((await H.api("spec/export", {})).path, look.path, "the place that was named");
  assert.ok(existsSync(look.path));
});

test("the basis is the stage 'implement' was pressed on: it stays when the stage is pressed about, and says when the stage has changed", async (t) => {
  fake(t, { FAKE_HANDS: JSON.stringify({ PRESS: [["apply", { values: { n: 5 } }]], CHANGE: [["edit_brief", { edits: [{ old: "b", new: "c" }] }]] }) });
  const H = await host(t, { world: world() });
  const look = await H.api("implement/look");
  assert.deepEqual(look.counts, { screens: 1, presses: 1, rules: 0, tables: 0 });
  assert.deepEqual(look.untried, ["add one"]);
  assert.equal((await H.state()).conversation.basis, null);
  await H.say("go", { implement: true });
  let b = (await H.state()).conversation.basis;
  assert.deepEqual([b.screens, b.changed], [1, false]);
  await H.say("PRESS");
  assert.equal((await H.state()).conversation.basis.changed, false);
  await H.say("CHANGE");
  assert.equal((await H.state()).world.data.brief, "c");
  assert.equal((await H.state()).conversation.basis.changed, true);
});

test("the tables kept with the stage are played again from the screen, on a copy, and say which holds", async (t) => {
  fake(t);
  const moves = { "add one": { ways: [{ do: [{ op: "add", path: "n", by: 1 }] }] } };
  const H = await host(t, { world: world({ probes: [{ name: "none", presses: [] }] , moves }) }), { tables } = await H.api("tables/play", {});
  assert.deepEqual(tables, [{ name: "none", presses: 0, state: "holds" }]);
  assert.equal((await H.state()).world.data.values.n, 1);
});

/* ---------- how a job is checked ---------- */
test("a check may be named in any language and removed; a name that is no name says so", async (t) => {
  fake(t);
  const H = await host(t);
  for (const name of ["単体テスト", "cafe\u0301", "e2e 1"]) assert.equal((await H.api("checks", { name, run: "npm test" })).error, undefined, name);
  assert.deepEqual(Object.keys((await H.state()).checks), ["単体テスト", "café", "e2e 1"]);
  for (const name of ["", " ", "../x", "-x", "constructor", "__proto__", "x".repeat(42)]) assert.match((await H.api("checks", { name, run: "true" })).error, /名前は、文字か数字で始まる/, name);
  assert.match((await H.api("checks", { name: "a", run: " " })).error, /走らせるコマンド/);
  await H.api("checks", { remove: "単体テスト" });
  assert.deepEqual(Object.keys((await H.state()).checks), ["café", "e2e 1"]);
});

test("an emptied checks file holds no checks; a broken one is said, and is not written over", async (t) => {
  fake(t);
  const H = await host(t), file = join(H.repo, ".kuron", "checks.json");
  mkdirSync(join(H.repo, ".kuron"), { recursive: true });
  writeFileSync(file, "");
  assert.deepEqual([(await H.state()).checks, (await H.state()).checksTrouble], [{}, null]);
  await H.api("checks", { name: "a", run: "true" });
  assert.deepEqual(Object.keys((await H.state()).checks), ["a"]);
  writeFileSync(file, '{"checks": {');
  const S = await H.state();
  assert.deepEqual(S.checks, {});
  assert.ok(S.checksTrouble);
  assert.match((await H.api("checks", { name: "b", run: "true" })).error, /読めないので、足していません/);
  assert.equal(readFileSync(file, "utf8"), '{"checks": {');
});

test("the designer proposes a check, and only the person's press makes it one, as the person left it", async (t) => {
  fake(t, { FAKE_HANDS: JSON.stringify({ PROPOSE: [["ask_check", { name: "単体", run: "npm test", why: "package.json の test です" }]] }) });
  const H = await host(t, { world: world() });
  await H.say("PROPOSE");
  let S = await H.state(), ask = S.conversation.messages.at(-1);
  assert.deepEqual([ask.role, ask.check, S.checks], ["ask", { name: "単体", run: "npm test", timeoutSec: 300 }, {}], "shown, not allowed");
  const answered = (n) => until(async () => { const { conversation: c } = await H.state(); return !c.busy && c.messages.length >= n }, "the answer to go to the designer");
  assert.equal((await H.api("checks/answer", { at: ask.at, allow: true, run: "npm test -- --quiet" })).ok, true);
  await answered(5);
  S = await H.state();
  assert.equal(S.checks.単体.run, "npm test -- --quiet");
  assert.match((await H.api("checks/answer", { at: ask.at, allow: true })).error, /もう答えています/);
  await H.api("checks", { remove: "単体" });
  await H.say("PROPOSE");
  ask = (await H.state()).conversation.messages.at(-1);
  await H.api("checks/answer", { at: ask.at, allow: false });
  await answered((await H.state()).conversation.messages.length + 1);
  assert.deepEqual((await H.state()).checks, {});
  assert.ok(readdirSync(H.repo).length >= 0);
});
