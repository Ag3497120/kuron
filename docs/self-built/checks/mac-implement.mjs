// Check (kuron for Mac): "Implement" is not beside 送る any more. It sits in the top bar and asks first: やめる sends
// nothing, 実装を始める sends the IMPLEMENT message with the words added in the dialog. Enter in the request box only
// sends a message. Against the Mac host in this process, in Chrome; claude is a stand-in. No model is called.
import assert from "node:assert/strict";
import { chrome } from "./chrome.mjs";
import { macHost, sleep, until, world } from "./mac-setup.mjs";

const H = await macHost(world({ values: { pg: "<p>x</p>" }, screens: [{ name: "A", device: "端末", frame: "website", parts: [{ kind: "page", value: "pg" }] }] }), { FAKE_MS: "150" });
const c = await chrome({ size: "1600,1000" });
const chats = () => H.calls().filter((x) => x.role === "chat");
try {
  await c.open(H.host.url);
  await until(() => c.evaluate(`!!document.getElementById("implement")`), 15000, "the page");
  assert.ok(await c.evaluate(`!document.querySelector("#composer #implement") && !!document.querySelector("#top #implement")`), "Implement is in the top bar, not in the request box's row");
  assert.ok(await c.evaluate(`document.querySelector("#composer .composer-row").textContent.includes("送る")`), "送る stays by the request box");
  // the dialog: やめる sends nothing
  await c.evaluate(`document.getElementById("ask").value = "画面から先に"; document.getElementById("implement").click(); true`);
  await until(() => c.evaluate(`document.getElementById("implement-dlg").open`), 3000, "the dialog");
  assert.equal(await c.evaluate(`document.getElementById("implement-note").value`), "画面から先に", "what was typed comes along into the dialog");
  await c.evaluate(`document.getElementById("implement-cancel").click(); true`);
  await sleep(800);
  assert.ok(await c.evaluate(`!document.getElementById("implement-dlg").open`), "the dialog closed");
  assert.equal(chats().length, 0, "やめる sent nothing");
  // 実装を始める sends IMPLEMENT with the words
  await c.evaluate(`document.getElementById("implement").click(); true`);
  await until(() => c.evaluate(`document.getElementById("implement-dlg").open`), 3000, "the dialog again");
  await c.evaluate(`document.getElementById("implement-note").value = "まず受付の画面"; document.getElementById("implement-go").click(); true`);
  const sent = await until(() => chats()[0], 10000, "the implement message");
  assert.match(sent.input, /IMPLEMENT まず受付の画面/, "the IMPLEMENT message with the dialog's words: " + sent.input.slice(0, 200));
  // Enter in the request box sends a message, never IMPLEMENT
  await until(() => c.evaluate(`!document.getElementById("send").disabled`), 10000, "the turn done");
  await c.evaluate(`(() => { const a = document.getElementById("ask"); a.value = "ふつうの発言"; a.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return true })()`);
  const plain = await until(() => chats()[1], 10000, "the plain message");
  assert.ok(!/IMPLEMENT/.test(plain.input) && /ふつうの発言/.test(plain.input), "Enter sends a plain message");
  assert.deepEqual(c.errors.filter((x) => !/favicon/.test(x)), [], "no errors in the page");
  console.log("mac-implement: ok");
} finally {
  c.close();
  H.close();
  H.remove();
}
process.exit(0);
