import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, copyFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveFamily, parseRef, choiceFor, variantRef } from "../lib/modules/families.js";
import { prove, compare } from "../lib/modules/proof.js";
import { catalog, catalogDir, checkFile, fields, sharedAspects } from "../lib/modules/catalog.js";
import { library, valueOf, install } from "../lib/modules/library.js";
import { compileAssembly } from "../lib/modules/assembly.js";
import { register, submit, callTool, describe } from "../lib/modules/tools.js";
import { evolveFamily } from "../lib/modules/planner.js";
import { recordReceipts, packetRules } from "../lib/modules/verify.js";

const temp = (t) => {
  const d = mkdtempSync(join(tmpdir(), "kuron-catalog-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
};
const gauge = () => ({
  id: "probe.gauge",
  version: 1,
  title: "目盛りに収める",
  en: "Fit a reading to a gauge",
  summary: "読み値を刻みにそろえてから、目盛りの範囲の外に出た分の扱いを選ぶ。",
  fields: [],
  params: ["value:number", "step:number", "max:number"],
  returns: "number|null",
  axes: [
    { name: "snap", title: "刻みへのそろえ方", use: "step.snap" },
    { name: "over", title: "上限を超えたとき", options: { cap: { js: "max", is: "上限にする" }, none: { js: "null", is: "値なし" } } },
  ],
  body: ["const v = ${snap}(value, step);", "return v > max ? ${over} : v;"],
  anchors: [
    { opt: { snap: "floor" }, args: [17, 5, 100], expected: 15 },
    { opt: { snap: "nearest" }, args: [18, 5, 100], expected: 20 },
    { opt: { snap: "ceil", over: "cap" }, args: [17, 5, 18], expected: 18 },
    { opt: { snap: "ceil", over: "none" }, args: [17, 5, 18], expected: null },
  ],
  cases: [
    [17, 5, 100],
    [18, 5, 100],
    [17, 5, 18],
    [0, 5, 100],
    [102, 5, 100],
    [50, 5, 20],
  ],
  laws: ["out === null || out <= max", "opt.over !== 'cap' || out !== null"],
});
const resolved = (f) => resolveFamily(f, { aspects: sharedAspects(), fields: fields().byId });

test("the field map is the document's own count, and every field has a stable number", () => {
  const { counts, byId, tree } = fields();
  assert.deepEqual([counts.domains, counts.subdomains, counts.fields], [37, 165, 1305]);
  assert.equal(byId.size, 1305);
  assert.equal(byId.get("2.4.1").name, "サブスクリプション課金エンジン開発");
  assert.deepEqual(byId.get("2.4.1").topics, ["日割り計算", "アップ/ダウングレード", "トライアル", "クーポン"]);
  assert.equal(tree.domains.at(-1).id, "37");
});

test("a family is run in full, and refused when a worked example, a law or an option does not hold", () => {
  const ok = prove(resolved(gauge()));
  assert.deepEqual(ok.problems, []);
  assert.deepEqual([ok.variants, ok.distinct, ok.anchors], [6, 6, 4]);
  assert.equal(ok.evals, 6 * 6 + 4);

  const wrong = gauge();
  wrong.anchors[1].expected = 15;
  assert.match(prove(resolved(wrong)).problems[0], /probe\.gauge\{snap=nearest,over=cap\}.*expected 15 but the body gives 20/);

  const lawless = gauge();
  lawless.laws = ["out !== null"];
  assert.match(prove(resolved(lawless)).problems.join("\n"), /breaks the law/);

  const padded = gauge();
  padded.axes[1].options.limit = "max";
  padded.anchors.push({ opt: { over: "limit" }, args: [102, 5, 100], expected: 100 });
  assert.match(prove(resolved(padded)).problems.join("\n"), /over=cap and over=limit give the same answers on every case/);

  const impure = gauge();
  impure.body = "Math.random() > 2 ? ${over} : ${snap}(value, step)";
  assert.throws(() => resolved(impure), /randomness or the current time/);

  const unpinned = gauge();
  unpinned.anchors.pop();
  assert.throws(() => resolved(unpinned), /no anchor uses over=none/);

  const mutating = gauge();
  mutating.params = ["value:number", "step:number", "max:number", "log:list"];
  mutating.body = ["log.push(value);", "const v = ${snap}(value, step);", "return v > max ? ${over} : v;"];
  for (const a of mutating.anchors) a.args.push([]);
  mutating.cases = mutating.cases.map((c) => [...c, []]);
  assert.match(prove(resolved(mutating)).problems.join("\n"), /mutates-input/);
});

test("a concrete part is addressed by name, carries its own source, and drives an assembled action", async (t) => {
  const db = library(temp(t));
  assert.deepEqual(parseRef("list.page{base=one,outside=clamp}@1"), { id: "list.page", opt: { base: "one", outside: "clamp" }, version: 1 });
  const part = db.get("list.page{base=one,outside=clamp}@1");
  assert.equal(part.id, "list.page{base=one,outside=clamp,badSize=empty}");
  assert.ok(!part.body.includes("${"));
  for (const c of part.tests) assert.deepEqual(await valueOf(db, [part.id + "@1", ...c.args.map((literal) => ({ literal }))]), c.expected);
  assert.deepEqual(await valueOf(db, ["list.page{base=one,outside=clamp}@1", { literal: [1, 2, 3, 4, 5] }, 9, 2]), [5]);
  assert.deepEqual(await valueOf(db, ["list.page{base=one}@1", { literal: [1, 2, 3, 4, 5] }, 9, 2]), []);
  assert.throws(() => db.get("list.page{base=two}@1"), /no option two \(options: zero, one\)/);
  assert.equal(db.get("list.nothing@1"), undefined);
  await assert.rejects(install([{ id: "list.page", params: ["a"], expr: { param: "a" }, tests: [{ args: [1], expected: 1 }] }], temp(t)), /distinct name/);

  const screen = { name: "Main", frame: "desktop", device: "Mac", parts: [{ kind: "metric", label: "Count", text: "{n}" }, { kind: "button", text: "Next", intent: "next" }] };
  const world = { name: "Counter", brief: "Next adds two and wraps at ten", values: { n: 0 }, collections: {}, screens: [screen] };
  const rows = [{ before: { n: 0 }, action: "next", inputs: {}, after: { n: 2 } }];
  const plan = {
    screens: { Main: [["ui.bound-metric@1", "Count", "n"], ["ui.button@1", "Next", "next"]] },
    actions: { next: { set: { n: ["num.step{outside=wrap}@1", { state: "n" }, 2, 0, 10] }, probes: [{ before: { n: 9 }, inputs: {} }] } },
  };
  const compiled = await compileAssembly(plan, world, rows, db);
  assert.equal(compiled.probes.next[0].after.n, 1);
  assert.ok(Object.keys(compiled.pins).includes("num.step{outside=wrap,start=trust}@1"));
  assert.match(compiled.definitions["num.step{outside=wrap,start=trust}@1"].operation, /%/);
  plan.actions.next.set.n[0] = "num.step{outside=clamp}@1";
  assert.equal((await compileAssembly(plan, world, rows, db)).probes.next[0].after.n, 10);
});

test("an implementation written elsewhere is compared with the part's own answers, and every hand-in is kept", (t) => {
  const dir = temp(t);
  const right = submit("num.step{outside=reflect}@1", "const w = hi - lo; if (w <= 0) return lo; let t = ((value + delta - lo) % (2 * w) + 2 * w) % (2 * w); return lo + (t <= w ? t : 2 * w - t);", { by: "test", dir });
  assert.deepEqual([right.matched, right.compared], [true, 8]);
  const wrong = submit("num.step{outside=reflect}@1", "Math.min(hi, Math.max(lo, value + delta))", { by: "test", dir });
  assert.equal(wrong.matched, false);
  assert.deepEqual(wrong.differences[0], { args: [9, 2, 0, 10], expected: 9, actual: 10 });
  assert.match(submit("num.step@1", "value +", { dir }).differences[0].error, /does not compile/);
  assert.equal(readFileSync(join(dir, "submissions.jsonl"), "utf8").trim().split("\n").length, 3);
});

test("JSON conversion cannot turn a bad answer into a match, or hide a change to the input", () => {
  const F = resolved({
    id: "probe.empty", version: 1, title: "Empty result", en: "Empty result", summary: "Returns null.",
    fields: [], params: ["items:list<number>"], returns: "null", axes: [], body: "null",
    anchors: [1, 2, 3].map((n) => ({ opt: {}, args: [[n]], expected: null })),
    cases: [[[]], [[1]], [[2]], [[3]]], laws: ["out === null"],
  });
  assert.equal(compare(F, [], "null").matched, true);
  for (const body of ["undefined", "NaN", "Infinity", "({ dropped: undefined })", "[,]", "new Date(0)"]) {
    const r = compare(F, [], body);
    assert.equal(r.matched, false);
    assert.match(r.differences[0].error, /plain JSON/);
  }
  const mutation = compare(F, [], "items.push(1); return null");
  assert.equal(mutation.matched, false);
  assert.match(mutation.differences[0].error, /changed the input/);
  const broken = compare({ ...F, source: "undefined" }, [], "null");
  assert.equal(broken.matched, false);
  assert.equal(broken.compared, 0);
  assert.match(broken.differences[0].error, /reference part/);
});

test("new families enter only when every concrete part runs; an update keeps the old version callable", async (t) => {
  const dir = temp(t);
  const broken = gauge();
  broken.anchors[0].expected = 16;
  await assert.rejects(register({ families: [gauge(), { ...broken, id: "probe.other" }] }, { dir }), /expected 16 but the body gives 15/);
  assert.equal(library(dir).get("probe.gauge@1"), undefined);
  assert.match((await register({ families: [gauge()] }, { dir }))[0], /probe\.gauge@1 \(6 concrete parts, 6 told apart\)/);
  await assert.rejects(register({ families: [gauge()] }, { dir }), /next version is 2/);
  const next = gauge();
  next.version = 2;
  next.axes[1].options.none = { js: "v", is: "そのまま通す" };
  next.anchors[3].expected = 20;
  next.laws = ["out !== null"];
  await register({ families: [next] }, { dir });
  const db = library(dir);
  assert.equal(await valueOf(db, ["probe.gauge{snap=ceil,over=none}@1", 17, 5, 18]), null);
  assert.equal(await valueOf(db, ["probe.gauge{snap=ceil,over=none}@2", 17, 5, 18]), 20);
  assert.equal(db.parts.stats().proven, db.parts.stats().families);
});

test("one request to the design model adds a whole family, and is not repeated", async (t) => {
  const dir = temp(t);
  let calls = 0;
  const request = async (model, system, packet) => {
    calls++;
    assert.match(system, /Shared aspects/);
    assert.ok(Array.isArray(packet.similar));
    return { value: { families: [gauge()] }, usage: { fixture: true } };
  };
  const options = { goal: "読み値を目盛りに収める部品", model: "fixture", dir, request };
  assert.equal((await evolveFamily(options)).length, 1);
  await evolveFamily(options);
  assert.equal(calls, 1);
  assert.equal(library(dir).get("probe.gauge{snap=nearest}@1").params.length, 3);
});

test("the ledger counts a family only while its file is unchanged", (t) => {
  const dir = temp(t),
    file = join(dir, "one.json");
  writeFileSync(file, JSON.stringify({ schema: 1, families: [gauge()] }));
  const checked = checkFile(file);
  assert.deepEqual(checked.problems, []);
  const view = () => catalog({ dir, user: join(dir, "none") }).stats();
  assert.deepEqual([view().families, view().proven, view().distinct], [1, 0, 0]);
  recordReceipts(dir, checked.receipts);
  assert.deepEqual([view().proven, view().declared, view().distinct], [1, 6, 6]);
  const edited = gauge();
  edited.summary += "（変更）";
  writeFileSync(file, JSON.stringify({ schema: 1, families: [edited] }));
  assert.deepEqual([view().proven, view().distinct], [0, 0]);
});

test("a family description only quotes a verified count for the current contents", (t) => {
  const dir = temp(t), user = join(dir, "families"), file = join(user, "sample.json");
  mkdirSync(user);
  const raw = gauge();
  const write = () => writeFileSync(file, JSON.stringify({ schema: 1, families: [raw] }));
  write();
  recordReceipts(user, checkFile(file).receipts);
  assert.equal(describe(raw.id, dir).toldApart, 6);
  raw.summary += " changed";
  write();
  const edited = describe(raw.id, dir);
  assert.equal(edited.summary, raw.summary);
  assert.equal(edited.toldApart, null);
  assert.equal(catalog({ user }).verifiedReceipt("probe.gauge@1"), null);
  assert.equal(catalog({ user }).verifiedReceipt("list.page@1").distinct > 0, true);
});

test("a packet's limits are enforced by the checker, not by trust", (t) => {
  const dir = temp(t),
    file = join(dir, "families.json");
  const tagged = { ...gauge(), id: "backend.billing.gauge", fields: ["2.4.1"] };
  writeFileSync(file, JSON.stringify({ schema: 1, families: [tagged] }));
  const rules = packetRules({ kind: "field", namespaces: ["backend."], fields: ["2.4.1", "2.4.2"], perField: 1, minFamilies: 2 });
  const problems = checkFile(file, { rules }).problems.join("\n");
  assert.match(problems, /needs at least 2 families/);
  assert.match(problems, /field 2\.4\.2 .* has 0 families of its own/);
  writeFileSync(file, JSON.stringify({ schema: 1, families: [{ ...tagged, id: "other.gauge" }] }));
  assert.match(checkFile(file, { rules }).problems.join("\n"), /ids in this packet start with backend\./);

  // Words for an implementer who never sees the source: every argument, the result and every own option.
  const worded = packetRules({ kind: "core", namespaces: ["probe."], minFamilies: 1, meanings: true, minAverageParts: 7 });
  writeFileSync(file, JSON.stringify({ schema: 1, families: [gauge()] }));
  assert.match(checkFile(file, { rules: worded }).problems[0], /meanings are missing — inputs\.value, inputs\.step, inputs\.max, gives\. /);
  const spoken = { ...gauge(), inputs: { value: "読み値", step: "目盛りの刻み（正の数）", max: "目盛りの上限" }, gives: "目盛りに収めた値。値なしを選んだ場合は null。" };
  writeFileSync(file, JSON.stringify({ schema: 1, families: [spoken] }));
  // Depth is measured, not declared: six concrete parts are fewer than the seven this packet asks for on average.
  assert.match(checkFile(file, { rules: worded }).problems.join("\n"), /average 6 concrete parts told apart; this packet needs an average of at least 7\. Shallowest: probe\.gauge \(6\)/);
  assert.deepEqual(checkFile(file, { rules: packetRules({ kind: "core", namespaces: ["probe."], minFamilies: 1, meanings: true, minAverageParts: 6 }) }).problems, []);
  // A revised file may take the place of the catalog file it came from, and of no other.
  const existing = join(catalogDir, "core", "00-exemplars.json");
  writeFileSync(file, readFileSync(existing, "utf8"));
  assert.match(checkFile(file, { others: catalog() }).problems[0], /already exists in the catalog/);
  assert.deepEqual(checkFile(file, { others: catalog(), replaces: existing }).problems, []);
});

test("the tools answer a model in a few lines and say how to recover from a wrong name", async () => {
  const text = async (name, args) => {
    const r = await callTool(name, args);
    return (r.isError ? "ERROR " : "") + r.content[0].text;
  };
  assert.match(await text("parts_search", { query: "ページ 範囲外" }), /^list\.page@1\(items:list, page:integer, size:integer\)->list \{base:zero\|one; outside:reject\|clamp\|wrap\|from-end; badSize:empty\|all\}/m);
  assert.match(await text("parts_describe", { ref: "list.page" }), /axis outside — 範囲外のページ番号: reject = 範囲外は null \| clamp/);
  assert.match(await text("parts_describe", { ref: "list.page{outside=wrap}@1" }), /source:\n[\s\S]*expected:/);
  assert.equal(await text("parts_try", { expr: ["num.step{outside=reflect}@1", 9, 2, 0, 10] }), '{"value":9}');
  assert.match(await text("parts_describe", { ref: "list.pages" }), /^ERROR No family list\.pages@0\. Close ones: list\.page@1/);
  assert.match(await text("parts_fields", { query: "2.4" }), /2\.4\.1 サブスクリプション課金エンジン開発/);
  assert.match(await text("parts_aspects", {}), /num\.round .*half-even/);
});

test("a recipe is built from other families, takes over their decisions, and must let each one show", async (t) => {
  const rows = [{ t: "c", n: 2 }, { t: "a", n: 1 }, { t: "d", n: 6 }, { t: "b", n: 5 }, { t: "a", n: 7 }, { t: "d", n: 1 }, { t: "d", n: 1 }];
  const db = library(temp(t));
  const part = db.get("flow.paged-totals{agg=max,order=value-desc,outside=clamp}@1");
  assert.equal(part.id, "flow.paged-totals{agg=max,order=value-desc,base=zero,outside=clamp,few=page}");
  assert.match(part.body, /function\(rows,key,value\)[\s\S]*function\(items,page,size\)/);
  assert.deepEqual(await valueOf(db, [part.id + "@1", { literal: rows }, "t", "n", 9, 2]), [{ key: "b", value: 5 }, { key: "c", value: 2 }]);
  // The same call with the stage's decisions changed through the recipe's own axes.
  assert.deepEqual(await valueOf(db, ["flow.paged-totals{agg=count,order=key-asc,base=one}@1", { literal: rows }, "t", "n", 2, 2]), [{ key: "c", value: 1 }, { key: "d", value: 3 }]);
  const c = catalog();
  assert.equal(c.ledger.families["flow.paged-totals@1"].digest, c.fingerprint("flow.paged-totals@1"));
  assert.notEqual(c.fingerprint("flow.paged-totals@1"), c.fingerprint("list.page@1"));

  const dir = temp(t),
    file = join(dir, "families.json");
  const firstPage = {
    id: "probe.flow.first-page",
    version: 1,
    title: "最初のページ",
    en: "First page of a list",
    summary: "リストの最初のページだけを返す。",
    fields: [],
    params: ["items:list", "size:integer"],
    returns: "list",
    stages: { pager: { part: "list.page@1" } },
    axes: [{ name: "base", from: "pager.base" }, { name: "outside", from: "pager.outside" }],
    body: "${pager}(items, 0, size)",
    anchors: [
      { args: [[1, 2, 3, 4, 5], 2], expected: [1, 2] },
      { opt: { base: "one" }, args: [[1, 2, 3, 4, 5], 2], expected: [] },
      { opt: { base: "one", outside: "clamp" }, args: [[1, 2, 3, 4, 5], 2], expected: [1, 2] },
      { opt: { base: "one", outside: "wrap" }, args: [[1, 2, 3, 4, 5], 2], expected: [5] },
      { opt: { base: "one", outside: "from-end" }, args: [[1, 2, 3, 4, 5], 2], expected: [5] },
    ],
    cases: [[[1, 2, 3, 4, 5], 2], [[], 2], [[1], 1], [[1, 2, 3], 0]],
    laws: ["out.length <= Math.max(0, size)"],
  };
  writeFileSync(file, JSON.stringify({ schema: 1, families: [firstPage] }));
  assert.match(checkFile(file, { others: catalog() }).problems.join("\n"), /outside=wrap and outside=from-end give the same answers on every case/);
  writeFileSync(file, JSON.stringify({ schema: 1, families: [{ ...firstPage, stages: { pager: { part: "list.pages@1" } } }] }));
  assert.match(checkFile(file, { others: catalog() }).problems.join("\n"), /stage pager: no family list\.pages@1/);
  writeFileSync(file, JSON.stringify({ schema: 1, families: [{ ...firstPage, body: "${pager}(items, 0, size).concat(${outside})" }] }));
  assert.match(checkFile(file, { others: catalog() }).problems.join("\n"), /this axis is taken from a stage; it acts through \$\{pager\}/);
  assert.match(checkFile(file, { others: catalog(), rules: packetRules({ kind: "recipe", namespaces: ["probe.flow."], fields: [], minFamilies: 1 }) }).problems.join("\n"), /built from at least two stages/);
});

test("practice gives the worker the meaning but not the source, corrects it through Kuron, and keeps the score", async (t) => {
  const { practice, record } = await import("../lib/modules/practice.js");
  const dir = temp(t),
    db = library(dir),
    seen = [];
  const generate = async (model, packet) => {
    seen.push(packet);
    assert.equal(packet.source, undefined);
    assert.ok(packet.decisions.every((d) => typeof d.question === "string" && typeof d.chosen === "string"));
    // First hand-in is wrong on purpose; the second is the part's own source, as a stand-in for a correct worker.
    return { body: packet.correction ? db.get(packet.part).body : "null", tokens: { in: 10, out: 5 }, ms: 20 };
  };
  const result = await practice({ model: "fixture", count: 3, seed: 5, dir, generate });
  assert.deepEqual([result.practised, result.matchedFirstTry, result.matchedAfterCorrection, result.notMatched, result.localCalls, result.cloudCalls], [3, 0, 3, 0, 6, 0]);
  assert.ok(seen[1].correction.differences.length >= 1 && "expected" in seen[1].correction.differences[0]);
  const held = db.parts.family(seen[0].part.replace(/\{.*\}/, "")).cases.length - seen[0].examples.length;
  assert.ok(held >= 2, "some recorded answers are held back from the worker");
  const kept = record(dir);
  assert.equal(kept.rows, 3);
  assert.equal(Object.values(kept.families).reduce((n, f) => n + f.matched, 0), 3);
});

test("a recipe is practised as a flow: its stages are working functions the worker only calls", async (t) => {
  const { practice, job, named } = await import("../lib/modules/practice.js");
  const { compare } = await import("../lib/modules/proof.js");
  const ref = "flow.paged-totals{agg=max,order=value-desc,outside=clamp}@1";
  const { F, choice } = named(catalog(), ref);
  const packet = job(F, choice);
  assert.deepEqual(packet.available.map((s) => s.call), ["totals(rows, key, value)", "pager(items, page, size)"]);
  // The fixed decision of a stage and the ones the recipe took over are both spelled out for the worker.
  assert.ok(packet.available[0].decisions.some((d) => /→ skip/.test(d)) && packet.available[0].decisions.some((d) => /→ max/.test(d)));
  assert.deepEqual(packet.decisions.filter((d) => d.insideFunction).map((d) => d.insideFunction), ["totals", "totals", "pager", "pager"]);
  // The flow written against the stage names, with the recipe's own decision spelled out, matches the part.
  const few = F.axes.find((a) => a.name === "few").options[choice[4]].frag;
  const flow = ["const groups = totals(rows, key, value);", "if (groups.length <= 1 && " + few + ") return groups;", "return pager(groups, page, size);"].join("\n");
  assert.equal(compare(F, choice, flow).matched, true);
  assert.equal(compare(F, choice, "return [];").matched, false);
  // Writing one's own version of a stage shadows it rather than failing to compile.
  assert.doesNotMatch(JSON.stringify(compare(F, choice, "const pager = () => []; return pager();").differences), /does not compile/);
  // Practice runs exactly the parts a design names, and keeps what was handed in.
  const dir = temp(t);
  const result = await practice({ model: "fixture", parts: [ref], dir, generate: async () => ({ body: flow, tokens: { in: 1, out: 1 }, ms: 1 }) });
  assert.deepEqual([result.practised, result.matchedFirstTry], [1, 1]);
  assert.equal(JSON.parse(readFileSync(join(dir, "practice.jsonl"), "utf8").trim()).body, flow);
});

test("the bench draws two sets that never meet, and finds a pass that differs nearby", async (t) => {
  const { bench, benchParts, halfOf } = await import("../lib/modules/bench.js");
  const c = catalog();
  const dev = benchParts(c, { set: "dev", count: 6, seed: 3 }),
    held = benchParts(c, { set: "heldout", count: 6, seed: 3 });
  assert.ok(dev.every(({ F }) => halfOf(F.id) === "dev") && held.every(({ F }) => halfOf(F.id) === "heldout"));
  assert.deepEqual(benchParts(c, { set: "dev", count: 6, seed: 3 }).map(({ F }) => F.id), dev.map(({ F }) => F.id));
  // A worker that hands in the part's own source passes everywhere; one that only knows the recorded cases
  // passes them too, but answers differently on the neighbouring inputs.
  const dir = temp(t),
    db = library(dir);
  const exact = async (model, packet) => ({ body: db.get(packet.part).body, tokens: { in: 1, out: 1 }, ms: 1 });
  const parrot = async (model, packet) => {
    const p = db.get(packet.part);
    const table = JSON.stringify(p.tests.map((x) => [JSON.stringify(x.args), x.expected]));
    return { body: "const t=new Map(" + table + ");const k=JSON.stringify([" + db.parts.family(packet.part.replace(/\{.*\}/, "")).params.map((x) => x.name).join(",") + "]);return t.has(k)?t.get(k):null;", tokens: { in: 1, out: 1 }, ms: 1 };
  };
  const good = await bench({ model: "fixture", set: "dev", count: 4, seed: 3, dir, out: join(dir, "good.json"), generate: exact });
  assert.equal(good.summary.matched, 4);
  assert.equal(good.summary.matchedButDifferNearby, 0);
  const bad = await bench({ model: "fixture", set: "dev", count: 4, seed: 3, dir, out: join(dir, "bad.json"), generate: parrot });
  assert.equal(bad.summary.matched, 4);
  assert.ok(bad.summary.matchedButDifferNearby >= 3, "a body that only knows the recorded cases is caught nearby");
  assert.equal(JSON.parse(readFileSync(join(dir, "bad.json"), "utf8")).rows.length, 4);
});

test("the bundled catalog is whole: no clashing ids, and the ledger covers every family", () => {
  const c = catalog();
  assert.deepEqual(c.broken, []);
  const s = c.stats();
  assert.equal(s.unproven, 0, "run `kuron modules verify` after changing catalog files");
  assert.ok(s.distinct <= s.declared);
  // Re-run a handful of families and require the same fingerprints the ledger recorded.
  const keys = [...c.entries.keys()];
  for (let i = 0; i < keys.length; i += Math.max(1, Math.floor(keys.length / 5))) {
    const receipt = prove(c.family(keys[i]));
    assert.deepEqual(receipt.problems, []);
    assert.equal(receipt.golden, c.ledger.families[keys[i]].golden, keys[i]);
  }
  assert.ok(existsSync(join(catalogDir, "core", "00-exemplars.json")));
  void copyFileSync, mkdirSync, choiceFor, variantRef;
});
