// Check (kuron for Mac): every press the event model plays is kept, one line each in the conversation's press record
// (<app>/ws/<workspace>/presses/<conversation>.jsonl), with the world's state before and after it, as kuron dev keeps
// build-examples. The fast mode learns from these lines and checks against them. A press that fails is kept too, with
// its error, and a timer tick says where it came from. Against the Mac host in this process; claude is a stand-in
// (mac-fake-claude.mjs) that sets the value count when it plays a press. No model is called.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { macHost, until, world } from "./mac-setup.mjs";

const H = await macHost(world({ values: { count: "0" }, timers: [{ name: "tick", every: 5, intent: "時間が進む" }] }), { FAKE_SET_VALUE: "count" });
const record = () => {
  const root = join(process.env.KURON_APP_DIR, "ws");
  for (const w of readdirSync(root)) {
    const f = join(root, w, "presses", "c1.jsonl");
    if (existsSync(f)) return readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  }
  return [];
};
try {
  const r = await H.press({ intent: "数える", screen: "A", item: { collection: "things", id: "t1" }, inputs: { how: "ひとつ" } });
  assert.equal(r.status, 200, "the press is played: " + JSON.stringify(r.json));
  const first = await until(() => record().find((x) => x.intent === "数える"), 5000, "the press in the record");
  assert.equal(first.screen, "A");
  assert.deepEqual(first.item, { collection: "things", id: "t1" });
  assert.deepEqual(first.inputs, { how: "ひとつ" });
  assert.equal(first.source, null, "a press of the person has no source");
  assert.equal(first.model, "claude-haiku-5-5", "the model that played it");
  assert.equal(first.error, null);
  assert.equal(first.before.count, "0", "the state before the press");
  assert.notEqual(first.after.count, "0", "the state after the press: " + JSON.stringify(first.after.count));
  assert.ok(typeof first.at === "string" && Number.isFinite(first.ms), "when, and how long it took");
  process.env.FAKE_FAIL = "1";
  const bad = await H.press({ intent: "壊れる", screen: "A" });
  delete process.env.FAKE_FAIL;
  assert.notEqual(bad.status, 200, "a failing press answers with an error");
  const failed = await until(() => record().find((x) => x.intent === "壊れる"), 5000, "the failed press in the record");
  assert.match(String(failed.error), /failed on purpose/, "the failed press keeps its error: " + failed.error);
  const tick = await until(() => record().find((x) => x.source === "timer tick"), 12000, "a timer tick in the record");
  assert.equal(tick.intent, "時間が進む");
  console.log("mac-presses: ok (" + record().length + " lines)");
} finally {
  H.close();
  H.remove();
}
process.exit(0);
