// Check: when runJob is given no write, it picks the writer by the job's model. A claude-* model goes through
// lib/delegate-claude.js and kuron's chat (Claude Code; here a stand-in claude command that records what it was
// given), with delegate's protocol as the system prompt; any other model goes to Ollama (here a stand-in server).
// The cost of every reply is added up on the job (job.cost); a write given to runJob is still used as it is.
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, chmodSync, mkdtempSync, existsSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { repo, stub } from "./lib.mjs";

// The stand-in claude command: wrong on its first call, right after that; every call costs 0.004.
const t = mkdtempSync(join(tmpdir(), "kuron-fake-claude-"));
const log = join(t, "calls.jsonl");
const fake = join(t, "claude");
writeFileSync(
  fake,
  "#!/usr/bin/env node\n" +
    "const fs = require('fs');\n" +
    "const log = " + JSON.stringify(log) + ";\n" +
    "let input = '';\n" +
    "process.stdin.on('data', (d) => (input += d)).on('end', () => {\n" +
    "  const n = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\\n').length : 0;\n" +
    "  fs.appendFileSync(log, JSON.stringify({ argv: process.argv.slice(2), input }) + '\\n');\n" +
    "  const body = n === 0 ? 'return a - b;' : 'return a + b;';\n" +
    "  console.log(JSON.stringify({ type: 'result', is_error: false, result: '', structured_output: { files: [{ path: 'src/calc.mjs', content: 'export function add(a, b) {\\n  ' + body + '\\n}\\n' }] }, total_cost_usd: 0.004 }));\n" +
    "});\n",
);
chmodSync(fake, 0o755);
process.env.KURON_CLAUDE = fake;

// The stand-in Ollama: always right, and remembers which model it was asked for.
const asked = [];
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    asked.push(JSON.parse(body).model);
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    res.write(JSON.stringify({ message: { content: JSON.stringify({ files: [{ path: "src/calc.mjs", content: "export function add(a, b) {\n  return a + b;\n}\n" }] }) }, done: false }) + "\n");
    res.end(JSON.stringify({ message: { content: "" }, done: true, done_reason: "stop", prompt_eval_count: 12, eval_count: 20 }) + "\n");
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
process.env.KURON_OLLAMA = "http://127.0.0.1:" + server.address().port; // read by lib/llm.js when it loads

const D = await import("../../lib/delegate.js");
const spec = (d, model) => ({ repo: d, goal: "add two numbers", spec: "add(a, b) returns a + b", files: [{ path: "src/calc.mjs", replace: stub }], check: "unit", ...(model ? { model } : {}) });
const cleanups = [];
try {
  // 1. A claude-* model: the stand-in claude command writes it, on the second try, and both replies are paid for.
  {
    const { d, cleanup } = repo();
    cleanups.push(cleanup);
    D.allowCheck(d, "unit", "node check.mjs", 30);
    const job = D.createJob(spec(d, "claude-haiku-5-5"));
    await D.runJob(job.id, { poll: 20 });
    const j = D.readJob(job.id);
    assert.equal(j.state, "passed", JSON.stringify(j.gap));
    assert.equal(j.calls, 2);
    assert.ok(Math.abs(j.cost - 0.008) < 1e-9, "the cost of both replies is added up, got " + j.cost);
    assert.equal(asked.length, 0, "Ollama was not asked");
    const calls = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(calls.length, 2);
    const argv = calls[0].argv;
    assert.equal(argv[argv.indexOf("--model") + 1], "claude-haiku-5-5");
    assert.equal(argv[argv.indexOf("--system-prompt") + 1], D.protocol, "delegate's protocol is the system prompt");
    assert.ok(argv.includes("--json-schema"), "the reply schema is given");
    assert.equal(argv[argv.indexOf("--tools") + 1], "", "no tools");
    assert.equal(JSON.parse(calls[0].input).goal, "add two numbers");
    assert.match(JSON.parse(calls[1].input).previous.check.output, /expected 5/, "the second call hears what the check said");
  }
  // 2. Any other model (and the default one) goes to Ollama; a reply without a cost costs nothing.
  for (const model of ["inkling-2-mini", undefined]) {
    const { d, cleanup } = repo();
    cleanups.push(cleanup);
    D.allowCheck(d, "unit", "node check.mjs", 30);
    const job = D.createJob(spec(d, model));
    await D.runJob(job.id, { poll: 20 });
    const j = D.readJob(job.id);
    assert.equal(j.state, "passed", JSON.stringify(j.gap));
    assert.equal(j.calls, 1);
    assert.equal(j.cost ?? 0, 0);
  }
  assert.deepEqual(asked, ["inkling-2-mini", "inkling-2-mini"]);
  // 3. A write given to runJob is used as it is, whatever the model; its cost is added up too.
  {
    const { d, cleanup } = repo();
    cleanups.push(cleanup);
    D.allowCheck(d, "unit", "node check.mjs", 30);
    const before = readFileSync(log, "utf8").trim().split("\n").length;
    const job = D.createJob(spec(d, "claude-haiku-5-5"));
    let mine = 0;
    await D.runJob(job.id, { poll: 20, write: async () => (mine++, { reply: { files: [{ path: "src/calc.mjs", content: "export function add(a, b) {\n  return a + b;\n}\n" }] }, tokens: { in: 3, out: 4 }, cost: 0.25 }) });
    const j = D.readJob(job.id);
    assert.equal(j.state, "passed");
    assert.equal(mine, 1);
    assert.equal(readFileSync(log, "utf8").trim().split("\n").length, before, "the claude command was not run");
    assert.equal(j.cost, 0.25);
    assert.deepEqual(j.tokens, { in: 3, out: 4 });
  }
  console.log("claude-runjob: ok");
} finally {
  server.close();
  for (const c of cleanups) c();
  if (existsSync(t)) rmSync(t, { recursive: true, force: true });
}
