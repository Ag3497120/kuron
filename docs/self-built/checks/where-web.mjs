// Check (kuron#1): the browser version's write_page (web/kuron.js) tells its model that every pair of a data-where
// must match, and no longer shows only the one-key form; the rest of the file is untouched (one line changes).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WHERE_NEW, WHERE_OLD } from "./texts.mjs";

const web = readFileSync(new URL("../../web/kuron.js", import.meta.url), "utf8");
const esc = (s) => s.replace(/"/g, '\\"');
assert.ok(web.includes(esc(WHERE_NEW)), "web/kuron.js says every pair must match");
assert.ok(!web.includes(esc(WHERE_OLD)), "web/kuron.js no longer shows the one-key form alone");
assert.equal(web.split("\n").filter((l) => l.includes(esc(WHERE_NEW))).length, 1, "on one line");
console.log("where-web: ok");
