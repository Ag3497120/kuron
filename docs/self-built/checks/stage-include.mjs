// Check: the designer can change a page by pieces through the app (edit_page reaches the world), and when the person
// says IMPLEMENT, each page file in .kuron/stage/ is the page as the person saw it: every empty element with
// data-include="name" is replaced by that value's text. A value only included by pages gets no file of its own and is
// not repeated among data.json's values.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { stagedImplement } from "./stage-app.mjs";

const r = await stagedImplement("./fake-claude-include.mjs");
try {
  const line = (k) => (r.log.split("\n").find((l) => l.startsWith(k + ": ")) ?? "").slice(k.length + 2);
  assert.equal(line("WRITE1"), "page written; data-include names no page yet: 共通", "write_page names an include that holds no page yet");
  assert.equal(line("WRITE2"), "page written");
  assert.equal(line("EDIT"), "page edited (1 edits)", "edit_page reaches the world through the app");
  const dir = join(r.folder, ".kuron", "stage");
  const pages = readdirSync(dir).filter((f) => f.endsWith(".html"));
  assert.deepEqual(pages, ["page-書くページ.html"], "one page on a screen, one file; the shared value gets none");
  assert.equal(readFileSync(join(dir, pages[0]), "utf8"), '<style>.w{background:#f6f3ec;color:#1e1d1b}</style><div class="w"><h1>苗字の字</h1><button data-intent="残す">この字を残す（{count}）</button></div>', "the include replaced by the shared value, the edit applied");
  const data = JSON.parse(readFileSync(join(dir, "data.json"), "utf8"));
  assert.ok(!("共通" in data.values), "the included value is not repeated among the values: " + JSON.stringify(data.values));
  assert.equal(data.values.count, 3, "other values are still written");
  console.log("stage-include: ok");
} finally {
  r.cleanup();
}
process.exit(0);
