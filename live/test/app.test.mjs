import { test } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "../page/app.js";
import { API, OPEN, SIGNED_OUT, json, setup, until } from "./helpers/app-page.mjs";

test("a browser without Gemini Nano sees why, and nothing is fetched", async () => {
  for (const state of ["unavailable", "unsupported"]) {
    const s = setup({ nano: state });
    await startApp(s.deps);
    assert.deepEqual(s.visible(), ["p-unsupported"]);
    assert.equal(s.$("unsupported-state").textContent, state);
    assert.equal(s.calls.fetch.length, 0);
  }
});

test("without the API address the page says it is not set up, and fetches nothing", async () => {
  const s = setup({ api: "" });
  await startApp(s.deps);
  assert.deepEqual(s.visible(), ["p-error"]);
  assert.deepEqual(s.errors(), ["not-configured"]);
  assert.equal(s.calls.fetch.length, 0);
});

test("closed, out of budget, signed out, and a server that cannot be reached", async () => {
  const closed = setup({ me: { ...OPEN, open: false, signedIn: false } });
  await startApp(closed.deps);
  assert.deepEqual(closed.visible(), ["p-closed"]);
  assert.equal(closed.$("window").textContent, "The trial runs from 2026-12-05 00:00 to 2026-12-19 00:00 (UTC).");
  assert.deepEqual(closed.calls.fetch.map((c) => [c.url, c.method]), [[API + "/api/live/me", "GET"]]);
  assert.equal(closed.auth(0), "Bearer tok-1");

  const budget = setup({ me: { ...OPEN, budget: false } });
  await startApp(budget.deps);
  assert.deepEqual(budget.visible(), ["p-budget"]);

  const out = setup({ me: SIGNED_OUT, token: null });
  await startApp(out.deps);
  assert.deepEqual(out.visible(), ["p-signin"]);
  assert.equal(out.auth(0), null);
  const links = [...out.doc.querySelectorAll("[data-signin]")];
  assert.equal(links.length, 2);
  for (const a of links) assert.equal(a.getAttribute("href"), API + "/api/live/login");

  for (const me of [() => json(500, { error: "x" }), async () => { throw new Error("offline"); }]) {
    const down = setup({ me });
    await startApp(down.deps);
    assert.deepEqual(down.visible(), ["p-error"]);
    assert.deepEqual(down.errors(), ["server"]);
    assert.equal(down.$("retry").hidden, true);
  }
});

test("the token the GitHub sign-in sends back is kept, and the address is cleaned", async () => {
  const s = setup({ hash: "#s=tok-new.sig", token: null });
  await startApp(s.deps);
  assert.equal(s.store.get("kuron.live.session"), "tok-new.sig");
  assert.equal(s.calls.cleanUrl, 1);
  assert.equal(s.auth(0), "Bearer tok-new.sig");
  assert.deepEqual(s.visible(), ["p-compose"]);
  assert.equal(s.$("who").textContent, "octo");
  assert.equal(s.$("idea-count").textContent, "0 / 400");

  const plain = setup();
  await startApp(plain.deps);
  assert.equal(plain.calls.cleanUrl, 0);
});

test("a token the server no longer accepts is forgotten", async () => {
  const s = setup({ me: SIGNED_OUT, token: "expired" });
  await startApp(s.deps);
  assert.deepEqual(s.visible(), ["p-signin"]);
  assert.equal(s.store.has("kuron.live.session"), false);
});

test("sign out forgets the token and asks the server again", async () => {
  const s = setup({ me: (n) => json(200, n === 1 ? OPEN : SIGNED_OUT) });
  await startApp(s.deps);
  assert.deepEqual(s.visible(), ["p-compose"]);
  s.$("signout").click();
  await until(() => !s.$("p-signin").hidden);
  assert.equal(s.store.has("kuron.live.session"), false);
  assert.equal(s.calls.fetch.length, 2);
  assert.equal(s.auth(1), null);
});

test("Gemini Nano is downloaded only on a click, with progress, and then the page moves on", async () => {
  const s = setup({ nano: "downloadable", me: SIGNED_OUT, token: null });
  await startApp(s.deps);
  assert.deepEqual(s.visible(), ["p-model"]);
  assert.equal(s.calls.open.length, 0);
  s.$("get-model").click();
  await until(() => !s.$("p-signin").hidden);
  assert.equal(s.calls.open.length, 1);
  assert.equal(typeof s.calls.open[0].onProgress, "function");
  assert.equal(s.$("model-progress").hidden, false);
  assert.equal(Number(s.$("model-progress").value), 0.5);
  assert.equal(s.$("model-note").textContent, "50%");

  const f = setup({ nano: "downloadable", openError: new Error("not enough space") });
  await startApp(f.deps);
  f.$("get-model").click();
  await until(() => !f.$("p-error").hidden);
  assert.deepEqual(f.errors(), ["nano"]);
  assert.equal(f.$("error-detail").textContent, "not enough space");
  assert.equal(f.$("error-detail").hidden, false);
  assert.equal(f.$("get-model").disabled, false);
});

test("an error sent back by the GitHub sign-in is shown once, and the address is cleaned", async () => {
  const s = setup({ search: "?e=new-account" });
  await startApp(s.deps);
  assert.deepEqual(s.visible(), ["p-error"]);
  assert.deepEqual(s.errors(), ["new-account"]);
  assert.equal(s.calls.cleanUrl, 1);
  assert.equal(s.calls.fetch.length, 0);
});
