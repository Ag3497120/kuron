// Working beside the designer: words written while it speaks, what can be done after a reply that did not end, the stage
// put back to before a message, Esc and the arrows. No model is called.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fake, host, sleep, until } from "./fixtures/host.mjs";
import { page } from "./fixtures/page.mjs";

const world = (more = {}) => ({ name: "w", brief: "b", values: { n: 1 }, collections: {}, screens: [{ name: "S", device: "Mac", frame: "desktop", parts: [{ kind: "button", text: "足す", intent: "add one" }] }], timers: [], checks: [], moves: {}, ...more });
const set = (n) => ["apply", { values: { n } }];
const idle = (H, n) => until(async () => { const { conversation: c } = await H.state(); return !c.busy && c.messages.length >= n && c }, "the conversation to rest");
const people = (c) => c.messages.filter((m) => m.role === "user").map((m) => m.text);

test("words written during a reply go together when it ends, in their order", async (t) => {
  const calls = fake(t, { FAKE_HANDS: JSON.stringify({ SLOW: [["sleep", 1500]] }) }), H = await host(t, { world: world() });
  await H.api("send", { text: "SLOW" });
  assert.match((await H.api("send", { text: "plain" })).error, /前の返答を待っています/, "a sender that does not ask for a place is refused, as before");
  assert.deepEqual([await H.api("send", { text: "one", queue: true }), await H.api("send", { text: "two", queue: true }), await H.api("send", { text: "three", queue: true })], [{ queued: 1 }, { queued: 2 }, { queued: 3 }]);
  const { queue } = (await H.state()).conversation;
  assert.deepEqual(await H.api("queue", { action: "drop", id: queue[1].id }), { left: 2 });
  const c = await idle(H, 4);
  assert.deepEqual([people(c), c.queue], [["SLOW", "one\n\nthree"], []]);
  assert.equal(calls().filter((x) => x.role === "chat").length, 2, "one turn for both");
  assert.match((await H.api("send", { text: " ", queue: true })).error, /空の発言です/);
});

test("after a stop they wait for the person, who sends or drops them; a new message does not take them along", async (t) => {
  fake(t, { FAKE_HANDS: JSON.stringify({ SLOW: [["sleep", 60000]] }) });
  const H = await host(t, { world: world() });
  await H.api("send", { text: "SLOW" });
  await H.api("send", { text: "later", queue: true });
  await H.api("stop", { what: "reply" });
  let c = await idle(H, 2);
  await sleep(100);
  c = (await H.state()).conversation;
  assert.deepEqual([people(c), c.queue.map((q) => q.text), c.queueHeld, c.busy], [["SLOW"], ["later"], "stopped", false]);
  await H.api("rename", {}); // nothing
  await H.api("send", { text: "HELLO" });
  c = await idle(H, 4);
  assert.deepEqual([people(c).length, c.queue.length, c.queueHeld], [2, 1, "stopped"]);
  assert.deepEqual(await H.api("queue", { action: "send" }), { sent: 1 });
  c = await idle(H, 6);
  assert.deepEqual([people(c)[2], c.queue, c.queueHeld], ["later", [], null]);
});

test("a question of the designer holds them too: they were not written as its answer", async (t) => {
  fake(t, { FAKE_HANDS: JSON.stringify({ ASK: [["ask_person", { question: "which?", options: ["a", "b"] }], ["sleep", 300]] }) });
  const H = await host(t, { world: world() });
  await H.api("send", { text: "ASK" });
  await H.api("send", { text: "more", queue: true });
  const c = await idle(H, 3);
  assert.deepEqual([c.messages.at(-1).role, c.queue.length, c.queueHeld], ["ask", 1, "asked"]);
});

