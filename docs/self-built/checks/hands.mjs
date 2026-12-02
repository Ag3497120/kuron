// Check: the chat hands parts_search, delegate_start and delegate_update (lib/hands.js) say the new words, the two
// delegate hands take tests, write_page tells about data-include and edit_page, edit_page comes right after it, and
// every other hand reads exactly as before.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shape, TESTS_SCHEMA } from "./lib.mjs";
import { HAND_PARTS_SEARCH, HAND_DELEGATE_START, HAND_DELEGATE_UPDATE, WRITE_PAGE_MORE, EDIT_PAGE, EDIT_PAGE_INPUT, WHERE_OLD, WHERE_NEW, PEN_NAME_DESC, PEN_TEXT_DESC, SVG_MORE, WHERE_LIST_OLD, WHERE_LIST_NEW } from "./texts.mjs";

const { HANDS, shapeProblems } = await import("../../lib/hands.js");
const want = JSON.parse(readFileSync(new URL("./snap-hands.json", import.meta.url), "utf8"));
want.find((h) => h.name === "parts_search").description = HAND_PARTS_SEARCH;
const start = want.find((h) => h.name === "delegate_start");
start.description = HAND_DELEGATE_START;
start.input.properties.tests = TESTS_SCHEMA;
const update = want.find((h) => h.name === "delegate_update");
update.description = HAND_DELEGATE_UPDATE;
update.input.properties.tests = TESTS_SCHEMA;
// 12-02 evening: write_page tells about data-include and edit_page, and edit_page follows it, with its roles.
const wp = want.find((h) => h.name === "write_page");
wp.description += WRITE_PAGE_MORE;
// 12-02 night (kuron#1): every pair of a data-where must match.
assert.ok(wp.description.includes(WHERE_OLD));
wp.description = wp.description.replace(WHERE_OLD, WHERE_NEW);
// 12-02 night: write_page tells about data-svg; define_screen has a pen part, an image in list rows, and a list's where
// takes every pair. The part properties are shared by every hand that takes parts.
wp.description = wp.description.replace(WHERE_NEW, WHERE_NEW + SVG_MORE);
const fix = (props, rowKinds) => {
  if (props.kind.enum.includes("drawing") && !props.kind.enum.includes("pen")) props.kind.enum.splice(props.kind.enum.indexOf("drawing") + 1, 0, "pen");
  if (rowKinds && !props.kind.enum.includes("image")) props.kind.enum.push("image");
  props.name.description = PEN_NAME_DESC;
  props.text.description = PEN_TEXT_DESC;
  props.where.description = props.where.description.replace(WHERE_LIST_OLD, WHERE_LIST_NEW);
};
const walk = (o) => {
  if (!o || typeof o !== "object") return;
  if (o.properties && o.properties.kind && o.properties.kind.enum && o.properties.where) fix(o.properties, !o.properties.row);
  for (const v of Object.values(o)) walk(v);
};
for (const h of want) walk(h.input);
want.splice(want.indexOf(wp) + 1, 0, { name: "edit_page", roles: wp.roles, description: EDIT_PAGE, input: EDIT_PAGE_INPUT });
assert.deepEqual(shape(HANDS), want);
const ds = HANDS.find((h) => h.name === "delegate_start");
assert.deepEqual(shapeProblems(ds.input, { goal: "g", spec: "s", files: [{ path: "a" }], check: "c", tests: [{ path: "t.js" }] }), ["input.tests[0].content is missing"]);
console.log("hands: ok");
