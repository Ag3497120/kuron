import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { checksDoc, runChecks } from "../page/harness.js";
import { buildDoc } from "../page/assemble.js";

// The document of one check, loaded as a top-level jsdom window: there parent is the window itself, so the
// message the document sends to its parent arrives on the same window.
function runDoc(doc) {
  return new Promise((resolve, reject) => {
    const dom = new JSDOM(doc, { runScripts: "dangerously", virtualConsole: new VirtualConsole() });
    const timer = setTimeout(() => reject(new Error("the checks document sent no message")), 1000);
    dom.window.addEventListener("message", (e) => {
      clearTimeout(timer);
      resolve(JSON.parse(JSON.stringify(e.data)));
    });
  });
}

const PAGE = `<!doctype html><html><head><style>p{margin:0}</style></head><body>
<input id="n" value="1"><button id="add">Add</button><output id="out">0</output>
</body></html>`;
const FNS = [
  "function double(x) { return x * 2; }",
  "function start() { const s = { n: 0 }; document.getElementById('add').addEventListener('click', () => { s.n += Number(document.getElementById('n').value); document.getElementById('out').textContent = String(double(s.n)); }); }",
];

test("a passing check, run on the page with the functions defined", async () => {
  const data = await runDoc(checksDoc({ page: PAGE, functions: FNS, check: "start(); type('#n', '3'); click('#add'); eq(text('#out'), '6')", token: "t1" }));
  assert.deepEqual(data, { kuron: "check", token: "t1", ok: true, message: "", errors: [] });
});

test("what failing checks say", async () => {
  const cases = [
    ["eq(double(2), 5)", false, "expected 5, got 4"],
    ["eq(text('#out'), 'x')", false, 'expected "x", got "0"'],
    ["ok(0)", false, "expected a true value, got 0"],
    ["$('#missing')", false, "no element matches #missing"],
    ["eq(double(2), 4); throw 'plain'", false, "plain"],
    ["eq([1, 2], [2, 1])", false, "expected [2,1], got [1,2]"],
    ["eq(undefined, null)", false, "expected null, got undefined"],
    ["eq(nothing(), 1)", false, "nothing is not defined"],
    ["eq({ b: 1, a: [1, { d: 2, c: 3 }] }, { a: [1, { c: 3, d: 2 }], b: 1 })", true, ""],
    ["ok($$('#n, #out').length === 2); eq($('#n').value, '1')", true, ""],
  ];
  for (const [check, ok, message] of cases) {
    const data = await runDoc(checksDoc({ page: PAGE, functions: FNS, check, token: "t" }));
    assert.equal(data.ok, ok, check);
    assert.equal(data.message, message, check);
    assert.deepEqual(data.errors, [], check);
  }
});

test("type fires input and change, and the page's errors are reported, also those inside event listeners", async () => {
  const page = '<body><input id="i"><button id="b">b</button><p id="log"></p></body>';
  const functions = [
    "function broken( {",
    "function start() { const i = document.getElementById('i'); i.addEventListener('input', () => { document.getElementById('log').textContent += 'I'; }); i.addEventListener('change', () => { document.getElementById('log').textContent += 'C'; }); document.getElementById('b').addEventListener('click', () => { throw new Error('in listener'); }); }",
  ];
  const data = await runDoc(checksDoc({ page, functions, check: "start(); type('#i', 'x'); eq(text('#log'), 'IC'); click('#b')", token: "t3" }));
  assert.equal(data.ok, true);
  assert.equal(data.errors.length, 2);
  assert.match(data.errors[1], /in listener/);
});

test("neither a check nor the code can break out of its script element", async () => {
  const doc = checksDoc({ page: PAGE, functions: ["function tag() { return '</script><i>'; }"], check: "eq(tag(), '</script><i>')", token: "t4" });
  assert.equal(doc.includes("</script><i>"), false);
  const data = await runDoc(doc);
  assert.equal(data.ok, true, data.message);
});

