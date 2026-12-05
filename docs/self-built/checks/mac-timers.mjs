// Check (kuron for Mac): the stage's timers run, and presses and timer ticks are played one at a time, as kuron dev
// does. Against the Mac host in this process; claude is a stand-in that writes down every call (mac-fake-claude.mjs).
//  1. A timer (every 5 s) plays its intent through the event model, marked FROM: timer <name>, no sooner than its period.
//  2. Two presses sent at once, and the ticks between them, are played one after another, never at the same time.
//  3. While nobody uses the stage (no press and no message of the person for KURON_TIMER_IDLE_MS), timers wait; a
//     message of the person brings them back, and so does a press.
//  4. After the host closes, nothing plays any more (checked in 1, where nobody has been idle).
import assert from "node:assert/strict";
import { macHost, sleep, until, world } from "./mac-setup.mjs";

const stage = world({ timers: [{ name: "tick", every: 5, intent: "時間が進む" }] });
const ticks = (H) => H.calls().filter((x) => x.role === "event" && /EVENT: 時間が進む/.test(x.input));

let H = await macHost(stage, { FAKE_MS: "1500" });
try {
  const t0 = Date.now();
  const tick = await until(() => ticks(H)[0], 15000, "the timer to play");
  assert.match(tick.input, /FROM: timer tick/, "a tick says it comes from the timer: " + tick.input.slice(0, 200));
  assert.ok(tick.start - t0 >= 4000, "the first tick waits for the timer's period");
  const [a, b] = await Promise.all([H.press({ intent: "右へ" }), H.press({ intent: "左へ" })]);
  assert.deepEqual([a.status, b.status], [200, 200], "both presses are played: " + JSON.stringify([a.json, b.json]));
  const ev = H.calls().filter((x) => x.role === "event").sort((x, y) => x.start - y.start);
  assert.ok(ev.some((x) => /EVENT: 右へ/.test(x.input)) && ev.some((x) => /EVENT: 左へ/.test(x.input)), "both presses reached the event model");
  for (let i = 1; i < ev.length; i++) assert.ok(ev[i].start >= ev[i - 1].end, "one at a time: " + JSON.stringify(ev.map((x) => [x.start - t0, x.end - t0])));
  H.close();
  await sleep(2000);
  const after = H.calls().length;
  await sleep(6500);
  assert.equal(H.calls().length, after, "nothing plays after the host closes");
} finally {
  H.close();
  H.remove();
}

H = await macHost(stage, { FAKE_MS: "200", KURON_TIMER_IDLE_MS: "3000" });
try {
  await sleep(8500);
  assert.equal(ticks(H).length, 0, "no tick while nobody uses the stage");
  assert.equal((await H.say("時計を進めて")).status, 200);
  const t1 = Date.now();
  await until(() => ticks(H).find((x) => x.start >= t1), 4000, "a message of the person to bring the timer back");
  await sleep(4500);
  const quiet = ticks(H).length;
  await sleep(4000);
  assert.equal(ticks(H).length, quiet, "idle again: the timer waits");
  const p = await H.press({ intent: "右へ" });
  assert.equal(p.status, 200);
  const t2 = Date.now();
  await until(() => ticks(H).find((x) => x.start >= t2 - 1000), 4000, "a press to bring the timer back");
  console.log("mac-timers: ok");
} finally {
  H.close();
  H.remove();
}
process.exit(0);
