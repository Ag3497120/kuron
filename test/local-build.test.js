import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildDir, implement, status } from "../lib/build/workflow.js";
import { readJob, readDesign, json } from "../lib/build/store.js";
import { acceptReverse } from "../lib/build/reverse.js";
import { compareScreen } from "../lib/build/dom.js";
import { simulate } from "../lib/build/verify.js";

const screen = {
  name: "Desk",
  frame: "desktop",
  device: "Mac",
  parts: [
    { kind: "metric", text: "{count}", label: "Count" },
    { kind: "button", text: "Next", intent: "next" },
  ],
};
function project(t) {
  const root = mkdtempSync(join(tmpdir(), "kuron-build-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, "counter.kuron"),
    rd = join(root, "reverse", "counter");
  mkdirSync(rd, { recursive: true });
  writeFileSync(file, "Counter");
  writeFileSync(
    join(rd, "world.json"),
    JSON.stringify({ name: "Counter", screens: [screen], brief: "Increment count." }),
  );
  writeFileSync(join(rd, "PLAN.md"), "An existing reverse plan.\n```kuron-prompt\nThe exact prompt.\n```");
  writeFileSync(
    join(rd, "examples.jsonl"),
    JSON.stringify({ action: "next", inputs: {}, before: { count: 0 }, after: { count: 1 } }),
  );
  return file;
}
test("reverse prompt, DOM and action drift, cold repair, then zero-call rebuild", async (t) => {
  const file = project(t),
    dir = buildDir(file);
  acceptReverse(file);
  assert.equal(readDesign(dir).design.reversePrompt, "The exact prompt.");
  const refs = [];
  const generate = async (_model, ref) => {
    assert.deepEqual(Object.keys(ref).sort(), ["dir", "id"]);
    const job = readJob(ref);
    refs.push(ref);
    assert.equal(job.reversePrompt, "The exact prompt.");
    if (job.kind === "screen")
      return { value: job.correction ? screen : { ...screen, parts: screen.parts.slice(1) } };
    return { value: job.correction ? "return {...state,count:state.count+1}" : "return state" };
  };
  const built = await implement(file, { generate });
  assert.equal(refs.length, 4);
  assert.equal(built.report.passed, 1);
  assert.equal(built.report.domPassed, 1);
  assert.ok(existsSync(built.app));
  assert.ok(readJob(refs[1]).correction.path);
  assert.deepEqual(readJob(refs[3]).correction.actual, { count: 0 });
  await implement(file, { generate: () => assert.fail("unexpected call") });
  assert.equal(status(dir).localCalls, 4);
  acceptReverse(file, "Revised in Kuron.");
  assert.throws(() => readJob(refs[0]), /Stale/);
});
test("late responses cannot promote a superseded design", async (t) => {
  const file = project(t);
  const rev = acceptReverse(file);
  await assert.rejects(
    implement(file, {
      generate: async () => {
        acceptReverse(file, "updated");
        return { value: screen };
      },
    }),
    /更新/,
  );
  assert.equal(existsSync(join(buildDir(file), "releases", rev)), false);
});
test("DOM checks labels, ordering, values after a transition, and button binding", async () => {
  const candidate = structuredClone(screen);
  candidate.parts[0].text = "0";
  assert.equal(await compareScreen(screen, candidate, [{ count: 0 }]), null);
  assert.equal((await compareScreen(screen, candidate, [{ count: 0 }, { count: 1 }])).actual.text, "0");
  const wrong = structuredClone(screen);
  wrong.parts[1].intent = "wrong";
  assert.ok(await compareScreen(screen, wrong, [{ count: 0 }]));
});
test("generated transition has bounded execution", async () => {
  await assert.rejects(simulate("for(;;){}", {}, { inputs: {} }));
  assert.deepEqual(await simulate("return {answer:40+2}", {}, { inputs: {} }), { answer: 42 });
});

test("saving a prompt while a build is running publishes only the newest revision", async (t) => {
  const { buildBridge } = await import("../lib/build/bridge.js");
  const file = project(t),
    bridge = buildBridge(),
    calls = [];
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (url.pathname === "/api/show") return Response.json({ capabilities: ["completion"] });
    assert.equal(url.pathname, "/api/chat");
    const body = JSON.parse(opts.body);
    assert.equal(body.messages.length, 2);
    const job = JSON.parse(body.messages[1].content);
    const jobs = join(buildDir(file), "jobs");
    const saved = readdirSync(jobs)
      .map((name) => json(join(jobs, name)))
      .find((p) => p.revision === job.revision && p.kind === job.kind && p.name === job.name);
    const { protocol: storedProtocol, ...savedInput } = saved;
    assert.equal(body.messages[0].content, storedProtocol);
    assert.deepEqual(job, savedInput);
    calls.push(job);
    if (calls.length === 1) await held;
    return Response.json({
      message: {
        content: JSON.stringify(job.kind === "screen" ? screen : { body: "return {count:state.count+1}" }),
      },
    });
  });
  bridge.update(file, null, "local-test");
  const first = readDesign(buildDir(file)).revision;
  while (!calls.length) await new Promise((r) => setTimeout(r, 5));
  bridge.update(file, "Revised prompt saved in Kuron.", "local-test");
  release();
  for (let i = 0; i < 200 && bridge.info(file).running; i++) await new Promise((r) => setTimeout(r, 10));
  const latest = bridge.info(file);
  assert.equal(latest.app, true);
  assert.equal(latest.error, null);
  assert.equal(existsSync(join(buildDir(file), "releases", first)), false);
  assert.deepEqual(
    calls.map((j) => j.reversePrompt),
    ["The exact prompt.", "Revised prompt saved in Kuron.", "Revised prompt saved in Kuron."],
  );
});

test("an edited screen prompt leaves verified action jobs reusable", async (t) => {
  const file = project(t);
  acceptReverse(file);
  await implement(file, {
    generate: async (_, ref) => ({
      value: readJob(ref).kind === "screen" ? screen : "return {count:state.count+1}",
    }),
  });
  const before = status(buildDir(file)).localCalls;
  acceptReverse(file, "Keep the original count label.", undefined, "screen");
  const result = await implement(file, {
    generate: async (_, ref) => {
      const job = readJob(ref);
      assert.equal(job.kind, "screen");
      assert.equal(job.reversePrompt, "Keep the original count label.");
      return { value: screen };
    },
  });
  assert.equal(result.localCalls - before, 1);
  assert.equal(result.report.passed, 1);
});
