// Check (kuron for Mac, fast mode): with the fast mode on, the event model first writes a playbook from the brief (the
// ways each plain intent can go, in the apply hand's shape); then a press the playbook knows is judged by the local
// decision model and changed through apply, without the event model. A low confidence, "other", a way whose changes do
// not fit (the world is left as it was), an intent that needs exactness, the fast mode off, or the decision model not
// running: the event model plays the press as before. The decision model is a stand-in server here (it answers what
// the check tells it) and claude a stand-in that writes the playbook (FAKE_PLAYBOOK). No model is called.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { macHost, until, world } from "./mac-setup.mjs";

let answer = { choice: "cancel", confidence: 0.92 };
const asked = [];
const d1 = createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    res.setHeader("content-type", "application/json");
    if (req.url === "/health") return res.end(JSON.stringify({ ok: true, model: "stand-in" }));
    asked.push(JSON.parse(body));
    res.end(JSON.stringify({ answers: { way: answer }, usage: { input_tokens: 60 }, ms: 4 }));
  });
});
await new Promise((ok) => d1.listen(0, "127.0.0.1", ok));

const playbook = {
  entries: [
    { intent: "取り消す", kind: "ui", rule: "取り消すと、その投稿は配信をやめ、状態が「取消」になる。", ways: [
      { name: "cancel", when: "配信中の投稿を取り消す", changes: JSON.stringify([{ op: "update", collection: "posts", id: "{item.id}", set: { active: false, state: "取消" } }]), values: JSON.stringify({ last: "{item.title}" }), reply: "「{item.title}」の配信を取り消しました" },
      { name: "broken", when: "ない投稿を指す", changes: JSON.stringify([{ op: "update", collection: "posts", id: "nope", set: { active: false } }]), values: JSON.stringify({ last: "壊れた" }), reply: "" },
    ] },
    { intent: "数える", kind: "exact", rule: "件数を数えて出す。" },
    { intent: "開く", kind: "ui", rule: "開く。", ways: [{ name: "bad", when: "いつも", changes: "this is not JSON", values: "{}" }] },
    { intent: "どこにもない", kind: "ui", rule: "舞台にない intent は捨てる。", ways: [{ name: "x", when: "x", changes: "[]", values: JSON.stringify({ last: "x" }) }] },
  ],
};
const page = `<div><button data-intent="取り消す">取り消す</button><button data-intent="数える">数える</button><button data-intent="開く">開く</button></div>`;
const H = await macHost(
  world({ brief: "近くの伝言板。取り消すと配信をやめる。数えると件数を出す。", values: { last: "", pg: page }, collections: { posts: [{ id: "p1", title: "臨時バス", active: true, state: "配信中" }] }, screens: [{ name: "A", device: "端末", frame: "website", parts: [{ kind: "page", value: "pg" }] }] }),
  { FAKE_PLAYBOOK: JSON.stringify(playbook) },
  { fastMode: true, fastPort: d1.address().port, fastPython: "/nonexistent/python", fastThreshold: 0.7 },
);
const wsDir = () => join(process.env.KURON_APP_DIR, "ws", readdirSync(join(process.env.KURON_APP_DIR, "ws"))[0]);
const W = () => JSON.parse(readFileSync(join(wsDir(), "worlds", "c1.json"), "utf8"));
const book = () => { const f = join(wsDir(), "playbooks", "c1.json"); return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null };
const presses = () => H.calls().filter((x) => x.role === "event").length;
const record = () => { const f = join(wsDir(), "presses", "c1.jsonl"); return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [] };
const item = { collection: "posts", id: "p1", title: "臨時バス", active: true };
try {
  // the first press: no playbook yet, so the event model plays it, and the playbook is written meanwhile
  let r = await H.press({ intent: "取り消す", screen: "A", item, inputs: {} });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(presses(), 1, "without a playbook the event model plays the press");
  const b = await until(book, 10000, "the playbook");
  assert.deepEqual(Object.keys(b.entries).sort(), ["取り消す", "数える", "開く"].sort(), "one entry per intent on the stage, nothing else");
  assert.equal(b.entries["取り消す"].kind, "ui");
  assert.deepEqual(b.entries["取り消す"].ways.map((w) => w.name), ["cancel", "broken"]);
  assert.equal(b.entries["数える"].kind, "exact");
  assert.equal(b.entries["開く"].kind, "exact", "a way that is not in the apply hand's shape is dropped, and with no way left the intent needs the event model");
  const wrote = H.calls().find((x) => x.role === null && x.input.includes("BRIEF:"));
  assert.ok(wrote && wrote.input.includes("取り消す") && wrote.input.includes("数える"), "the playbook is written from the brief and the stage's intents");
  // world back to delivered (the stand-in event model changed nothing)
  assert.equal(W().collections.posts[0].active, true);

  // a press the playbook knows: the decision model chooses the way, apply changes the world, no event model
  r = await H.press({ intent: "取り消す", screen: "A", item, inputs: {} });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(presses(), 1, "the event model is not called");
  assert.equal(asked.length, 1, "the decision model was asked once");
  const q = asked[0];
  assert.equal(q.state.rule, "取り消すと、その投稿は配信をやめ、状態が「取消」になる。", "it reads the rule of this intent only");
  assert.equal(q.state.press.item.title, "臨時バス", "and the press");
  assert.deepEqual(Object.keys(q.questions.way.criteria), ["cancel", "broken", "other"]);
  assert.equal(r.json.text, "「臨時バス」の配信を取り消しました", "the way's reply, filled from the item");
  assert.equal(r.json.fast?.way, "cancel");
  await until(() => W().collections.posts[0].active === false, 3000, "the post no longer delivered");
  assert.equal(W().collections.posts[0].state, "取消");
  assert.equal(W().values.last, "臨時バス", "a value filled from the item");
  const line = await until(() => record().find((x) => x.fast), 3000, "the press record of the fast press");
  assert.match(line.model, /^d1/, "the record names the decision model: " + line.model);
  assert.equal(line.fast.way, "cancel");
  assert.equal(line.before.posts[0].active, true);
  assert.equal(line.after.posts[0].active, false);

  // not sure enough → the event model
  answer = { choice: "cancel", confidence: 0.5 };
  const low = await H.press({ intent: "取り消す", screen: "A", item, inputs: {} });
  assert.equal(presses(), 2, "a low confidence goes to the event model");
  assert.equal(low.json.fastTried?.reason, "not sure enough", "the page is told why: " + JSON.stringify(low.json.fastTried));
  // none of the ways → the event model
  answer = { choice: "other", confidence: 0.95 };
  await H.press({ intent: "取り消す", screen: "A", item, inputs: {} });
  assert.equal(presses(), 3, "\"other\" goes to the event model");
  // a way whose changes do not fit: nothing of it stays, and the event model plays the press
  answer = { choice: "broken", confidence: 0.95 };
  await H.press({ intent: "取り消す", screen: "A", item, inputs: {} });
  assert.equal(presses(), 4, "a way the hand refuses goes to the event model");
  await new Promise((ok) => setTimeout(ok, 400));
  assert.equal(W().values.last, "臨時バス", "the part of the refused way that fitted was taken back");
  // an intent that needs exactness, and one whose ways were dropped: the event model, without asking the decision model
  const n = asked.length;
  await H.press({ intent: "数える", screen: "A", inputs: {} });
  await H.press({ intent: "開く", screen: "A", inputs: {} });
  assert.equal(presses(), 6);
  assert.equal(asked.length, n, "the decision model is not asked for them");
  // the fast mode off (the default): the event model, and the decision model is not asked
  const off = await fetch("http://127.0.0.1:" + H.host.port + "/api/app/settings", { method: "POST", headers: { "x-kuron-token": H.host.token, "content-type": "application/json" }, body: JSON.stringify({ fastMode: false }) });
  assert.equal((await off.json()).settings.fastMode, false);
  answer = { choice: "cancel", confidence: 0.95 };
  await H.press({ intent: "取り消す", screen: "A", item, inputs: {} });
  assert.equal(presses(), 7);
  assert.equal(asked.length, n, "with the fast mode off the decision model is not asked");
  // on again, but the decision model is not running (and cannot be started): the event model plays, nothing breaks
  await fetch("http://127.0.0.1:" + H.host.port + "/api/app/settings", { method: "POST", headers: { "x-kuron-token": H.host.token, "content-type": "application/json" }, body: JSON.stringify({ fastMode: true }) });
  await new Promise((ok) => d1.close(ok));
  r = await H.press({ intent: "取り消す", screen: "A", item, inputs: {} });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(presses(), 8, "without the decision model the event model plays the press");
  console.log("mac-fast: ok");
} finally {
  H.close();
  H.remove();
  d1.close();
}
process.exit(0);
