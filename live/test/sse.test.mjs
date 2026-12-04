import { test } from "node:test";
import assert from "node:assert/strict";
import { readEvents } from "../page/sse.js";

const enc = new TextEncoder();
const responseOf = (chunks) =>
  new Response(new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(typeof ch === "string" ? enc.encode(ch) : ch);
      c.close();
    },
  }));
async function all(response) {
  const out = [];
  for await (const ev of readEvents(response)) out.push(ev);
  return out;
}

test("events split anywhere across chunks, even inside a character; pings are skipped", async () => {
  const bytes = enc.encode('event: design\ndata: {"title":"é割"}\n\n');
  const cut = bytes.indexOf(0xc3) + 1;
  const evs = await all(responseOf(["event: start\nda", 'ta: {"at":1}\n', "\n: ping\n\n", bytes.slice(0, cut), bytes.slice(cut)]));
  assert.deepEqual(evs, [{ event: "start", data: { at: 1 } }, { event: "design", data: { title: "é割" } }]);
});

test("data without an event name, data on several lines, and a last block without a blank line", async () => {
  const evs = await all(responseOf(['data: {"a":1}\n\n', 'event: error\ndata: {"error":\ndata: "upstream"}\n\n', "event: x\ndata:2"]));
  assert.deepEqual(evs, [{ event: "message", data: { a: 1 } }, { event: "error", data: { error: "upstream" } }, { event: "x", data: 2 }]);
});

test("blocks without data give no event, and other fields are ignored", async () => {
  assert.deepEqual(await all(responseOf([": ping\n\n: ping\n\n"])), []);
  assert.deepEqual(await all(responseOf([])), []);
  assert.deepEqual(await all(responseOf(["event: lonely\n\n", "id: 7\nretry: 10\ndata: 1\n\n"])), [{ event: "message", data: 1 }]);
});

test("data that is not JSON is an error for the caller", async () => {
  await assert.rejects(all(responseOf(["data: {bad\n\n"])), SyntaxError);
});

test("stopping early cancels the stream", async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(c) {
      c.enqueue(enc.encode("event: start\ndata: {}\n\n"));
    },
    cancel() {
      cancelled = true;
    },
  });
  for await (const ev of readEvents(new Response(stream))) {
    assert.equal(ev.event, "start");
    break;
  }
  assert.equal(cancelled, true);
});