test("a stopped reply goes on from where it stands, or is asked again on the stage as it was before", async (t) => {
  const calls = fake(t, { FAKE_HANDS: JSON.stringify({ MAKE: [set(5), ["sleep", 60000]] }) }), H = await host(t, { world: world() });
  assert.match((await H.api("retry", { mode: "again" })).error, /やり直す返答がありません/);
  const cut = async () => { await until(async () => (await H.state()).world.data.values.n === 5, "its first step"); await H.api("stop", { what: "reply" }); return idle(H, 2) };
  await H.api("send", { text: "MAKE" });
  await cut();
  assert.equal((await H.state()).world.data.values.n, 5, "a stop leaves the stage where the designer was");
  await H.api("retry", { mode: "again" });
  let s = await H.state();
  assert.equal(s.conversation.busy, true);
  await until(() => calls().filter((x) => x.input).length === 2, "the second turn");
  await cut();
  const second = calls().filter((x) => x.input)[1].input;
  assert.match(second, /MAKE/);
  assert.match(second, /The person asks this again/);
  s = await H.state();
  const [first, again] = s.conversation.messages.filter((m) => m.role === "user");
  const at = (id) => JSON.parse(readFileSync(join(process.env.KURON_APP_DIR, "ws", readdirSync(join(process.env.KURON_APP_DIR, "ws"))[0], "before", "c1", id + ".json"), "utf8")).values.n;
  assert.deepEqual([at(first.stage), at(again.stage)], [1, 1], "both began on the same stage");
  process.env.FAKE_HANDS = JSON.stringify({ 'pressed "continue"': [set(6)] });
  await H.api("retry", { mode: "continue", text: "続けて" });
  const c = await idle(H, 6);
  assert.match(people(c)[2], /^続けて\n\n\[kuron\] The person pressed "continue": your last turn did not end/);
  assert.equal((await H.state()).world.data.values.n, 6);
  await H.say("", { implement: true });
  const spec = readFileSync(join(H.repo, ".kuron", "stage", "SPEC.md"), "utf8");
  assert.deepEqual(spec.split("\n").filter((l) => l.startsWith("> ")), ["> MAKE"], "in the written stage a press of continue or try again is no new word of theirs");
  assert.match((await H.api("retry", { mode: "continue" })).error, /やり直す返答がありません/, "one that ended well has nothing to go on with");
});

test("a turn that the app was closed on is told when the conversation is opened, and can go on", async (t) => {
  fake(t);
  const H = await host(t, { world: world() }), ws = join(process.env.KURON_APP_DIR, "ws"), file = join(ws, readdirSync(ws)[0], "conversations", "c1.json");
  const c = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...c, messages: [{ role: "user", text: "作って" }], turn: { at: "2026-12-28T00:00:00.000Z" }, queue: [{ id: "a", text: "x" }] }));
  await H.again();
  const now = (await H.state()).conversation;
  assert.deepEqual([now.messages.at(-1).error, now.queueHeld, now.busy], ["返答の途中で kuron が閉じました", "stopped", false]);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).turn, undefined);
  await H.api("retry", { mode: "continue" });
  assert.equal((await idle(H, 4)).messages.at(-1).error, undefined);
});

test("the stage goes back to before a message and forward again; the designer hears of it; the last ten are kept", async (t) => {
  const calls = fake(t, { FAKE_HANDS: JSON.stringify(Object.fromEntries(Array.from({ length: 12 }, (_, i) => ["SET" + i + ".", [set(100 + i)]]))) }), H = await host(t, { world: world() }), n = async () => (await H.state()).world.data.values.n;
  await H.say("SET0.");
  await H.say("SET1.");
  const [first] = (await H.state()).conversation.messages;
  const { back } = await H.api("rewind", { id: first.stage });
  assert.equal(await n(), 1);
  assert.equal((await H.state()).conversation.messages.at(-1).text, "舞台を、発言「SET0.」の前の状態に戻しました。");
  await H.api("rewind", { id: back });
  assert.deepEqual([await n(), (await H.state()).conversation.messages.at(-1).text], [101, "舞台を、戻す前の状態にしました。"]);
  await H.say("SET2.");
  assert.match(calls().filter((x) => x.input).at(-1).input, /The person put the stage back to how it stood earlier/);
  assert.equal(await n(), 102);
  await H.say("SET3.");
  assert.doesNotMatch(calls().filter((x) => x.input).at(-1).input.split("SET3.")[1], /put the stage back/, "told once");
  for (let i = 4; i < 12; i++) await H.say(`SET${i}.`);
  const { conversation: c } = await H.state();
  assert.equal(c.stages.length, 10);
  assert.ok(!c.stages.includes(first.stage) && c.stages.includes(c.messages.findLast((m) => m.role === "user").stage));
  assert.match((await H.api("rewind", { id: first.stage })).error, /もう残っていません/);
  assert.match((await H.api("rewind", { id: "../../c1" })).error, /もう残っていません/);
});

/* ---------- the page ---------- */
const hostOf = (S) => async (path) => Response.json(path === "/api/app/state" ? { settings: { cloudModel: "opus", localModel: "opus", recent: [] }, folder: { path: "/f", name: "f" }, conversations: [{ id: "c1", title: "t" }], conversation: { id: "c1", title: "t", usage: {}, busy: false, queue: [], stages: [], ...S.c }, playing: S.playing || [], world: null, scene: null, jobs: [], checks: {}, vision: null } : /rewind\/look/.test(path) ? { changes: [{ what: "screen", name: "S", how: "gone" }] } : {});
const key = (P, k, on = P.$("#ask"), more = {}) => on.dispatchEvent(new P.window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...more }));
const posts = (P, path) => P.calls.filter((c) => c.path === "/api/app/" + path).map((c) => c.body);

