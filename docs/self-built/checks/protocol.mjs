// Check: what the local model is told comes word for word from protocol.txt.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const D = await import("../../lib/delegate.js");
assert.equal(D.protocol, readFileSync(new URL("./protocol.txt", import.meta.url), "utf8").trimEnd());
console.log("protocol: ok");
