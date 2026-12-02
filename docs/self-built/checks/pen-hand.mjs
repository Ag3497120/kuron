// Check: define_screen takes a pen part (kind "pen", right after "drawing"), and a list row may hold an image part; the
// part properties say what a pen sends, that an image shows an SVG in braces, and that every pair of a where must match.
import assert from "node:assert/strict";
import { PEN_NAME_DESC, PEN_TEXT_DESC, WHERE_LIST_NEW } from "./texts.mjs";

const { HANDS, shapeProblems } = await import("../../lib/hands.js");
const ds = HANDS.find((h) => h.name === "define_screen");
const P = ds.input.properties.parts.items.properties;
const R = P.row.items.properties;
// `node pen-hand.mjs where` checks only the where descriptions (a job that has not reached the pen part yet).
if (process.argv[2] === "where") {
  for (const props of [P, R]) assert.ok(props.where.description.includes(WHERE_LIST_NEW), "where: every pair must match");
  console.log("pen-hand (where): ok");
  process.exit(0);
}
assert.equal(P.kind.enum[P.kind.enum.indexOf("drawing") + 1], "pen", "pen comes right after drawing");
assert.ok(R.kind.enum.includes("image"), "a row may hold an image");
assert.equal(R.kind.enum.at(-1), "image", "image is added at the end of the row kinds");
for (const props of [P, R]) {
  assert.equal(props.name.description, PEN_NAME_DESC);
  assert.equal(props.text.description, PEN_TEXT_DESC);
  assert.ok(props.where.description.includes(WHERE_LIST_NEW), "where: every pair must match");
}
assert.deepEqual(
  shapeProblems(ds.input, { name: "書く", device: "Mac", frame: "website", parts: [{ kind: "pen", name: "writing", label: "Write your surname" }, { kind: "button", text: "Save", intent: "save" }, { kind: "list", collection: "entries", where: { status: "new", project: "Work" }, row: [{ kind: "image", text: "{writing}" }] }] }),
  [],
);
console.log("pen-hand: ok");
