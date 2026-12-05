// Check (kuron for Mac): the model that plays the stage's presses can be chosen among the Claude models and the
// local models on this Mac. Settings › the event model field offers suggestions (a datalist) holding claude-haiku-5-5
// and every local model the host lists (/api/app/models, from Ollama), while it stays free text and keeps the saved
// value (claude-haiku-5-5 by default, so nothing changes unless the person picks another). Drawn by the Mac app's own
// page in Chrome against the Mac host in this process. No model is called.
import assert from "node:assert/strict";
import { chrome } from "./chrome.mjs";
import { macHost, until, world } from "./mac-setup.mjs";

const H = await macHost(world());
const c = await chrome();
try {
  await c.open(H.host.url);
  await until(() => c.evaluate(`!!document.getElementById("settings-form")`), 20000, "the settings form");
  const local = await c.evaluate(`fetch("/api/app/models?token=" + new URLSearchParams(location.search).get("token"), { headers: { "x-kuron-token": new URLSearchParams(location.search).get("token") } }).then((r) => r.json()).then((j) => j.local)`);
  await until(() => c.evaluate(`!document.getElementById("panes").hidden`), 20000, "the opened folder");
  await c.evaluate(`(document.getElementById("settings-btn").click(), true)`);
  const got = await until(async () => {
    const v = await c.evaluate(`(() => { const i = document.getElementById("settings-form").eventModel; const l = i && i.list; return l && l.options.length ? { list: i.getAttribute("list"), value: i.value, type: i.tagName + "/" + i.type, options: [...l.options].map((o) => o.value) } : null; })()`);
    return v;
  }, 10000, "suggestions on the event model field");
  assert.equal(got.type, "INPUT/text", "the field stays free text: " + JSON.stringify(got));
  assert.equal(got.value, "claude-haiku-5-5", "the saved value shows, Haiku 5.5 by default");
  assert.ok(got.options.includes("claude-haiku-5-5"), "Haiku 5.5 is offered: " + JSON.stringify(got.options));
  for (const m of local) assert.ok(got.options.includes(m), "every local model is offered (" + m + "): " + JSON.stringify(got.options));
  console.log("mac-event-model: ok (" + got.options.length + " suggestions, " + local.length + " local)");
} finally {
  c.close();
  H.close();
  H.remove();
}
process.exit(0);
