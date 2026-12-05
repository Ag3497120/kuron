// Check (kuron for Mac): when kuron's own code changes after the host started, the page says the app must be started
// again (a mark in the top bar), and pressing 編集 on a host that does not serve the edit mode says the same instead
// of a puzzling error. The file's time is put back afterwards. No model is called.
import assert from "node:assert/strict";
import { statSync, utimesSync } from "node:fs";
import { chrome } from "./chrome.mjs";
import { macHost, until, world } from "./mac-setup.mjs";

const H = await macHost(world({ values: { pg: "<p>x</p>" }, screens: [{ name: "A", device: "端末", frame: "website", parts: [{ kind: "page", value: "pg" }] }] }));
const file = new URL("../../lib/world.js", import.meta.url).pathname, was = statSync(file);
const c = await chrome();
try {
  const state = async () => (await fetch("http://127.0.0.1:" + H.host.port + "/api/app/state", { headers: { "x-kuron-token": H.host.token } })).json();
  assert.equal((await state()).stale, false, "fresh host");
  await c.open(H.host.url);
  await until(() => c.evaluate(`!!document.getElementById("stale")`), 15000, "the page");
  assert.ok(await c.evaluate(`document.getElementById("stale").hidden`), "no mark while the host is fresh");
  utimesSync(file, was.atime, new Date(Date.now() + 2000));
  assert.equal((await state()).stale, true, "the host knows its code changed");
  await c.evaluate(`location.reload()`);
  await until(() => c.evaluate(`!!document.getElementById("stale") && !document.getElementById("stale").hidden`), 15000, "the mark in the top bar");
  // a host that does not serve the edit mode's scripts: the page tells to start the app again
  await c.evaluate(`(() => { window.KuronEdit = undefined; document.getElementById("edit-btn").disabled = false; document.getElementById("edit-btn").click(); return true })()`);
  const said = await until(() => c.evaluate(`(() => { const t = document.getElementById("toast"); return t && !t.hidden && t.textContent })()`), 5000, "the toast");
  assert.match(said, /⌘Q で終了してから、もう一度起動/, said);
  console.log("mac-stale: ok");
} finally {
  utimesSync(file, was.atime, was.mtime);
  c.close();
  H.close();
  H.remove();
}
process.exit(0);
