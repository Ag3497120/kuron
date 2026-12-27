import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { stageOf } from "../web/stage-format.js";
import { replay } from "../lib/replay.js";

const page = `
  <label><input type="radio" name="kind" value="a">A</label>
  <label><input type="radio" name="kind" value="b" checked>B</label>
  <template data-each="rows" data-sort="id">
    <div><input type="number" name="amount" value="{qty}">
    <button data-intent="set">{id}</button><span>{qty}</span></div>
  </template>
  <output data-ok="{ready}" aria-busy="{busy}">{total}</output><b hidden="{busy}">{ready}</b>`;
const stage = {
  name: "Two rows", tz: "Asia/Tokyo", values: { page, total: 8, ready: true, busy: false }, collections: { rows: [{ id: "a", qty: 5 }, { id: "b", qty: 3 }] },
  screens: [{ name: "list", device: "test", frame: "desktop", parts: [{ kind: "page", value: "page" }] }],
  moves: { set: { ways: [
    { name: "change", if: "=num(inputs.amount) > 0", changes: [
      { op: "update", collection: "rows", id: "{item.id}", set: { qty: "=num(inputs.amount)", kind: "{inputs.kind}" } },
      { op: "each", collection: "rows", set: { share: '=row.qty / sum(collections.rows,"qty")' } },
    ], values: { total: '=sum(collections.rows,"qty")' }, reply: "{values.total}" },
    { name: "ignore", if: "=num(inputs.amount) <= 0", reply: "unchanged" },
  ] } },
};

// Exercise the built site's import graph, share reader, renderer, DOM events and host. No external calls.
test("a press in a shared page uses the selected row and local rule, and agrees with replay", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kuron-try-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const site = join(dir, "site");
  execFileSync(process.execPath, ["pages/build.mjs", site], { env: { ...process.env, KURON_TRY_API: "https://model.test" } });
  writeFileSync(join(dir, "package.json"), '{"type":"module"}');
  const html = readFileSync(join(site, "try/index.html"), "utf8");
  const { window } = new JSDOM(html, { url: "https://kuron.test/try/", runScripts: "outside-only", pretendToBeVisual: true });
  t.after(() => window.close());
  const { document, location, localStorage } = window;
  window.CSS = { escape: (s) => s };
  localStorage.setItem("kuron.try.agreed", "true");
  const requests = [];
  window.fetch = async (url) => {
    if (url === "https://model.test/api/try/me") return Response.json({ allowed: true, open: true, budget: true });
    if (url === "samples/index.json") return Response.json({ samples: [] });
    requests.push(url);
    return Response.json({ content: [{ type: "text", text: "model response" }] });
  };
  // The host uses browser globals. Keep its timer inside this disposable window.
  Object.assign(globalThis, { window, document, location, localStorage });
  t.after(() => { for (const name of ["window", "document", "location", "localStorage"]) delete globalThis[name] });
  t.mock.method(globalThis, "setInterval", () => 0);
  await import(pathToFileURL(join(site, "try/host.js")).href);
  for (const file of ["ui/parts.js", "web/face.js"]) window.eval(readFileSync(join(site, "try", file), "utf8"));
  const api = async (route, body) => {
    const r = await window.fetch("/api/app/" + route, body ? { method: "POST", body: JSON.stringify(body) } : {});
    const data = await r.json();
    assert.equal(r.status, 200, data.error);
    return data;
  };
  await api("share/open", { text: JSON.stringify(stageOf(stage, { by: "test" })) });
  const state = async () => (await api("state")).world;
  const root = document.createElement("main");
  document.body.append(root);
  const events = [];
  let result;
  const send = (event) => { events.push(structuredClone(event)); result = api("event", event); return result };
  const face = window.KuronFace.createFace({ root, T: (s) => s, onPress: send, onLive: send });
  async function render() {
    const world = await state();
    face.set({ ir: window.KuronFace.faceIR(world.data), state: world.view });
    return root.querySelector(".pg").shadowRoot;
  }
  const shadow = await render();
  assert.equal(shadow.querySelector("output").dataset.ok, "true");
  assert.equal(shadow.querySelector("output").getAttribute("aria-busy"), "false");
  assert.equal(shadow.querySelector("b").hidden, false);
  assert.equal(shadow.querySelector("b").textContent, "✓");
  const fields = [...shadow.querySelectorAll("input[name=amount]")];
  assert.deepEqual(fields.map((n) => n.value), ["5", "3"]);
  for (const [i, n] of fields.entries()) {
    n.value = i ? "7" : "11";
    n.dispatchEvent(new window.Event("input", { bubbles: true }));
  }
  shadow.querySelectorAll("button")[1].click();
  assert.equal(events[0].item.id, "b");
  assert.deepEqual(events[0].inputs, { kind: "b", amount: "7" });
  const first = await result;
  assert.deepEqual([first.fast.model, first.fast.way, first.turns, first.cost, first.text], ["rule", "change", 0, 0, "12"]);
  await new Promise((ok) => setImmediate(ok));
  const updated = await render();
  assert.equal(updated.querySelector("output").textContent, "12");
  assert.equal(updated.querySelector("input[name=amount]").value, "11", "editing other rows survives a press");
  updated.querySelector('input[value="a"]').click();
  updated.querySelector("button").click();
  assert.equal((await result).text, "18");
  assert.deepEqual(events[1].inputs, { kind: "a", amount: "11" });
  const final = (await state()).data;
  assert.deepEqual(final.collections, replay(stage, events).data.collections);
  assert.deepEqual(final.collections.rows.map((x) => x.qty), [11, 7]);
  assert.deepEqual(requests, []);
  const rejected = await api("event", { intent: "set", inputs: { amount: "0" } });
  assert.equal(rejected.text, "unchanged");
  assert.deepEqual(requests, []);
  const fallback = await api("event", { intent: "other" });
  assert.equal(fallback.text, "model response");
  assert.deepEqual(requests, ["https://model.test/api/try/messages"]);
});

