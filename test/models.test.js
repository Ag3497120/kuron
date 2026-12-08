import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const temp = (t, name) => {
  const d = mkdtempSync(join(tmpdir(), "kuron-" + name + "-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
};
// A one-task suite: add(a, b), a public and a hidden test, one ticket; and a planning request.
function suite(t) {
  const s = temp(t, "suite");
  const w = join(s, "writer", "adder");
  mkdirSync(w, { recursive: true });
  writeFileSync(join(w, "SPEC.md"), "add(a, b) returns a + b\n");
  writeFileSync(join(w, "public.test.js"), 'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { add } from "../src/index.js";\ntest("2+3", () => assert.equal(add(2, 3), 5));\n');
  writeFileSync(join(w, "hidden.test.js"), 'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { add } from "../src/index.js";\ntest("1+1", () => assert.equal(add(1, 1), 2));\ntest("-1+1", () => assert.equal(add(-1, 1), 0));\n');
  writeFileSync(join(w, "tickets.json"), JSON.stringify([{ goal: "add", spec: "add(a, b) returns a + b", files: [{ path: "src/index.js", create: true }], context: ["SPEC.md"], tests: [], check: "test", parts: [], attempts: 2 }]));
  mkdirSync(join(s, "designer"));
  writeFileSync(join(s, "designer", "short.json"), JSON.stringify({ max_tokens: 100, system: "plan", messages: [{ role: "user", content: "go" }], tools: [] }));
  writeFileSync(join(s, "designer", "long.json"), JSON.stringify({ max_tokens: 100, system: "plan", messages: [{ role: "user", content: "go, long" }], tools: [] }));
  writeFileSync(join(s, "suite.json"), JSON.stringify({ name: "test-suite", writer: [{ id: "adder", hiddenTests: 2 }], designer: { short: "short.json", long: ["long.json"] } }));
  return s;
}

test("the same rules judge every model: writer by hidden tests, designer by whether it acts", async () => {
  const M = await import("../lib/models.js");
  const v = M.verdicts({ writer: { hidden: { pass: 149, total: 150 }, tickets: { passed: 15, total: 15 } }, designer: { short: { tries: 4, acted: 4 }, long: { tries: 4, acted: 2 } } });
  assert.equal(v.writer.fit, "good");
  assert.equal(v.designer.fit, "ok");
  assert.match(v.designer.note, /Stop hook/);
  assert.equal(M.verdicts({ writer: { hidden: { pass: 125, total: 150 }, tickets: { passed: 13, total: 15 } } }).writer.fit, "weak");
  assert.equal(M.verdicts({ designer: { short: { tries: 2, acted: 2 }, long: { tries: 4, acted: 1 } } }).designer.fit, "weak");
});

test("a bench replays the suite's tickets through delegate and asks the planning requests; the profile picks the roles", async (t) => {
  process.env.KURON_MODELS_DIR = temp(t, "models");
  t.after(() => delete process.env.KURON_MODELS_DIR);
  const M = await import("../lib/models.js");
  const s = suite(t);
  const write = async () => ({ reply: { files: [{ path: "src/index.js", content: "export function add(a, b) {\n  return a + b;\n}\n" }] }, tokens: { in: 5, out: 7 } });
  const asked = [];
  const post = async (b) => (asked.push(b), { content: [{ type: "thinking", thinking: "short" }, { type: "tool_use", name: "delegate_start", input: {} }], stop_reason: "tool_use", usage: { output_tokens: 9 } });
  const p = await M.benchModel("fake-model", { suite: s, write, post, shortTries: 2, longTries: 1 });
  assert.deepEqual(p.writer.hidden, { pass: 2, total: 2 });
  assert.deepEqual(p.writer.tickets, { passed: 1, firstTry: 1, total: 1 });
  assert.equal(p.designer.short.acted, 2);
  assert.equal(p.designer.long.acted, 1);
  assert.equal(asked[0].model, "fake-model", "the request goes out under the measured model's name");
  assert.equal(p.roles.writer.fit, "good");
  assert.equal(p.roles.designer.fit, "good");
  // a model that plans but never acts, measured on the same suite
  const idle = async () => ({ content: [{ type: "thinking", thinking: "x".repeat(50) }], stop_reason: "end_turn" });
  const q = await M.benchModel("thinker", { suite: s, write: async () => ({ reply: { files: [{ path: "src/index.js", content: "export function add(a, b) {\n  return a - b;\n}\n" }] }, tokens: { in: 1, out: 1 } }), post: idle, shortTries: 1, longTries: 1 });
  assert.equal(q.roles.writer.fit, "weak");
  assert.equal(q.roles.designer.fit, "weak");
  // the best measured model per role, among profiles of the same suite
  process.env.KURON_BENCH_SUITE = s;
  t.after(() => delete process.env.KURON_BENCH_SUITE);
  assert.equal(M.bestFor("writer"), "fake-model");
  assert.equal(M.bestFor("designer"), "fake-model");
  assert.equal(M.profiles({ suite: "another-suite" }).length, 0, "profiles from another suite are not compared");
  assert.match(M.table(), /fake-model\s+good/);
});

test("a delegate job with model auto is written by the best measured writer", async (t) => {
  process.env.KURON_MODELS_DIR = temp(t, "models");
  process.env.KURON_BENCH_SUITE = suite(t);
  t.after(() => (delete process.env.KURON_MODELS_DIR, delete process.env.KURON_BENCH_SUITE));
  process.env.KURON_DELEGATE_DIR = temp(t, "jobs");
  const D = await import("../lib/delegate.js");
  const r = temp(t, "repo");
  D.allowCheck(r, "unit", "true", 30);
  const spec = { repo: r, goal: "g", spec: "s", files: [{ path: "a.js", create: true }], check: "unit", model: "auto" };
  assert.equal(D.createJob(spec).model, "inkling-2-mini", "nothing measured yet: the default");
  writeFileSync(join(process.env.KURON_MODELS_DIR, "w.json"), JSON.stringify({ model: "measured-writer", suite: "test-suite", writer: { seconds: 60 }, roles: { writer: { score: 0.99, fit: "good" } } }));
  writeFileSync(join(process.env.KURON_MODELS_DIR, "x.json"), JSON.stringify({ model: "weak-writer", suite: "test-suite", writer: { seconds: 10 }, roles: { writer: { score: 0.8, fit: "weak" } } }));
  assert.equal(D.createJob(spec).model, "measured-writer");
});
