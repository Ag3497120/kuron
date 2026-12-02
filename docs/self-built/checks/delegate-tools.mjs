// Check: delegate_start and delegate_update (the MCP tools in lib/delegate.js) say the new words and take tests;
// every other tool reads exactly as before.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shape, TESTS_SCHEMA } from "./lib.mjs";
import { DELEGATE_START, DELEGATE_UPDATE } from "./texts.mjs";

const D = await import("../../lib/delegate.js");
const want = JSON.parse(readFileSync(new URL("./snap-delegate-tools.json", import.meta.url), "utf8"));
const start = want.find((t) => t.name === "delegate_start");
start.description = DELEGATE_START;
start.input.properties.tests = TESTS_SCHEMA;
const update = want.find((t) => t.name === "delegate_update");
update.description = DELEGATE_UPDATE;
update.input.properties.tests = TESTS_SCHEMA;
assert.deepEqual(shape(D.DELEGATE_TOOLS), want);
assert.deepEqual(D.DELEGATE_TOOLS.find((t) => t.name === "delegate_start").input.required, ["repo", "goal", "spec", "files", "check"]);
console.log("delegate-tools: ok");
