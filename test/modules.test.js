import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileAssembly } from "../lib/modules/assembly.js";
import { library, valueOf, install } from "../lib/modules/library.js";
import { evolve, planModules } from "../lib/modules/planner.js";
import { usePlan } from "../lib/modules/offline.js";
import { buildDir, implement } from "../lib/build/workflow.js";
import { readSubmissions } from "../lib/build/submissions.js";
import { readJob } from "../lib/build/store.js";

const screen = {
  name: "Main",
  frame: "desktop",
  device: "Mac",
  parts: [
    { kind: "metric", label: "Count", text: "{n}" },
    { kind: "button", text: "Next", intent: "next" },
  ],
};
const world = {
  name: "Counter",
  brief: "Next adds two up to ten",
  values: { n: 0 },
  collections: {},
  screens: [screen],
};
const rows = [{ before: { n: 0 }, action: "next", inputs: {}, after: { n: 2 } }];
const assembly = {
  screens: {
    Main: [
      ["ui.bound-metric@1", "Count", "n"],
      ["ui.button@1", "Next", "next"],
    ],
  },
  actions: {
    next: {
      set: { n: ["number.bounded-step@1", { state: "n" }, 2, 0, 10] },
      probes: [{ before: { n: 9 }, inputs: {} }],
    },
  },
};
const proposal = {
  prompt: "Preserve counter and cap.",
  memory: { intent: "count", decisions: ["cap at ten"], open: [] },
  assembly,
};
const temp = (t) => {
  const d = mkdtempSync(join(tmpdir(), "kuron-modules-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
};

test("all bundled module examples run, registries pin old versions and reject failed batches atomically", async (t) => {
  const dir = temp(t),
    db = library(dir);
  assert.ok(db.size > 60);
  for (const [key, m] of db)
    for (const c of m.tests)
      assert.deepEqual(await valueOf(db, [key, ...c.args.map((literal) => ({ literal }))]), c.expected);
  const base = {
    id: "measure.shift",
    params: ["n"],
    expr: ["number.add@1", { param: "n" }, 2],
    tests: [{ args: [2], expected: 4 }],
  };
  assert.deepEqual(await install([base], dir), ["measure.shift@1"]);
  const next = { ...base, base: 1, expr: ["number.add@1", { param: "n" }, 3], tests: [{ args: [2], expected: 5 }] };
  await assert.rejects(
    install([next, { ...base, id: "invalid.module", tests: [{ args: [2], expected: 0 }] }], dir),
    /test failed/,
  );
  assert.ok(!library(dir).has("measure.shift@2"));
  let calls = 0;
  const opts = {
    dir,
    goal: "adjust threshold",
    model: "fixture",
    base: "measure.shift@1",
    request: async () => {
      calls++;
      return { value: { modules: [next] } };
    },
  };
  assert.deepEqual(await evolve(opts), ["measure.shift@2"]);
  await evolve(opts);
  assert.equal(calls, 1);
  assert.equal(await valueOf(library(dir), ["measure.shift@1", 2]), 4);
  assert.equal(await valueOf(library(dir), ["measure.shift@2", 2]), 5);
});
test("cloud receives bounded design memory across sessions and reference assembly must match real evidence", async (t) => {
  const db = library(temp(t));
  const request = async (model, system, p) => {
    assert.equal(p.memory.intent, "previous intent");
    assert.ok(!JSON.stringify(p).includes("raw private history"));
    return { value: proposal };
  };
  const compiled = await planModules({
    model: "fixture",
    world,
    records: rows,
    db,
    previous: { id: "prev", memory: { intent: "previous intent" }, history: "raw private history" },
    request,
  });
  assert.equal(compiled.compiled.probes.next[0].after.n, 10);
  const incorrect = structuredClone(assembly);
  incorrect.actions.next.set.n = 42;
  await assert.rejects(compileAssembly(incorrect, world, rows, db), /disagrees with rehearsal/);
});
test("offline compiled build, independent submissions, held-out mismatch and stateless repair", async (t) => {
  const dir = temp(t),
    file = join(dir, "counter.kuron"),
    rd = join(dir, "reverse", "counter");
  mkdirSync(rd, { recursive: true });
  writeFileSync(file, "Counter");
  writeFileSync(join(rd, "reverse.json"), JSON.stringify({ world, records: rows, plan: "initial" }));
  const draft = join(dir, "proposal.json");
  writeFileSync(draft, JSON.stringify(proposal));
  const revision = await usePlan(file, draft);
  const first = await implement(file, { generate: () => assert.fail("unneeded model call") });
  assert.equal(first.report.reusedUnits, 2);
  assert.equal(first.report.comparedProbes, 1);
  assert.equal(first.localCalls, 0);
  const notifications = [];
  const verify = await implement(file, {
    compareLocal: true,
    notify: (e) => notifications.push(e),
    generate: async (_, r) => {
      const j = readJob(r);
      if (j.kind === "screen") return { value: screen };
      return {
        value: j.correction ? "return {...state,n:Math.min(10,state.n+2)}" : "return {...state,n:state.n+2}",
      };
    },
  });
  assert.equal(verify.report.repairs[0].expected.n, 10);
  assert.equal(verify.report.repairs[0].actual.n, 11);
  assert.equal(verify.localCalls, 3);
  const events = readSubmissions(buildDir(file), revision).events;
  assert.deepEqual(
    events.map((x) => x.phase),
    ["submitted", "matched", "submitted", "mismatch", "submitted", "matched"],
  );
  assert.deepEqual(
    notifications.map((x) => x.phase),
    events.map((x) => x.phase),
  );
  assert.equal(readSubmissions(buildDir(file), "old"), null);
});
