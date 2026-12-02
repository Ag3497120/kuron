// Check: ollamaWrite marks a reply that stopped at the output limit (Ollama's last line says done_reason "length")
// as cut, without parsing it; a complete reply is parsed as before.
import assert from "node:assert/strict";
import { createServer } from "node:http";

const next = [];
const server = createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    if (next.shift() === "cut") {
      res.write(JSON.stringify({ message: { content: '{"files":[{"path":"a","content":"abc' }, done: false }) + "\n");
      res.end(JSON.stringify({ message: { content: "" }, done: true, done_reason: "length", prompt_eval_count: 12, eval_count: 8192 }) + "\n");
    } else {
      res.write(JSON.stringify({ message: { content: '{"files":[{"path":"a","content":"abc"}]}' }, done: false }) + "\n");
      res.end(JSON.stringify({ message: { content: "" }, done: true, done_reason: "stop", prompt_eval_count: 12, eval_count: 20 }) + "\n");
    }
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
process.env.KURON_OLLAMA = "http://127.0.0.1:" + server.address().port;
try {
  const D = await import("../../lib/delegate.js");
  next.push("cut");
  const a = await D.ollamaWrite("m", { goal: "g" });
  assert.equal(a.cut, true);
  assert.equal(a.reply, null);
  assert.deepEqual(a.tokens, { in: 12, out: 8192 });
  next.push("stop");
  const b = await D.ollamaWrite("m", { goal: "g" });
  assert.ok(!b.cut, "a complete reply is not cut");
  assert.deepEqual(b.reply, { files: [{ path: "a", content: "abc" }] });
  assert.deepEqual(b.tokens, { in: 12, out: 20 });
  console.log("ollama-cut: ok");
} finally {
  server.close();
}
