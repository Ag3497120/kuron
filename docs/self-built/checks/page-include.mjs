// Check: a page part (ui/parts.js) replaces each element with data-include="name" by the page held in that value,
// before the values in braces are filled: a style written once applies inside every page that includes it, an
// included page may include another (up to four levels), a name that holds nothing leaves nothing behind and no error,
// and a page without includes shows exactly as before. Drawn by kuron's own face (web/face.js) in Chrome.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chrome } from "./chrome.mjs";

const K = fileURLToPath(new URL("../../", import.meta.url));
const values = {
  shared: '<style>.x{color:rgb(1, 2, 3)}</style><div data-include="bar"></div>',
  bar: '<nav class="bar">{title}</nav><div data-include="deep1"></div>',
  deep1: '<div data-include="deep2"></div>',
  deep2: '<div data-include="deep3"></div>',
  deep3: '<b class="deep">too deep</b>',
  title: "苗字の字",
  who: "kuron",
  pageA: '<div data-include="shared"></div><p class="x">hello {who}</p><div data-include="nothing"></div>',
  pageB: '<style>.y{color:rgb(4, 5, 6)}</style><p class="y">plain {who}</p>',
};
const world = {
  data: {
    name: "include",
    screens: [
      { name: "A", device: "iPad", frame: "website", parts: [{ kind: "page", value: "pageA" }] },
      { name: "B", device: "iPad", frame: "website", parts: [{ kind: "page", value: "pageB" }] },
    ],
    values,
    collections: {},
  },
  view: { ...values },
};
const dir = mkdtempSync(join(tmpdir(), "kuron-check-include-"));
// The face shows one screen of a device at a time: one file per screen.
const pageFor = (screen) => {
  const file = join(dir, screen + ".html");
  const w = { ...world, data: { ...world.data, screens: world.data.screens.filter((s) => s.name === screen) } };
  writeFileSync(
    file,
    `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="file://${K}web/face.css"><div id="root"></div>
<script src="file://${K}ui/parts.js"></script><script src="file://${K}web/face.js"></script>
<script>
const world = ${JSON.stringify(w).replace(/</g, "\\u003c")};
const { createFace, faceIR } = window.KuronFace;
const face = createFace({ root: document.getElementById("root"), T: (k) => k, onPress: async () => null, onError: (e) => console.error(e.message) });
face.set({ ir: faceIR(world.data), state: world.view });
</script>`,
  );
  return file;
};
const read = `(() => {
  const roots = [...document.querySelectorAll(".pg")].map((b) => b.shadowRoot).filter(Boolean);
  const r = roots[0];
  const p = r && r.querySelector("p");
  return {
    pages: roots.length,
    text: p && p.textContent, color: p && getComputedStyle(p).color,
    bar: r && r.querySelector("nav.bar") ? r.querySelector("nav.bar").textContent : null,
    deep: r ? r.querySelectorAll(".deep").length : -1,
    nothing: r ? r.querySelectorAll('[data-include="nothing"]').length : -1,
    x: r ? r.querySelectorAll(".x").length : -1,
  };
})()`;
const c = await chrome();
try {
  await c.open(pageFor("A"));
  assert.deepEqual(await c.evaluate(read), { pages: 1, text: "hello kuron", color: "rgb(1, 2, 3)", bar: "苗字の字", deep: 0, nothing: 0, x: 1 }, "screen A: the shared style, the bar it includes and the values in braces");
  await c.open(pageFor("B"));
  assert.deepEqual(await c.evaluate(read), { pages: 1, text: "plain kuron", color: "rgb(4, 5, 6)", bar: null, deep: 0, nothing: 0, x: 0 }, "screen B: a page without includes, as before");
  assert.deepEqual(c.errors, [], "no errors on the pages");
  console.log("page-include: ok");
} finally {
  c.close();
  rmSync(dir, { recursive: true, force: true });
}
