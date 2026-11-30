import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const temp = (t, name) => {
  const d = mkdtempSync(join(tmpdir(), "kuron-" + name + "-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
};

test("image tokens follow Claude's 28-pixel patches and the high-resolution tier's limits", async () => {
  const { visualTokens } = await import("../lib/app/vision.js");
  // The worked examples in Anthropic's vision guide (high-resolution tier).
  assert.equal(visualTokens(200, 200), 64);
  assert.equal(visualTokens(1000, 1000), 1296);
  assert.equal(visualTokens(1092, 1092), 1521);
  assert.equal(visualTokens(1920, 1080), 2691);
  assert.equal(visualTokens(2000, 1500), 3888);
  assert.equal(visualTokens(3840, 2160), 4784);
});

// A small uncompressed bitmap, as sips writes it, with one grey level everywhere or in one corner.
function bmp(w, h, fill, corner = null) {
  const row = Math.floor((24 * w + 31) / 32) * 4,
    buf = Buffer.alloc(54 + row * h);
  buf.write("BM");
  buf.writeUInt32LE(54, 10);
  buf.writeInt32LE(w, 18);
  buf.writeInt32LE(h, 22);
  buf.writeUInt16LE(24, 28);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = corner && x < w / 4 && y < h / 4 ? corner : fill;
      buf.fill(v, 54 + y * row + x * 3, 54 + y * row + x * 3 + 3);
    }
  return buf;
}

test("an unchanged frame never counts as new, a changed one does, and the routing decides what the cloud may see", async (t) => {
  const { bmpGray, changeScore, Vision } = await import("../lib/app/vision.js");
  const a = bmpGray(bmp(32, 18, 100)),
    b = bmpGray(bmp(32, 18, 100)),
    c = bmpGray(bmp(32, 18, 100, 250));
  assert.equal(changeScore(a, b), 0);
  assert.ok(changeScore(a, c) > 0.02, "a corner that changed is seen");
  const dir = temp(t, "vision");
  mkdirSync(join(dir, "keyframes"), { recursive: true });
  const v = new Vision({ dir });
  v.size = { w: 1280, h: 720 };
  for (let i = 0; i < 3; i++) {
    const p = join(dir, "keyframes", "k" + i + ".jpg");
    writeFileSync(p, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    v.keyframes.push({ name: "k" + i, at: Date.now(), path: p, caption: "コマ " + i });
  }
  v.cfg.mode = "local-only";
  assert.match(v.forCloud(2).refused, /この Mac の中だけ/);
  v.cfg.mode = "local-text";
  const words = v.forCloud(2);
  assert.match(words.text, /コマ 2/);
  assert.equal(v.sent.images, 0, "no picture leaves in the words-only mode");
  v.cfg.mode = "changes";
  const pics = v.forCloud(2);
  assert.equal(pics.images.length, 2);
  assert.equal(pics.tokens, 2 * 1196, "each 1280×720 picture counts 46×26 patches");
});

// Waits on the app's own event stream until a test passes, so nothing depends on a guessed delay.
async function until(url, check, ms = 20000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
  const reader = r.body.getReader(),
    dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw Error("event stream ended");
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const line = buf.slice(0, i).replace(/^data: /, "");
      buf = buf.slice(i + 2);
      const e = JSON.parse(line);
      if (check(e)) {
        reader.cancel();
        return e;
      }
    }
  }
}

test("the desktop host: a conversation turn plays a scene through the hands, parts compute it, and decisions switch without the cloud", async (t) => {
  process.env.KURON_APP_DIR = temp(t, "app");
  process.env.KURON_DELEGATE_DIR = temp(t, "jobs");
  process.env.KURON_CLAUDE = join(here, "fixtures", "fake-claude.mjs");
  process.env.FAKE_NO_JOB = "1";
  const repo = temp(t, "repo");
  const { serveApp } = await import("../lib/app/server.js");
  const app = await serveApp({ port: 0, folder: repo });
  t.after(() => app.close());
  const base = "http://127.0.0.1:" + app.port;
  const call = async (path, body) => {
    const r = await fetch(base + path, { method: body ? "POST" : "GET", headers: { "x-kuron-token": app.token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json() };
  };
  assert.equal((await fetch(base + "/api/app/state")).status, 401, "nothing answers without the window's key");
  // fetch will not send another Host header, so a raw request stands in for a page reached under another name.
  const { request } = await import("node:http");
  const foreign = await new Promise((ok) => request({ host: "127.0.0.1", port: app.port, path: "/", headers: { host: "evil.example" } }, (r) => (r.resume(), ok(r.statusCode))).end());
  assert.equal(foreign, 403, "a page from elsewhere cannot reach the host");
  const s0 = (await call("/api/app/state")).json;
  assert.equal(s0.folder.path.endsWith(repo.split("/").pop()), true);
  assert.equal(s0.conversation.messages.length, 0);

  const done = until(base + "/api/app/events?token=" + app.token, (e) => e.type === "chat-done");
  assert.equal((await call("/api/app/send", { text: "注意の 1 行を見せて" })).status, 200);
  const finished = await done;
  assert.match(finished.message.text, /舞台に出しました/);
  assert.equal(finished.usage.out, 80);
  // Claude Code's own price figure and the model that answered are kept with the turn.
  assert.equal(finished.usage.cost, 0.0123);

  const s1 = (await call("/api/app/state")).json;
  assert.equal(s1.scene.views.length, 13);
  const computed = s1.scene.views.find((v) => v.title === "部品で計算");
  assert.equal(computed.computed, true);
  assert.deepEqual(computed.data, [["5", "通知"]], "page 9 of 5 rows in pages of 2 is clamped to the last page");
  assert.equal(s1.scene.views.find((v) => v.title === "待ち時間").data, 800);
  assert.equal(s1.conversation.messages.at(-1).tools[0].name, "show_scene");

  // A decision switched on the stage: the scene is recomputed here, and no turn of the cloud model runs.
  const axes = (await call("/api/app/parts/axes?ref=" + encodeURIComponent("list.page{base=one,outside=clamp}@1"))).json;
  assert.ok(axes.axes.find((a) => a.name === "outside").options.some((o) => o.name === "reject"));
  const changed = (await call("/api/app/scene/option", { ref: axes.ref, axis: "outside", option: "reject" })).json;
  assert.match(changed.ref, /outside=reject/);
  const s2 = (await call("/api/app/state")).json;
  assert.deepEqual(s2.scene.views.find((v) => v.title === "部品で計算").data, [], "out of range now answers an empty page");
  assert.equal(s2.conversation.usage.turns, 1);

  // The next turn resumes the same Claude session.
  const again = until(base + "/api/app/events?token=" + app.token, (e) => e.type === "chat-done");
  await call("/api/app/send", { text: "もう一度" });
  await again;
  const s3 = (await call("/api/app/state")).json;
  assert.equal(s3.conversation.usage.turns, 2);
  assert.equal(s3.conversations.length, 1);

  // Checks are added by the person through the window, never by a hand of the model.
  assert.equal((await call("/api/app/checks", { name: "unit", run: "node --test", timeout: 60 })).json.checks.unit.run, "node --test");
});