test("the page: the line of waiting words, continue and try again under the last failed reply only, the way back", async (t) => {
  const failed = { role: "assistant", text: "", tools: [], error: "止めました" };
  const S = { c: { stages: ["s1"], messages: [{ role: "user", text: "a", stage: "s1" }, failed, { role: "user", text: "b", stage: "gone" }, failed], queue: [{ id: "q1", text: "次はこれ" }], queueHeld: "stopped" } };
  const P = await page(t, hostOf(S)), all = (s) => [...P.window.document.querySelectorAll(s)];
  assert.deepEqual(all(".after-error").map((r) => [...r.children].map((b) => b.textContent)), [["続ける", "やり直す"]]);
  all(".after-error button")[0].click();
  await until(() => posts(P, "retry").length, "the press");
  assert.deepEqual(posts(P, "retry"), [{ mode: "continue", text: "続けて" }]);
  assert.deepEqual(all(".stage-back").map((b) => b.hidden), [false, true], "only where the stage is still kept");
  all(".stage-back")[0].click();
  await until(() => P.$("#before").open, "what it would change, said first");
  assert.equal(posts(P, "rewind").length, 0);
  P.$("#before-go").click();
  await until(() => posts(P, "rewind").length, "the press");
  assert.deepEqual(posts(P, "rewind"), [{ id: "s1" }]);
  assert.equal(P.$("#queue b").textContent, "返答を止めたので、送らずに待っています");
  P.$("#ask").value = "いま書いている";
  [...all("#queue button")].find((b) => b.textContent === "書き直す").click();
  await until(() => posts(P, "queue").length, "the press");
  assert.deepEqual([posts(P, "queue"), P.$("#ask").value], [[{ action: "drop", id: "q1" }], "次はこれ\n\nいま書いている"]);
  await sleep(100); // what the presses set off reads the state once more
});

test("the page: Esc stops the reply, then what is played, and nothing while Japanese is composed or on the stage; the arrows recall", async (t) => {
  const S = { c: { busy: true, messages: [{ role: "user", text: "はじめ" }, { role: "assistant", text: "x", tools: [] }, { role: "user", text: "つぎ\n\n[kuron] note" }, { role: "user", text: "外の", from: "outside X" }] }, playing: [{ what: "press", conv: "c1" }] };
  const P = await page(t, hostOf(S));
  key(P, "Escape", P.$("#ask"), { isComposing: true });
  key(P, "Escape", P.$("#view-area"));
  assert.deepEqual(posts(P, "stop"), []);
  key(P, "Escape");
  assert.deepEqual(posts(P, "stop"), [{ what: "reply" }]);
  assert.equal(P.$("#send").textContent, "次に送る");
  S.c.busy = false;
  P.tell({ type: "chat-done", conv: "c1" });
  await until(() => P.$("#send").textContent === "送る", "the end");
  key(P, "Escape");
  assert.deepEqual(posts(P, "stop").at(-1), { what: "play" });
  const at = (k) => (key(P, k), P.$("#ask").value);
  assert.deepEqual([at("ArrowUp"), at("ArrowUp"), at("ArrowUp"), at("ArrowDown"), at("ArrowDown")], ["つぎ", "はじめ", "はじめ", "つぎ", ""]);
  P.$("#ask").value = "自分の";
  assert.equal(at("ArrowUp"), "自分の", "what is being written is never replaced");
});

test("the page: in English none of it is left in Japanese but the person's words", async (t) => {
  const japanese = /[\u3040-\u30ff\u3400-\u9fff]/, failed = { role: "assistant", text: "x", tools: [], error: "返答の途中で kuron が閉じました" };
  for (const queueHeld of [null, "stopped", "failed", "asked", "elsewhere", "edits"]) {
    const S = { c: { stages: ["s", "k"], queueHeld, queue: [{ id: "q", text: "x" }, { id: "p", text: "", images: ["a"] }], messages: [{ role: "user", text: "a\n\n[kuron] The person asks this again: x", stage: "s" }, { role: "kuron", text: "舞台を、発言「abc」の前の状態に戻しました。", back: "k" }, { role: "kuron", text: "舞台を、戻す前の状態にしました。" }, failed] } };
    const P = await page(t, hostOf(S), { lang: "en" });
    await sleep(20);
    P.$(".queue-text:last-of-type");
    for (const s of ["#queue .queue-head", "#queue li button", "#messages", ".after-error", "#send"]) for (const n of P.window.document.querySelectorAll(s)) assert.doesNotMatch(n.textContent, japanese, s);
    for (const n of P.window.document.querySelectorAll(".after-error button, .stage-back, #send")) assert.doesNotMatch(n.title, japanese);
  }
});
