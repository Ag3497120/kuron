// The stage as the window draws it, given to a model: to the designer (look_at_stage) and to an AI outside (`kuron stage`).
// The window is played here by what listens to the host; app/look.js itself draws in a real one. No model is called.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { fake, host, sleep, until } from "./fixtures/host.mjs";
import { answerOf, callStage, request } from "../lib/stage-mcp.js";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const world = (more = {}) => ({ name: "w", brief: "b", values: { n: 1 }, collections: { rows: [{ id: "a", x: 1 }] }, screens: [{ name: "S", device: "Mac", frame: "desktop", parts: [{ kind: "button", text: "足す", intent: "add one" }] }], timers: [], checks: [], moves: { "add one": { ways: [{ name: "add", when: "", source: "designer", changes: [], values: { n: "=values.n + 1" }, reply: "went" }] } }, ...more });
// a window: answers each look with this, and keeps what it was asked
async function window_(H, answer) {
  const told = await H.events(), seen = [];
  const timer = setInterval(() => { for (const e of told.splice(0)) if (e.type === "look") { seen.push(e); H.api("look", { id: e.id, ...answer(e) }) } }, 10);
  return { seen, close: () => clearInterval(timer) };
}

test("the designer is given the picture and where things stand, one screen when it names one, and plain words when there is none", async (t) => {
  const calls = { LOOK: [["look_at_stage", {}]], ONE: [["look_at_stage", { screen: "S" }]], MISS: [["look_at_stage", { screen: "zz" }]] };
  fake(t, { FAKE_HANDS: JSON.stringify(calls) });
  const H = await host(t, { world: world() });
  assert.match((await H.say("LOOK")).text, /the kuron window is not open/);
  const W = await window_(H, (e) => ({ picture: e.screen ? null : PNG, why: e.screen ? "tainted" : null, scale: 0.5, width: 800, height: 600, view: "the stage", text: '1,2 30×10 [press] "足す" intent "add one"' }));
  t.after(W.close);
  // (the stand-in says the first piece of an answer; the picture is read from the host's own hand below)
  const reply = await H.say("ONE");
  assert.match(reply.text, /^the stage: 800×600\. No picture could be made \(tainted\); go by the words below\. Where things stand .*\n1,2 30×10 \[press\] "足す" intent "add one"$/);
  assert.deepEqual([W.seen[0].screen, W.seen[0].conv, W.seen[0].picture], ["S", "c1", true]);
  assert.match((await H.say("MISS")).text, /no screen named "zz"\. Screens: S/);
});

test("an AI outside sees, reads, presses and says, only while the person has it on; what is not taken is taken back", async (t) => {
  fake(t, { FAKE_HANDS: JSON.stringify({ HELLO: [["sleep", 10]] }) });
  const H = await host(t, { world: world() }), said = (r) => JSON.parse(r.content[0].text);
  await assert.rejects(callStage("stage_read", {}), /has not switched this on/);
  await H.api("settings", { outsidePort: true });
  const W = await window_(H, () => ({ picture: PNG, scale: 1, width: 80, height: 60, view: "the stage", text: "words" }));
  t.after(W.close);
  const look = await callStage("stage_look", {});
  assert.deepEqual(look.content[0], { type: "image", mimeType: "image/png", data: "iVBORw0KGgo=" });
  assert.match(look.content[1].text, /80×60.*\nwords$/s);
  assert.equal(said(await callStage("stage_press", { intent: "add one" })).reply.text, "went");
  const read = said(await callStage("stage_read", { values: ["n"], collections: ["rows"] }));
  assert.deepEqual([read.values, read.collections, read.doing.runs], [{ n: 2 }, { rows: [{ id: "a", x: 1 }] }, []]);
  await callStage("stage_say", { text: "HELLO" });
  await until(async () => { const { conversation: c } = await H.state(); return !c.busy && c.messages.length > 1 }, "the reply");
  assert.match((await H.state()).conversation.messages[0].text, /^【外から・Claude】HELLO/);
  const no = await callStage("stage_press", { intent: "not there" });
  assert.deepEqual([no.isError, /not an intent the stage sends/.test(no.content[0].text)], [true, true]);
  // the app is closed: the request does not lie there to be done later
  const inbox = join(process.env.KURON_APP_DIR, "ws", readdirSync(join(process.env.KURON_APP_DIR, "ws"))[0], "inbox");
  await assert.rejects(request({ kind: "press", intent: "add one" }, { folder: "/nowhere", waitMs: 200, step: 20 }), /nothing was done/);
  assert.deepEqual(readdirSync(inbox).filter((f) => f.endsWith(".json")), []);
  await assert.rejects(answerOf("../../x.json"), /no such request/);
});

test("a press that a model is still playing is told as such, and its answer can be asked for later", async (t) => {
  fake(t, { FAKE_HANG: "1" });
  const H = await host(t, { settings: { outsidePort: true }, world: world({ moves: {} }) });
  const r = await callStage("stage_press", { intent: "add one" }, { waitMs: 2500 });
  const name = /"(mcp-[^"]+)"/.exec(r.content[0].text)[1];
  assert.match((await callStage("stage_answer", { name }, { waitMs: 50 })).content[0].text, /still at it/);
  await H.api("stop", { what: "play" });
  assert.match(JSON.parse((await callStage("stage_answer", { name }, { waitMs: 5000 })).content[0].text).reply.error, /止めました/);
});

test("`kuron stage` speaks MCP over stdio", async (t) => {
  await host(t, { world: world() });
  const p = spawn(process.execPath, [fileURLToPath(new URL("../bin/kuron.js", import.meta.url)), "stage"], { env: process.env });
  t.after(() => p.kill());
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  for (const m of [{ id: 1, method: "initialize", params: {} }, { id: 2, method: "tools/list" }, { id: 3, method: "tools/call", params: { name: "stage_look", arguments: {} } }]) p.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
  const lines = await until(() => { const l = out.trim().split("\n").filter(Boolean); return l.length === 3 && l.map((x) => JSON.parse(x)) }, "the three answers");
  assert.deepEqual(lines[1].result.tools.map((x) => x.name), ["stage_look", "stage_read", "stage_press", "stage_say", "stage_answer"]);
  assert.deepEqual([lines[2].result.isError, /has not switched this on/.test(lines[2].result.content[0].text)], [true, true]);
});
