// Check: the chat hands parts_search, delegate_start and delegate_update (lib/hands.js) say the new words, the two
// delegate hands take tests, and every other hand reads exactly as before.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shape, TESTS_SCHEMA } from "./lib.mjs";
import { HAND_PARTS_SEARCH, HAND_DELEGATE_START, HAND_DELEGATE_UPDATE } from "./texts.mjs";

const { HANDS, shapeProblems } = await import("../../lib/hands.js");
const want = JSON.parse(readFileSync(new URL("./snap-hands.json", import.meta.url), "utf8"));
want.find((h) => h.name === "parts_search").description = HAND_PARTS_SEARCH;
const start = want.find((h) => h.name === "delegate_start");
start.description = HAND_DELEGATE_START;
start.input.properties.tests = TESTS_SCHEMA;
const update = want.find((h) => h.name === "delegate_update");
update.description = HAND_DELEGATE_UPDATE;
update.input.properties.tests = TESTS_SCHEMA;
assert.deepEqual(shape(HANDS), want);
const ds = HANDS.find((h) => h.name === "delegate_start");
assert.deepEqual(shapeProblems(ds.input, { goal: "g", spec: "s", files: [{ path: "a" }], check: "c", tests: [{ path: "t.js" }] }), ["input.tests[0].content is missing"]);
console.log("hands: ok");
