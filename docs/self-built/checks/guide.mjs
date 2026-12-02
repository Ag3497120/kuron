// Check: the family guide (lib/modules/guide.js) asks for what a reader cannot guess (exact strings, order, counting
// base, signs) in gives and in each option's is; nothing else in the guide changes.
//   node guide.mjs [n]   expect only the first n of the changes (both by default)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GUIDE } from "./texts.mjs";

const n = process.argv[2] ? +process.argv[2] : GUIDE.length;
const { familyGuide } = await import("../../lib/modules/guide.js");
for (const [file, now] of [
  ["snap-guide.txt", familyGuide()],
  ["snap-guide-recipes.txt", familyGuide({ recipes: true })],
]) {
  let want = readFileSync(new URL("./" + file, import.meta.url), "utf8");
  for (const [was, next] of GUIDE.slice(0, n)) {
    assert.equal(want.split(was).length, 2, "the old text appears once in " + file + ": " + was.slice(0, 40));
    want = want.replace(was, next);
  }
  assert.equal(now, want);
}
console.log("guide: ok (" + n + " of " + GUIDE.length + " changes)");