test("the standalone preview keeps stages separate, resets only the active one and leaves model-only inputs intact", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kuron-preview-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const examples = ["warehouse", "elevator", "ledger"].map(n => join(process.cwd(), "docs/breadth/2026-12-16", n + ".kuron.json"));
  execFileSync(process.execPath, [join(process.cwd(), "tools/preview-moves.mjs"), ...examples], { cwd: dir });
  const html = readFileSync(join(dir, "web/dist/kuron-parts.html"), "utf8");
  const { window } = new JSDOM(html, { runScripts: "outside-only", pretendToBeVisual: true });
  t.after(() => window.close());
  window.CSS = { escape: (s) => s };
  window.structuredClone = structuredClone;
  const doc = window.document;
  assert.equal(doc.scripts.length, 1);
  const script = doc.scripts[0].textContent;
  const { createHash } = await import("node:crypto");
  assert.ok(html.includes("sha256-" + createHash("sha256").update(script).digest("base64")));
  window.eval(script);
  const page = () => doc.querySelector("#face .pg").shadowRoot;
  const tabs = doc.querySelectorAll("#tabs button");
  const click = async (button) => { button.click(); await new Promise(ok => setImmediate(ok)) };
  assert.equal(tabs.length, 3);
  const qty = () => page().querySelector('[data-intent="入荷"]').__item.qty;
  assert.equal(qty(), 120);
  await click(page().querySelector('[data-intent="入荷"]'));
  assert.equal(qty(), 220);
  await click(tabs[1]);
  assert.equal(page().querySelector(".run").dataset.on, "true");
  await click(doc.querySelector("#timers button"));
  assert.match(doc.getElementById("status").textContent, /run/);
  await click(tabs[2]);
  const text = "テスト";
  const field = page().querySelector("textarea");
  field.value = text;
  field.dispatchEvent(new window.Event("input", { bubbles: true }));
  await click(page().querySelector('[data-intent="取引の文章から仕訳する"]'));
  assert.match(doc.getElementById("status").textContent, /モデルの判断/);
  assert.equal(page().querySelector("textarea").value, text);
  await click(doc.getElementById("reset"));
  await click(tabs[0]);
  assert.equal(qty(), 220);
  await click(doc.getElementById("reset"));
  assert.equal(qty(), 120);
});
