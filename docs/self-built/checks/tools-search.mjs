// Check: parts_search in lib/modules/tools.js (the MCP server for any client) says the new words; every other parts
// tool reads exactly as before.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shape } from "./lib.mjs";
import { TOOL_PARTS_SEARCH } from "./texts.mjs";

const { TOOLS } = await import("../../lib/modules/tools.js");
const want = JSON.parse(readFileSync(new URL("./snap-tools.json", import.meta.url), "utf8"));
want.find((t) => t.name === "parts_search").description = TOOL_PARTS_SEARCH;
assert.deepEqual(shape(TOOLS.filter((t) => !t.name.startsWith("delegate_"))), want);
console.log("tools-search: ok");
