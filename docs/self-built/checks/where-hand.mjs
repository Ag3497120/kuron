// Check (kuron#1): write_page and edit_page refuse a data-where that is not a JSON object (bad JSON, null, an array, a
// number, a string), with WHERE_FAIL followed by the attribute's raw text, and save nothing; an object with several
// pairs is fine, and so is a double-quoted attribute written with &quot;.
import assert from "node:assert/strict";
import { WHERE_FAIL } from "./texts.mjs";

const { HANDS } = await import("../../lib/hands.js");
const wp = HANDS.find((h) => h.name === "write_page");
const ed = HANDS.find((h) => h.name === "edit_page");
const world = () => ({ data: { values: {}, collections: {} }, told: 0, changed() { this.told++; } });
const said = (r) => r.content[0].text;
const tpl = (attr) => "<div><template data-each=\"tasks\" " + attr + "><p>{text}</p></template></div>";

let w = world();
let r = wp.run({ world: w }, { value: "p", html: tpl(`data-where='{"status":"new","project":"Work"}'`) });
assert.ok(!r.isError, said(r));
assert.equal(said(r), "page written");
r = wp.run({ world: w }, { value: "q", html: tpl(`data-where="{&quot;status&quot;:&quot;new&quot;}"`) });
assert.equal(said(r), "page written", "a double-quoted attribute with &quot; is a JSON object");
r = wp.run({ world: w }, { value: "e", html: tpl(`data-where='{}'`) });
assert.equal(said(r), "page written", "an empty object is fine");

for (const bad of [`{"status":"new"`, `null`, `[1]`, `3`, `"new"`, `status=new`]) {
  w = world();
  r = wp.run({ world: w }, { value: "p", html: tpl(`data-where='${bad}'`) });
  assert.ok(r.isError, "refused: " + bad);
  assert.equal(said(r), WHERE_FAIL + bad);
  assert.equal(w.data.values.p, undefined, "nothing saved");
  assert.equal(w.told, 0);
}

// `node where-hand.mjs write` checks write_page only (a job that has not reached edit_page yet).
if (process.argv[2] === "write") {
  console.log("where-hand (write_page): ok");
  process.exit(0);
}
w = world();
w.data.values.p = tpl(`data-where='{"status":"new"}'`);
r = ed.run({ world: w }, { value: "p", edits: [{ old: `{"status":"new"}`, new: `{"status":` }] });
assert.ok(r.isError);
assert.equal(said(r), WHERE_FAIL + `{"status":`);
assert.equal(w.data.values.p, tpl(`data-where='{"status":"new"}'`), "edit_page saves nothing");
assert.equal(w.told, 0);
r = ed.run({ world: w }, { value: "p", edits: [{ old: `{"status":"new"}`, new: `{"status":"new","project":"Home"}` }] });
assert.equal(said(r), "page edited (1 edits)");
console.log("where-hand: ok");
