// Check: when the person says IMPLEMENT, the app writes the stage the person approved into the folder's
// .kuron/stage/ (each page as its own HTML file, screens.json, data.json), replacing what an earlier IMPLEMENT
// wrote, and the designer is told where, in the same message.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { stagedImplement } from "./stage-app.mjs";

const r = await stagedImplement();
try {
  const dir = join(r.folder, ".kuron", "stage");
  assert.ok(existsSync(dir), ".kuron/stage/ exists after IMPLEMENT");
  const files = readdirSync(dir).sort();
  const pages = files.filter((f) => f.endsWith(".html"));
  assert.equal(pages.length, 1, "one page, one HTML file: " + files.join(", "));
  assert.equal(readFileSync(join(dir, pages[0]), "utf8"), '<style>.w{background:#f6f3ec;color:#1e1d1b}</style><div class="w"><h1>苗字の字</h1><button data-intent="残す">この字を残す</button></div>', "the page as written");
  const screens = JSON.parse(readFileSync(join(dir, "screens.json"), "utf8"));
  assert.equal(screens.screens[0].name, "書く");
  assert.deepEqual(screens.screens[0].parts, [{ kind: "page", value: "書くページ" }]);
  assert.equal(screens.pages["書くページ"], pages[0], "screens.json names the file of each page");
  const data = JSON.parse(readFileSync(join(dir, "data.json"), "utf8"));
  assert.deepEqual(data.collections.records.map(({ id, ...x }) => x), [{ 時期: "34歳", ひとこと: "二画目が長い" }], "a sample of each collection");
  assert.ok(!("書くページ" in (data.values ?? {})), "pages are not repeated among the values");
  // What the designer was told runs over several lines (the context line, then the message): all of it, up to the
  // hand's answer that the fake designer logs next.
  const from = r.log.indexOf("TOLD: "),
    to = r.log.indexOf("\nSTART: ", from);
  const told = from < 0 ? "" : r.log.slice(from, to < 0 ? undefined : to);
  for (const f of [".kuron/stage/" + pages[0], ".kuron/stage/screens.json", ".kuron/stage/data.json"]) assert.ok(told.includes(f), "the designer is told about " + f + ": " + told.slice(0, 400));
  console.log("stage-export: ok");
} finally {
  r.cleanup();
}
process.exit(0);
