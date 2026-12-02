// Check: the desktop app starts reading the parts catalog once it listens, so the designer's first part search does
// not wait for it. Each round runs in a fresh process; a round in which the factory changed the catalog (the ledger
// moved) proves nothing and runs again.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ledger = fileURLToPath(new URL("../../lib/modules/catalog/ledger.json", import.meta.url));
if (process.argv[2] === "round") {
  const app = mkdtempSync(join(tmpdir(), "kuron-check-app-"));
  process.env.KURON_APP_DIR = app;
  const before = statSync(ledger).mtimeMs;
  const { serveApp } = await import("../../lib/app/server.js");
  // The search the designer's parts_search makes: it needs the catalog and the catalog's search index.
  const { searchText } = await import("../../lib/modules/tools.js");
  const s = await serveApp({ port: 0 });
  await new Promise((r) => setTimeout(r, 12000));
  const t = Date.now();
  const found = searchText("proportional allocation largest remainder", { limit: 3 });
  const ms = Date.now() - t;
  if (!/num\.proportional-split@1/.test(found)) throw Error("the search no longer finds num.proportional-split@1");
  s.close();
  rmSync(app, { recursive: true, force: true });
  console.log(JSON.stringify({ ms, moved: statSync(ledger).mtimeMs !== before }));
  process.exit(0);
}
for (let round = 1; round <= 3; round++) {
  const r = spawnSync(process.execPath, ["--max-old-space-size=12288", fileURLToPath(import.meta.url), "round"], { encoding: "utf8", maxBuffer: 1 << 24 });
  let got;
  try {
    got = JSON.parse((r.stdout || "").trim().split("\n").pop());
  } catch {
    assert.fail("round " + round + " ended without a result: " + ((r.stderr || "") + (r.stdout || "")).slice(-800));
  }
  if (got.ms < 1500) {
    console.log("warm-app: ok (" + got.ms + " ms)");
    process.exit(0);
  }
  if (!got.moved) assert.fail("the first part search 12 s after the app started took " + got.ms + " ms: the app does not read the catalog and build its search index when it starts");
  console.log("round " + round + ": the factory changed the catalog meanwhile (" + got.ms + " ms); again");
}
assert.fail("the catalog kept changing during three rounds");
