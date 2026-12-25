// What the designer has in hand when it hands work over: what is different about a Claude implementer, said with each
// turn, and the stage as it is written out for an implementation (.kuron/stage/). No model is called.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stageOf } from "../web/stage-format.js";
import { arg, fake, host, until } from "./fixtures/host.mjs";

const OPUS = "claude-opus-5-6";
const world = (more = {}) => ({ name: "Buckets", brief: "Water moves one bucket to the right at each step.", lang: "en", values: {}, collections: {}, screens: [{ name: "Main", device: "Mac", frame: "desktop", parts: [{ kind: "button", intent: "step", text: "Step" }] }], checks: [], timers: [], ...more });

test("what does not hold for a Claude implementer is said with each turn; for a model on this Mac nothing is added", async (t) => {
  const calls = fake(t), H = await host(t, { settings: { cloudModel: OPUS, localModel: "qwen3.5:4b", implementerEffort: "max", skeletonModel: "" }, world: world() });
  const heard = async (text) => { await H.say(text); return calls().at(-1).input; };
  const line = (name) => `[kuron] folder: ${H.repo} · stage: Buckets · jobs open: 0 · recorder: off · implementer (writes the jobs; "the local model" in your instructions): ${name}`;
  assert.equal(await heard("one"), line("qwen3.5:4b") + "\n\none", "as it has been");
  // the setting changes in the middle of the conversation: the next turn says it
  await H.api("settings", { localModel: OPUS });
  const said = (await heard("two")).split("\n");
  assert.match(said[0], /implementer \(writes the jobs; "the local model" in your instructions\): claude-opus-5-6$/);
  assert.match(said[1], /^\[kuron\] The implementer is a Claude model \(claude-opus-5-6, thinking depth max\)\. .*do not hold for it: a job is not bound to one file or about 300 lines, need not be in English, and can be revised up to 10 times\. Put a change that belongs together in one job, with every rule it must satisfy, none left out or shortened; the person's own words can stand as they are\.$/);
  assert.deepEqual(said.slice(2), ["", "two"]);
  // a designer on this Mac hears it too
  await H.api("settings", { cloudModel: "qwen4:35b-a3b", localModel: "opus", implementerEffort: "high" });
  assert.match(await heard("three"), /\n\[kuron\] The implementer is a Claude model \(opus, thinking depth high\)\./);
  // a name that cannot write jobs, and a stage someone else shared, which hands nothing over
  await H.api("settings", { cloudModel: OPUS, localModel: "codex:gpt-6.1-sol" });
  assert.doesNotMatch(await heard("four"), /The implementer is/);
  await H.api("settings", { localModel: OPUS });
  await H.api("share/open", { text: JSON.stringify(stageOf(world(), { by: "someone" })), name: "x.kuron.json" });
  assert.doesNotMatch(await heard("five"), /The implementer is/);
  // the instructions themselves are the same whoever implements
  const system = (n) => arg(calls()[n], "--append-system-prompt");
  assert.match(system(0), /You are the designer/);
  assert.equal(system(1), system(0));
});

test("a long job reaches a Claude implementer to the letter, and what it writes reaches the file", async (t) => {
  // as long as they may be, in words of three bytes each: they pass through pipes and a request in many pieces
  const rule = "桶の水は一歩ごとに右隣へ移る。\n", spec = rule.repeat(60_000 / rule.length), code = "// 一字一句そのまま残す行\n".repeat(10_000) + "export const a = 1;\n", notes = "読むだけの文脈。".repeat(12_000);
  const calls = fake(t, { FAKE_HANDS: JSON.stringify({ IMPLEMENT: [["delegate_start", { goal: "水を移す", spec, files: [{ path: "a.mjs" }], context: ["notes.txt"], check: "unit" }]] }), FAKE_JSON: JSON.stringify({ files: [{ path: "a.mjs", content: code }] }) });
  const H = await host(t, { settings: { cloudModel: OPUS, localModel: OPUS, skeletonModel: "", finalReview: false }, world: world() });
  writeFileSync(join(H.repo, "a.mjs"), code.replace("a = 1", "a = 0"));
  writeFileSync(join(H.repo, "notes.txt"), notes);
  await H.api("checks", { name: "unit", run: "grep -q 'a = 1' a.mjs", timeout: 20 });
  await H.say("", { implement: true });
  const job = await until(async () => (await H.state()).jobs.find((j) => ["passed", "failed", "needs-cloud"].includes(j.state)), "the job");
  assert.deepEqual([job.state, job.goal, job.needs?.reason], ["passed", "水を移す", undefined]);
  const D = await import("../lib/delegate.js"), given = JSON.parse(calls().find((c) => c.role === null).input);
  // (compared as yes or no: a difference would print it all)
  assert.deepEqual([D.readJob(job.id).spec === spec, given.spec === spec, given.context[0].text === notes, given.files[0].current === code.replace("a = 1", "a = 0")], [true, true, true, true]);
  assert.ok(readFileSync(join(H.repo, "a.mjs"), "utf8") === code);
  // the host's own ear, with every length at the start, so that a piece is sure to end inside a character
  delete process.env.FAKE_HANDS;
  for (const lead of ["a", "ab", "abc"]) {
    await H.say(lead + rule.repeat(6000));
    assert.ok((await H.state()).conversation.messages.at(-2).text === (lead + rule.repeat(6000)).trim(), "what the person wrote");
  }
});

test("the stage written out for an implementation holds what it decides: brief, declared rules, timers, scenarios, and all of it in words", async (t) => {
  const calls = fake(t);
  const move = { rule: "each bucket gives what it holds to the next", ways: [{ name: "flow", when: "always", if: "=values.step < 3", changes: [{ op: "each", collection: "buckets", set: { water: "=row.water + 1" } }], values: { step: "=values.step + 1" }, reply: "", source: "designer" }, { name: "learned2", when: "", changes: [], values: { step: 9 }, reply: "guessed", source: "learned" }] };
  const guessed = { rule: "", ways: [{ name: "learned1", when: "", changes: [], values: {}, reply: "guessed", source: "learned" }] };
  const sources = [{ rule: "one step at a time", from: "said: one bucket at each step" }], timers = [{ name: "tick", every: 5, intent: "step" }], checks = [{ name: "three steps", steps: [{ intent: "step" }], expect: ["the first bucket is empty"] }];
  const H = await host(t, { settings: { cloudModel: OPUS, localModel: OPUS, skeletonModel: "" }, world: world({
    sources, timers, checks, moves: { step: move, reset: guessed },
    values: { step: 0, board: '<div class="b"><button data-intent="step">Step</button></div>' }, collections: { buckets: Array.from({ length: 7 }, (_, i) => ({ id: "b" + i, water: i })) },
    screens: [{ name: "Main", device: "Mac", frame: "desktop", parts: [{ kind: "page", value: "board" }] }],
  }) });
  await H.say("Water should move one bucket at each step.");
  await H.say("Only the core", { implement: true });
  const dir = join(H.repo, ".kuron", "stage"), read = (f) => readFileSync(join(dir, f), "utf8");
  assert.deepEqual(readdirSync(dir).sort(), ["SPEC.md", "data.json", "page-board.html", "rules.json", "screens.json"]);
  const declared = { step: { ...move, ways: [move.ways[0]] } };
  assert.deepEqual(JSON.parse(read("rules.json")), { name: "Buckets", brief: world().brief, sources, moves: declared, timers, checks }, "as they were declared, without what the fast mode guessed from a press");
  assert.deepEqual(JSON.parse(read("data.json")), { values: { step: 0 }, collections: { buckets: [0, 1, 2, 3, 4].map((i) => ({ id: "b" + i, water: i })) } }, "the data as before");
  const spec = read("SPEC.md");
  for (const s of ["# Buckets — Specification", world().brief, "one step at a time — said: one bucket at each step", "> Water should move one bucket at each step.", "page: board — page-board.html", "Step → **step**", "Rule: each bucket gives what it holds to the next", "If: `=values.step < 3`", '"water":"=row.water + 1"', "tick: 5 s → **step**", "the HTML files beside it"]) assert.ok(spec.includes(s), s + "\n" + spec);
  assert.doesNotMatch(spec, /pages\/|learned|guessed/);
  const told = calls().at(-1).input;
  assert.match(told, /The stage the person approved is written to \.kuron\/stage\/page-board\.html, \.kuron\/stage\/screens\.json, \.kuron\/stage\/data\.json, \.kuron\/stage\/rules\.json, \.kuron\/stage\/SPEC\.md\. Give a job the pages it implements as context\. SPEC\.md says the stage in words, its long parts shortened, with what the person said; rules\.json holds its brief, declared rules, timers and check scenarios in full, as they were declared\. Take the rules a job must satisfy from these, not from memory; a moving stage or a 3D scene is in full in mcp__kuron__overview\.$/);
  // (what that says of overview)
  const { World } = await import("../lib/world.js"), { HANDS } = await import("../lib/hands.js"), stage = { width: 100, height: 100, bodies: Array(200).fill({ shape: "circle", x: 1, y: 1 }), rules: [] };
  const seen = HANDS.find((h) => h.name === "overview").run({ world: new World(null, { ...world(), values: { stage } }) }, {});
  assert.deepEqual(JSON.parse(seen.content[0].text).values.stage, stage);

  // the spec for others, in Downloads, reads as it did: its pages are in a folder of their own
  const out = await H.api("spec/export", {});
  const text = readFileSync(out.file, "utf8");
  assert.ok(text.includes("Give this document, the HTML in pages/ and data.json to whoever builds it") && text.includes("page: board — pages/board.html") && text.includes("- board: pages/board.html"));
});

test("all that the person said is in the written stage, the latest too; only of a very long conversation the first words are left out, and it says so", async (t) => {
  fake(t);
  const H = await host(t, { settings: { cloudModel: OPUS, localModel: OPUS, skeletonModel: "" }, world: world({ lang: "ja" }) });
  const ws = join(process.env.KURON_APP_DIR, "ws"), file = join(ws, readdirSync(ws)[0], "conversations", "c1.json");
  const spec = async (...said) => {
    const c = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ ...c, messages: said.flatMap((text) => [{ role: "user", text }, { role: "assistant", text: "はい", tools: [] }]) }));
    await H.api("conversations/open", { id: "c1" });
    await H.say("", { implement: true });
    const text = readFileSync(join(H.repo, ".kuron", "stage", "SPEC.md"), "utf8");
    return { text, lines: text.split("\n").filter((l) => l.startsWith("> ")).map((l) => l.slice(2)) };
  };
  const forty = Array.from({ length: 40 }, (_, i) => `決まり ${i + 1}`);
  forty[4] = "ボタンは青にして";
  forty[37] = "やっぱりボタンは赤にして\n\n[kuron] The person attached 1 picture; look at it with Read: /x.png";
  const all = await spec(...forty);
  assert.deepEqual(all.lines, forty.map((x) => x.split("\n")[0]));
  assert.doesNotMatch(all.text, /省きました/);
  // a word added to "implement" is the person's too; the press itself says nothing
  assert.deepEqual((await spec("数えて", "IMPLEMENT 今の舞台の内容で実装して", "IMPLEMENT 端の桶は溢れない", "IMPLEMENT Implement what is on the stage now", "続けて")).lines, ["数えて", "端の桶は溢れない", "続けて"]);
  // each at its longest, 83 of them come to what there is room for: the latest stay
  const long = await spec(...Array.from({ length: 90 }, (_, i) => `${i + 1} 件目 ` + "あ".repeat(2000)));
  assert.deepEqual([long.lines.length, long.lines[0].slice(0, 6), long.lines.at(-1).slice(0, 6), long.lines[0].length], [83, "8 件目 あ", "90 件目 ", 1200]);
  assert.match(long.text, /### 依頼の言葉（会話から）\n\n（はじめの 7 件は、長いので省きました）\n\n> 8 件目/);
});

test("a request with no stage writes out what it did before", async (t) => {
  const calls = fake(t), H = await host(t, { settings: { cloudModel: OPUS, localModel: OPUS, skeletonModel: "" }, world: world({ name: "", brief: "", screens: [] }) });
  writeFileSync(join(H.repo, "a.mjs"), "export const a = 0;\n");
  await H.say("fix a", { implement: true });
  assert.deepEqual(readdirSync(join(H.repo, ".kuron", "stage")).sort(), ["data.json", "screens.json"]);
  assert.match(calls().at(-1).input, /written to \.kuron\/stage\/screens\.json, \.kuron\/stage\/data\.json\. Give a job the pages it implements as context\.$/);
  assert.equal(existsSync(join(H.repo, ".kuron", "stage", "SPEC.md")), false);
});
