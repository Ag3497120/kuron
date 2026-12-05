// Check: the desktop app's page loads ui/parts.js, which draws the faces the designer writes itself (a page of its own
// HTML and CSS, a stage). Without it a page part shows nothing in kuron for Mac, while the dev UI and the browser
// version draw it (12-02). The server hands out /ui/parts.js, and the app's page asks for it before /web/face.js.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("../../", import.meta.url);
const html = readFileSync(new URL("app/index.html", root), "utf8");
const tags = [...html.matchAll(/<script[^>]*src="([^"]+)"[^>]*><\/script>/g)].map((m) => m[1]);
// 12-05 night: the page names its files relative to itself (so it also runs under /kuron/try/); from "/" they are the same files
assert.ok(tags.includes("ui/parts.js"), "app/index.html loads ui/parts.js");
assert.ok(tags.indexOf("ui/parts.js") < tags.indexOf("web/face.js"), "ui/parts.js comes before web/face.js");
assert.equal(tags.filter((t) => t === "ui/parts.js").length, 1, "only once");

const appDir = mkdtempSync(join(tmpdir(), "kuron-check-app-"));
process.env.KURON_APP_DIR = appDir;
const { serveApp } = await import("../../lib/app/server.js");
const app = await serveApp({ port: 0 });
try {
  // The app reads the parts catalog right after it starts (about 5 s); this check runs in the same process.
  await new Promise((r) => setTimeout(r, 8000));
  const base = "http://127.0.0.1:" + app.port;
  const r = await fetch(base + "/ui/parts.js");
  assert.equal(r.status, 200, "GET /ui/parts.js");
  assert.match(r.headers.get("content-type") ?? "", /javascript/);
  assert.equal(await r.text(), readFileSync(new URL("ui/parts.js", root), "utf8"));
  // Other files of ui/ are not handed out: without the key the app answers 401, with it 404 (unknown path).
  assert.notEqual((await fetch(base + "/ui/index.html")).status, 200, "only parts.js of ui/ is handed out");
  assert.equal((await fetch(base + "/ui/index.html", { headers: { "x-kuron-token": app.token } })).status, 404, "only parts.js of ui/ is handed out (with the key)");
  assert.equal((await fetch(base + "/web/face.js")).status, 200, "face.js still");
  console.log("app-parts: ok");
} finally {
  app.close();
  rmSync(appDir, { recursive: true, force: true });
}
process.exit(0);
