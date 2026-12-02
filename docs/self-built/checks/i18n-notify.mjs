// Check: the Mac notifications that kuron for Mac sends about jobs come in the page's language: app/app.js passes each
// notification's text through KuronI18n.text (when the translator is there) before it leaves the page.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const js = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
assert.ok(js.includes("const say = (s) => (window.KuronI18n ? window.KuronI18n.text(s) : s);"), "app.js defines say(s) with KuronI18n.text");
for (const s of ["実装の単位がクラウドの判断を待っています", "実装の単位が確かめに通りました"]) {
  assert.ok(js.includes('body: say("' + s + '")'), "the notification " + s + " goes through say(…)");
  assert.ok(!js.includes('body: "' + s + '"'), "the notification " + s + " is no longer sent as it is");
}
console.log("i18n-notify: ok");
