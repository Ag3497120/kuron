// Check: partBlocks names the function of a second part of the same family by adding 2 to the first name (the name
// is kept as it is, digits included), and the stray "// hmm" line is gone.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../../lib/delegate.js", import.meta.url), "utf8");
assert.ok(!src.split("\n").some((l) => l.trim() === "// hmm"), "no stray // hmm line");
const D = await import("../../lib/delegate.js");
const job = { files: [{ path: "src/a.mjs" }], parts: ["num.proportional-split{negative=floor-zero,allZero=reject,tie=first}@1", "num.proportional-split{negative=floor-zero,allZero=reject,tie=last}@1"] };
const b = D.partBlocks(job);
assert.deepEqual(b.parts.map((p) => p.fn), ["numProportionalSplit", "numProportionalSplit2"]);
assert.ok(b.parts[1].block.includes("function numProportionalSplit2(total, weights) {"));
console.log("parts-tidy: ok");
