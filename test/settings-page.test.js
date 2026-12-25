// The settings as the page draws them (app/index.html and app/app.js in jsdom), against this host, a host from before
// these settings, and the try site's answers. No model is called.
import test from "node:test";
import assert from "node:assert/strict";
import { fake, host, until } from "./fixtures/host.mjs";
import { page } from "./fixtures/page.mjs";

const nodeFetch = globalThis.fetch;
const options = (P, name) => [...P.$(`[name=${name}]`).list.options].map((o) => o.value);
const note = (P, key) => P.$(`[data-where=${key}]`);

test("every model field takes any name, offers the host's list, and says where its model runs", async (t) => {
  fake(t);
  const H = await host(t, { settings: { cloudModel: "claude-opus-5-6", cloudEffort: "max" } });
  const P = await page(t, async (path, body) => { const r = await nodeFetch(H.base() + path, { method: body ? "POST" : "GET", headers: { "x-kuron-token": H.token(), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return r });
  await P.open();
  const claude = ["claude-fable-5-2", "claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5", "claude-opus-5-5", "claude-sonnet-5-5"], short = ["fable", "opus", "sonnet", "haiku", "opusplan", "default", "best"], copilot = ["Microsoft Copilot", "Microsoft 365 Copilot"];
  for (const name of ["cloudModel", "localModel", "eventModel", "visionModel"]) {
    const field = P.$(`[name=${name}]`);
    assert.deepEqual([field.tagName, field.type, field.getAttribute("autocapitalize"), field.getAttribute("spellcheck")], ["INPUT", "text", "off", "false"], name);
    assert.deepEqual(options(P, name), [...claude, ...(["cloudModel", "eventModel"].includes(name) ? copilot : []), ...short], name + ": the short names come last");
  }
  for (const name of ["cloudEffort", "implementerEffort", "eventEffort"]) assert.deepEqual([...P.$(`[name=${name}]`).options].map((o) => o.value), ["low", "medium", "high", "xhigh", "max"]);
  assert.deepEqual(["cloudEffort", "implementerEffort", "eventEffort", "skeletonModel"].map((n) => P.$(`[name=${n}]`).value), ["max", "medium", "low", "auto"]);
  assert.deepEqual([...P.$("[name=skeletonModel]").options].map((o) => o.value), ["auto", "designer", ""]);
  assert.equal(note(P, "cloudModel").textContent, "Claude Code で動きます（サブスク）");
  assert.ok(!note(P, "cloudModel").classList.contains("bad"));
  assert.match(note(P, "localModel").textContent, /Ollama が動いていない/);

  // a name that is fine is saved and the window closes; it is kept as it is passed on
  P.$("[name=cloudModel]").value = "Claude-Fable-5-2";
  P.$("[name=eventModel]").value = "fable";
  P.$("[name=eventEffort]").value = "xhigh";
  P.$("[name=skeletonModel]").value = "designer";
  P.save();
  await until(() => !P.$("#settings").open, "the window to close");
  const s = (await H.state()).settings;
  assert.deepEqual([s.cloudModel, s.eventModel, s.eventEffort, s.cloudEffort, s.implementerEffort, s.skeletonModel], ["claude-fable-5-2", "fable", "xhigh", "max", "medium", "designer"]);

  // one the role cannot use is saved too, and said under its field in the window that stays open
  await P.open();
  assert.equal(P.$("[name=cloudModel]").value, "claude-fable-5-2");
  P.$("[name=localModel]").value = "Codex:gpt-6.1-sol";
  P.save();
  await until(() => note(P, "localModel").classList.contains("bad"), "the word under the field");
  assert.ok(P.$("#settings").open);
  assert.equal(P.$("[name=localModel]").value, "codex:gpt-6.1-sol");
  assert.match(note(P, "localModel").textContent, /^codex:gpt-6\.1-sol は、この役では使えません/);
  assert.match(P.$("#settings-said").textContent, /^保存しました。次のモデルは、このままでは動きません実装役 — codex:gpt-6\.1-sol は、この役では使えません/, "said beside the button as well");
  assert.equal((await H.state()).settings.localModel, "codex:gpt-6.1-sol");
  // it does not hold the window open once it is known
  P.save();
  await until(() => !P.$("#settings").open, "the window to close");

  // what the host refuses is said in the window, where a toast could not be seen
  await P.open();
  assert.equal(P.$("#settings-said").hidden, true);
  P.$("[name=cloudModel]").value = "Microsoft 365 Copilot";
  P.save();
  await until(() => !P.$("#settings-said").hidden, "the reason");
  assert.match(P.$("#settings-said").textContent, /Microsoft 365 の/);
  assert.ok(P.$("#settings").open);
  assert.equal((await H.state()).settings.cloudModel, "claude-fable-5-2");
});

const older = { cloudModel: "opus", cloudEffort: "medium", eventModel: "claude-haiku-5-5", localModel: "inkling-2-mini", visionModel: "qwen3.5:4b", autoEscalate: true, fastMode: false, webDesigner: false, webImplementer: false, recent: [] };
const stateOf = (settings) => ({ settings, folder: null, conversations: [], conversation: null, world: null, scene: null, jobs: [], checks: {}, vision: null, modes: [], stale: false });

test("a host from before these settings, and the try site, get a page that shows and sends only what they know", async (t) => {
  for (const [name, settings, models, site] of [["an older host", { ...older, skeletonModel: "auto" }, { local: ["qwen3.5:4b"] }, false], ["the try site", { ...older, localModel: "—", visionModel: "—", site: "try" }, { local: [] }, true]]) {
    const saved = [];
    const P = await page(t, async (path, body) => {
      if (path === "/api/app/settings") saved.push(body);
      return Response.json(path === "/api/app/state" ? stateOf(settings) : path === "/api/app/models" ? models : path === "/api/app/connections" ? { site: { signedIn: true, login: "", how: "" } } : path === "/api/app/home" ? { ideas: [] } : { settings });
    }, { site });
    await P.open();
    assert.deepEqual(["implementerEffort", "eventEffort", "ultracode", "finalReview"].map((n) => P.$(`[name=${n}]`).closest("label").hidden), [true, true, true, true], name);
    assert.equal(P.$("[name=skeletonModel]").closest("label").hidden, site, name);
    assert.equal(P.$("[name=cloudEffort]").closest("label").hidden, false);
    assert.ok(["cloudModel", "localModel", "eventModel", "visionModel"].every((k) => note(P, k).hidden), name + ": nothing is said of where a model runs");
    assert.deepEqual(options(P, "localModel"), models.local, name);
    assert.equal(P.$("[name=localModel]").value, settings.localModel);
    P.$("[name=localModel]").value = "claude-opus-5-6";
    P.save();
    await until(() => !P.$("#settings").open, "the window to close");
    assert.equal(saved.length, 1);
    assert.deepEqual(Object.keys(saved[0]).sort(), ["m365Client", "m365Tenant", ...Object.keys(settings).filter((k) => !["recent", "site"].includes(k))].sort(), name);
    assert.equal(saved[0].localModel, "claude-opus-5-6");
  }
});

test("in English, nothing of the model settings is left in Japanese", async (t) => {
  fake(t);
  const H = await host(t, { settings: { cloudModel: "codex:x", localModel: "anthropic:y", eventModel: "openai:z", visionModel: "Microsoft Copilot" } });
  const P = await page(t, async (path, body) => nodeFetch(H.base() + path, { method: body ? "POST" : "GET", headers: { "x-kuron-token": H.token(), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }), { lang: "en" });
  await P.open();
  assert.equal(P.$("[name=skeletonModel]").value, "auto");
  const japanese = /[\u3040-\u30ff\u3400-\u9fff]/, left = async () => {
    await new Promise((r) => setTimeout(r, 20)); // the table is applied when the page changes
    const out = [], walk = P.window.document.createTreeWalker(P.$("#settings-form"), P.window.NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode()); ) if (japanese.test(n.nodeValue) && !n.parentElement.closest("#m365-settings, #connect-rows, #choose-copilot, #lang-select") && !/^Language/.test(n.nodeValue.trim())) out.push(n.nodeValue.trim());
    return out;
  };
  assert.deepEqual(await left(), []);
  assert.match(note(P, "cloudModel").textContent, /^codex:x cannot be used in this role/);
  assert.equal(note(P, "eventModel").textContent, "Runs through the openai API");
  P.$("[name=localModel]").value = "codex:y";
  P.save();
  await until(() => !P.$("#settings-said").hidden, "what the save says");
  assert.deepEqual(await left(), []);
  assert.match(P.$("#settings-said").textContent, /^Saved, but these models will not run as they areImplementer — codex:y cannot be used/);
  await H.api("settings", { cloudModel: "opus", localModel: "nothing-here", eventModel: "codex:x", visionModel: "haiku" });
  P.$("#settings").close();
  await P.open();
  assert.deepEqual(await left(), []);
});
