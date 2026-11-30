import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { catalog } from "../lib/modules/catalog.js";
import { register, TOOLS, callTool } from "../lib/modules/tools.js";
import { extendFamily } from "../lib/modules/extend.js";

const temp = (t) => {
  const d = mkdtempSync(join(tmpdir(), "kuron-extend-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
};
// A family whose axis "over" carries its behaviour in each option's fragment.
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
// A family whose axis "side" is a plain value the body branches on.
const pad = () => ({
  id: "probe.pad",
  version: 1,
  title: "文字を幅にそろえる",
  en: "Pad text to a width",
  summary: "文字列を指定の幅まで空白で埋め、どちらに寄せるかを選ぶ。",
  fields: [],
  params: ["text:text", "width:integer"],
  returns: "text",
  axes: [{ name: "side", title: "どちらに寄せるか", options: { left: { js: "'left'", is: "左に寄せ、右を空白で埋める" }, right: { js: "'right'", is: "右に寄せ、左を空白で埋める" } } }],
  body: ["const pad = Math.max(0, width - text.length);", "if (${side} === 'left') return text + ' '.repeat(pad);", "return ' '.repeat(pad) + text;"],
  anchors: [
    { opt: { side: "left" }, args: ["ab", 4], expected: "ab  " },
    { opt: { side: "right" }, args: ["ab", 4], expected: "  ab" },
    { opt: { side: "left" }, args: ["abc", 2], expected: "abc" },
  ],
  cases: [
    ["ab", 4],
    ["abc", 2],
    ["", 3],
    ["x", 1],
    ["ab", 5],
  ],
  laws: ["out.length === Math.max(text.length, width)", "out.trim() === text.trim()"],
});
const wrap = {
  family: "probe.gauge",
  axis: "over",
  option: "wrap",
  meaning: "上限を超えたら、max で割った余りにする",
  examples: [
    { opt: { snap: "ceil" }, args: [17, 5, 18], expected: 2 },
    { opt: { snap: "floor" }, args: [50, 5, 20], expected: 10 },
  ],
};
// The local model stands in as a list of replies; every packet it was given is kept.
const scripted = (...replies) => {
  const seen = [];
  const generate = async (model, packet, how) => {
    seen.push({ packet, how });
    const r = replies[Math.min(seen.length - 1, replies.length - 1)];
    return { fragment: r.fragment ?? null, body: r.body ?? null, tokens: { in: 100, out: 5 }, ms: 1 };
  };
  return { generate, seen };
};

test("a new option written by the local model is run with the whole family and registered as the next version; the old one stays", async (t) => {
  const dir = temp(t);
  await register({ families: [gauge()] }, { dir });
  const m = scripted({ fragment: "v % max" });
  const r = await extendFamily(wrap, { dir, generate: m.generate });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.family, "probe.gauge@2");
  assert.equal(r.attempts, 1);
  assert.equal(r.written, "the option's fragment");
  assert.match(r.registered, /^probe\.gauge@2 \(9 concrete parts, 9 told apart\)$/);
  // The local model saw the verified body with its holes and the sibling fragments, and was asked for the fragment only.
  assert.equal(m.seen[0].packet.add.fragment, "write it");
  assert.match(m.seen[0].packet.body, /\$\{over\}/);
  assert.deepEqual(m.seen[0].how.required, ["fragment"]);
  const c = catalog({ user: join(dir, "families") });
  assert.deepEqual(c.family("probe.gauge@2").axes[1].options.map((o) => o.name), ["cap", "none", "wrap"]);
  assert.deepEqual(c.family("probe.gauge@1").axes[1].options.map((o) => o.name), ["cap", "none"], "the old version is untouched");
  assert.equal(r.note, undefined, "the examples took snap both ways, so nothing is left unpinned");
  const log = readFileSync(join(dir, "extensions.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(log.at(-1).fragment, "v % max");
  // Examples that all keep snap at one option say so, whatever the outcome; a dry run registers nothing.
  const narrow = await extendFamily(
    { ...wrap, option: "half", meaning: "上限を超えたら半分にする", examples: [{ opt: { snap: "ceil" }, args: [17, 5, 18], expected: 10 }, { opt: { snap: "ceil" }, args: [102, 5, 100], expected: 52.5 }] },
    { dir, generate: scripted({ fragment: "v / 2" }).generate, dryRun: true },
  );
  assert.match(narrow.note, /only with one choice of snap/);
  assert.equal(narrow.registered, narrow.ok ? null : undefined);
  assert.equal(catalog({ user: join(dir, "families") }).latest.get("probe.gauge"), 2, "a dry run registers nothing");
});

test("a wrong option is handed back with Kuron's reason, and one that changes an old option is never registered", async (t) => {
  const dir = temp(t);
  await register({ families: [gauge()] }, { dir });
  // "max" is what cap already does: the family check refuses two options that cannot be told apart.
  const m = scripted({ fragment: "max" }, { fragment: "v % max" });
  const r = await extendFamily(wrap, { dir, generate: m.generate });
  assert.equal(r.ok, true);
  assert.equal(r.attempts, 2);
  assert.match(JSON.stringify(m.seen[1].packet.correction.problems), /expected 2 but the body gives 18|give the same answers/);
  // A body that keeps every worked example but answers differently on an input nobody wrote down.
  const dir2 = temp(t);
  await register({ families: [gauge()] }, { dir: dir2 });
  const sly = scripted({ fragment: "v % max", body: "const v = ${snap}(value, step);\nreturn v > max ? ${over} : (value === 0 ? 1 : v);" });
  const bad = await extendFamily(wrap, { dir: dir2, generate: sly.generate, attempts: 2 });
  assert.equal(bad.ok, false);
  assert.equal(bad.attempts, 2);
  assert.match(bad.problems[0], /an existing option changed its results/);
  assert.match(bad.next, /Refine the meaning/);
  assert.equal(catalog({ user: join(dir2, "families") }).latest.get("probe.gauge"), 1, "nothing was registered");
});

test("for an axis of plain values the new value is the option's own name, and the local model writes the branch for it", async (t) => {
  const dir = temp(t);
  await register({ families: [pad()] }, { dir });
  const branch = ["const pad = Math.max(0, width - text.length);", "if (${side} === 'left') return text + ' '.repeat(pad);", "if (${side} === 'center') return ' '.repeat(Math.floor(pad / 2)) + text + ' '.repeat(pad - Math.floor(pad / 2));", "return ' '.repeat(pad) + text;"].join("\n");
  // First no body at all (the value alone cannot work), then the branch.
  const m = scripted({ fragment: "'center'" }, { body: branch });
  const r = await extendFamily(
    { family: "probe.pad@1", axis: "side", option: "center", meaning: "中央にそろえ、余りの 1 文字は右に回す", examples: [{ args: ["ab", 5], expected: " ab  " }, { args: ["ab", 4], expected: " ab " }] },
    { dir, generate: m.generate },
  );
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.written, "a branch in the body");
  assert.equal(r.bodyChanged, true);
  assert.equal(r.attempts, 2);
  assert.equal(m.seen[0].packet.add.fragment, "'center'");
  assert.deepEqual(m.seen[0].how.required, ["body"]);
  assert.match(JSON.stringify(m.seen[1].packet.correction), /the body must change/);
  const F = catalog({ user: join(dir, "families") }).family("probe.pad@2");
  assert.deepEqual(F.axes[0].options.map((o) => o.name), ["left", "right", "center"]);
});

test("what can be refused is refused before the local model is asked, and the tool is on the parts server", async (t) => {
  const dir = temp(t);
  await register({ families: [gauge()] }, { dir });
  const m = scripted({ fragment: "v % max" });
  const tries = [
    [{ ...wrap, family: "probe.nothing" }, /No family probe\.nothing/],
    [{ ...wrap, family: "probe.gauge@0" }, /Extend the latest version, probe\.gauge@1/],
    [{ ...wrap, axis: "snap" }, /shared option set step\.snap/],
    [{ ...wrap, option: "cap" }, /already has the option cap/],
    [{ ...wrap, option: "Wrap" }, /kebab-case/],
    [{ ...wrap, examples: [] }, /1 to 8 worked examples/],
    [{ ...wrap, examples: [{ opt: { snap: "sideways" }, args: [1, 1, 1], expected: 1 }] }, /axis snap has no option sideways/],
  ];
  for (const [spec, why] of tries) await assert.rejects(extendFamily(spec, { dir, generate: m.generate }), why);
  assert.equal(m.seen.length, 0);
  assert.ok(TOOLS.some((x) => x.name === "parts_extend"));
  process.env.KURON_LIBRARY_DIR = dir;
  t.after(() => delete process.env.KURON_LIBRARY_DIR);
  const reply = await callTool("parts_extend", { ...wrap, option: "cap" });
  assert.equal(reply.isError, true);
  assert.match(reply.content[0].text, /already has the option cap/);
});
