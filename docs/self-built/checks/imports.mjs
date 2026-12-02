// Check: lib/delegate.js imports the catalog and the named-part lookup next to its other imports, and still loads.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../../lib/delegate.js", import.meta.url), "utf8").split("\n");
for (const line of ['import { catalog } from "./modules/catalog.js";', 'import { named } from "./modules/practice.js";', 'import { specialize } from "./modules/families.js";']) {
  assert.equal(src.filter((l) => l === line).length, 1, "exactly one line reads " + line);
}
const firstOther = src.findIndex((l) => l.trim() && !l.startsWith("//") && !l.startsWith("import "));
assert.ok(src.findIndex((l) => l.startsWith('import { specialize }')) < firstOther, "the imports come before the code");
const D = await import("../../lib/delegate.js");
assert.equal(typeof D.createJob, "function");
console.log("imports: ok");
