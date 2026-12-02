// Check: an empty "Implement this" is sent in the page's language (the server's own default for it is Japanese), so a
// person who writes in English keeps getting English from the designer: app/app.js sends KuronI18n.text of the server's
// default text when the box is empty, and the words table has its English.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../../" + p, import.meta.url), "utf8");
const js = read("app/app.js");
const DEFAULT = "今の舞台の内容で実装して";
assert.ok(read("lib/app/server.js").includes('"' + DEFAULT + '"'), "the server's default for an empty implement is " + DEFAULT);
assert.ok(js.includes('const said = !t.trim() && implement && window.KuronI18n ? window.KuronI18n.text("' + DEFAULT + '") : t;'), "app.js says an empty implement in the page's language (const said = …)");
assert.ok(js.includes('await api("/api/app/send", { text: said, implement });'), "app.js sends said");
assert.ok(!js.includes('await api("/api/app/send", { text: t, implement });'), "app.js no longer sends the box's text as it is");
const window = {};
new Function("window", read("app/i18n-table.js"))(window);
assert.equal(window.KuronI18nTable.exact[DEFAULT], "Implement what is on the stage now", "the table has the English of " + DEFAULT);
console.log("i18n-implement: ok");
