import { test } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "../page/app.js";
import { buildApp } from "../page/assemble.js";
import { API, DESIGN, COST, FUNCTIONS, USED, json, sse, setup, until } from "./helpers/app-page.mjs";

test("the whole run: one design from Sonnet, every function from Nano, the finished app", async () => {
  const s = setup({ design: () => sse([["start", { at: "t" }], ["design", { design: DESIGN, cost: COST }]]) });
  await startApp(s.deps);
  assert.deepEqual(s.visible(), ["p-compose"]);
  s.type("  A tip splitter  ");
  assert.equal(s.$("idea-count").textContent, "18 / 400");
  s.$("send").click();
  await until(() => !s.$("p-done").hidden);

  const post = s.calls.fetch.find((c) => c.url === API + "/api/live/design");
  assert.equal(post.method, "POST");
  assert.deepEqual(JSON.parse(post.body), { idea: "A tip splitter" });
  assert.equal(post.headers.get("content-type"), "application/json");
  assert.equal(post.headers.get("authorization"), "Bearer tok-1");
  assert.equal(s.calls.open.length, 1);
  assert.equal(s.calls.write.length, 2);
  assert.deepEqual(s.calls.check.map((c) => c.functions), [[FUNCTIONS[0]], FUNCTIONS]);

  const html = buildApp({ page: DESIGN.page, functions: FUNCTIONS, start: "start" });
  assert.equal(s.$("app").getAttribute("srcdoc"), html);
  assert.equal(s.$("d-title").textContent, "Tip splitter");
  assert.equal(s.$("stats").textContent, "2 of 2 functions passed their checks · 2 lines written by Gemini Nano on this computer");
  assert.equal(s.$("cost").textContent, "Sonnet 5.5 designed it once: 1,000 input and 5,000 output tokens, about $0.052");
  assert.equal(s.$("start-note").hidden, true);
  assert.equal(s.$("code").textContent, FUNCTIONS.join("\n\n"));
  assert.equal(s.$("download").getAttribute("href"), "blob:kuron/1");
  assert.equal(s.$("download").getAttribute("download"), "tip-splitter.html");
  assert.equal(s.calls.blobs[0].type, "text/html");
  assert.equal(await s.calls.blobs[0].text(), html);
  assert.deepEqual(JSON.parse(s.store.get("kuron.live.design")), { design: DESIGN, cost: COST });
  assert.deepEqual([...s.$("tickets").children].map((li) => li.textContent), ["split — passed on try 1 · 1 line", "start — passed on try 1 · 1 line"]);
  assert.equal(s.$("send").disabled, false);
});

test("an empty idea sends nothing", async () => {
  const s = setup({ design: () => assert.fail("must not be called") });
  await startApp(s.deps);
  s.type("   ");
  s.$("send").click();
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(s.visible(), ["p-compose"]);
  assert.equal(s.calls.fetch.filter((c) => c.url === API + "/api/live/design").length, 0);
});

test("what a refused or failed design shows", async () => {
  const cases = [
    [() => json(409, { error: "used" }), ["used"], false],
    [() => json(502, "not an object"), ["server"], false],
    [() => sse([["start", {}], ["error", { error: "upstream", retry: true }]]), ["upstream"], true],
    [() => sse([["error", { error: "bad-json" }]]), ["stopped empty bad-json bad-design"], false],
    [async () => { throw new Error("offline"); }, ["connection"], false],
  ];
  for (const [design, shown, retry] of cases) {
    const s = setup({ design });
    await startApp(s.deps);
    s.type("x");
    s.$("send").click();
    await until(() => !s.$("p-error").hidden);
    assert.deepEqual(s.errors(), shown);
    assert.equal(s.$("retry").hidden, !retry);
    assert.equal(s.$("send").disabled, false);
    assert.equal(s.store.has("kuron.live.design"), false);
  }
});

test("try again goes back to the start", async () => {
  const s = setup({ design: () => sse([["error", { error: "upstream", retry: true }]]) });
  await startApp(s.deps);
  s.type("x");
  s.$("send").click();
  await until(() => !s.$("p-error").hidden);
  s.$("retry").click();
  await until(() => !s.$("p-compose").hidden);
  assert.equal(s.calls.fetch.filter((c) => c.url === API + "/api/live/me").length, 2);
});

test("an account that used its design builds it again from this browser's copy, without calling Sonnet", async () => {
  const s = setup({ me: USED, saved: { design: DESIGN, cost: COST } });
  await startApp(s.deps);
  assert.deepEqual(s.visible(), ["p-used"]);
  assert.equal(s.$("who-used").textContent, "octo");
  assert.equal(s.$("rebuild").hidden, false);
  assert.equal(s.$("no-saved").hidden, true);
  s.$("rebuild").click();
  await until(() => !s.$("p-done").hidden);
  assert.equal(s.calls.write.length, 2);
  assert.equal(s.calls.open.length, 1);
  s.$("rebuild-done").click();
  await until(() => s.calls.write.length === 4 && !s.$("p-done").hidden);
  assert.equal(s.calls.open.length, 1);
  assert.equal(s.$("download").getAttribute("href"), "blob:kuron/2");
  assert.equal(s.calls.fetch.filter((c) => c.url === API + "/api/live/design").length, 0);

  const none = setup({ me: USED });
  await startApp(none.deps);
  assert.deepEqual(none.visible(), ["p-used"]);
  assert.equal(none.$("rebuild").hidden, true);
  assert.equal(none.$("no-saved").hidden, false);
});

test("a start function that never passes is pointed out, and a Nano failure is shown with its message", async () => {
  const s = setup({ me: USED, saved: { design: DESIGN, cost: COST }, write: (name) => (name === "start" ? "nonsense" : "function " + name + "() { return 1; }") });
  await startApp(s.deps);
  s.$("rebuild").click();
  await until(() => !s.$("p-done").hidden);
  assert.equal(s.$("start-note").hidden, false);
  assert.equal(s.$("stats").textContent, "1 of 2 functions passed their checks · 1 line written by Gemini Nano on this computer");
  assert.equal(s.$("tickets").children[1].textContent, "start — skipped: no try passed its checks");

  const f = setup({ me: USED, saved: { design: DESIGN, cost: COST }, openError: new Error("model crashed") });
  await startApp(f.deps);
  f.$("rebuild").click();
  await until(() => !f.$("p-error").hidden);
  assert.deepEqual(f.errors(), ["nano"]);
  assert.equal(f.$("error-detail").textContent, "model crashed");
});
