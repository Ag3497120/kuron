// Check: the job limits gain revisions: 4 (a job is revised three times at most); every other limit stays.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../../lib/delegate.js", import.meta.url), "utf8");
const lines = src.split("\n").filter((l) => l.startsWith("const LIMIT = "));
assert.equal(lines.length, 1, "one line starts with const LIMIT = ");
assert.equal(lines[0], "const LIMIT = { files: 6, fileBytes: 200_000, wholeFile: 12_000, region: 16_000, context: 12, contextBytes: 40_000, spec: 12_000, goal: 300, attempts: 6, tail: 4_000, revisions: 4 };");
await import("../../lib/delegate.js");
console.log("limit: ok");