test("the document is the page with the error collector first, then the functions, then the check", () => {
  const doc = checksDoc({ page: "<body></body>", functions: ["function a() {}"], check: "ok(1)", token: "t5" });
  const scripts = [...doc.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 3);
  assert.equal(scripts[1], "function a() {}");
  assert.match(scripts[0], /addEventListener\("error"/);
  assert.equal(doc, buildDoc({ page: "<body></body>", scripts }));
});

// A stand-in for the browser window: frames are plain objects, and a test answers for them through post().
function fakeHost(answer) {
  const listeners = new Set();
  const host = {
    frames: [],
    listeners,
    document: {
      createElement(tag) {
        const frame = { tag, attrs: {}, style: {}, contentWindow: { frame: host.frames.length }, removed: false, setAttribute(k, v) { this.attrs[k] = v; }, remove() { this.removed = true; } };
        host.frames.push(frame);
        return frame;
      },
      body: { append: (frame) => answer && answer(frame, host.frames.length - 1) },
    },
    addEventListener: (type, fn) => type === "message" && listeners.add(fn),
    removeEventListener: (type, fn) => type === "message" && listeners.delete(fn),
    post: (data, source) => [...listeners].forEach((fn) => fn({ data, source })),
  };
  return host;
}
const CHECKS = ["eq(double(2), 4)", "eq(double(2), 5)", "ok(1)"];

test("runChecks: a fresh sandboxed frame for each check, stopping at the first failure", async () => {
  const host = fakeHost((frame, i) => {
    assert.equal(frame.tag, "iframe");
    assert.equal(frame.attrs.sandbox, "allow-scripts");
    assert.equal(frame.style.display, "none");
    assert.equal(frame.srcdoc, checksDoc({ page: PAGE, functions: FNS, check: CHECKS[i], token: "tok" + i }));
    host.post({ kuron: "check", token: "tok" + i, ok: false, message: "forged", errors: [] }, { another: "window" });
    host.post({ kuron: "check", token: "wrong", ok: false, message: "wrong token", errors: [] }, frame.contentWindow);
    host.post({ kuron: "check", token: "tok" + i, ok: i === 0, message: i === 0 ? "" : "expected 5, got 4", errors: [] }, frame.contentWindow);
  });
  let n = 0;
  const r = await runChecks({ page: PAGE, functions: FNS, checks: CHECKS, host, makeToken: () => "tok" + n++ });
  assert.deepEqual(r, { ok: false, message: "check 2 failed: expected 5, got 4" });
  assert.equal(host.frames.length, 2);
  assert.ok(host.frames.every((f) => f.removed));
  assert.equal(host.listeners.size, 0);
});

test("runChecks: all checks pass", async () => {
  const host = fakeHost((frame, i) => host.post({ kuron: "check", token: "k" + i, ok: true, message: "", errors: [] }, frame.contentWindow));
  let n = 0;
  assert.deepEqual(await runChecks({ page: PAGE, functions: FNS, checks: CHECKS, host, makeToken: () => "k" + n++ }), { ok: true });
  assert.equal(host.frames.length, 3);
  assert.ok(host.frames.every((f) => f.removed));
});

test("runChecks: an error on the page fails the check even when its statements passed", async () => {
  const host = fakeHost((frame) => host.post({ kuron: "check", token: "e", ok: true, message: "", errors: ["Uncaught SyntaxError: Unexpected token '{'"] }, frame.contentWindow));
  const r = await runChecks({ page: PAGE, functions: FNS, checks: CHECKS, host, makeToken: () => "e" });
  assert.deepEqual(r, { ok: false, message: "check 1: the page reported an error: Uncaught SyntaxError: Unexpected token '{'" });
  assert.equal(host.frames.length, 1);
});

test("runChecks: a frame that never answers is given up on", async () => {
  const host = fakeHost(null);
  const r = await runChecks({ page: PAGE, functions: FNS, checks: CHECKS, host, makeToken: () => "x", timeoutMs: 30 });
  assert.deepEqual(r, { ok: false, message: "check 1 did not finish within 0.03 s" });
  assert.equal(host.frames.length, 1);
  assert.equal(host.frames[0].removed, true);
  assert.equal(host.listeners.size, 0);
});
