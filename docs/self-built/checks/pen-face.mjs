// Check, drawn by kuron's own face in Chrome (pass a section to check only that one: pen, image, page, where):
//  pen   — a pen part is a pad the person writes on (pointer events, pressure); a press on the same screen sends what
//          was drawn as SVG under the part's name, together with the other inputs, and the pad is empty afterwards.
//  image — an image part whose text (after braces) is an SVG shows it as a picture, without scripts or handlers;
//          other text still shows as text.
//  page  — in a page, an element whose data-svg holds an SVG (after braces) shows it, without scripts; the attribute
//          is gone; a data-svg that is not an SVG shows nothing.
//  where — a list part keeps a row only when every pair of its where matches.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chrome } from "./chrome.mjs";

const K = fileURLToPath(new URL("../../", import.meta.url));
const ONLY = process.argv[2] || null;
const run = (s) => !ONLY || ONLY === s;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40" onload="window.__bad=1"><path d="M5 20L95 20" stroke="#111"/><script>window.__bad=2</script></svg>';
const dir = mkdtempSync(join(tmpdir(), "kuron-check-pen-"));
let n = 0;
const file = (data, view) => {
  const f = join(dir, "p" + n++ + ".html");
  writeFileSync(
    f,
    `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="file://${K}web/face.css"><div id="root"></div>
<script src="file://${K}ui/parts.js"></script><script src="file://${K}web/face.js"></script>
<script>window.__pressed = []; const data = ${JSON.stringify(data).replace(/</g, "\\u003c")}; const view = ${JSON.stringify(view).replace(/</g, "\\u003c")};
const { createFace, faceIR } = window.KuronFace;
window.__face = createFace({ root: document.getElementById("root"), T: (k) => k, onPress: async (p) => { window.__pressed.push(p); return null }, onError: (e) => console.error(e.message) });
window.__face.set({ ir: faceIR(data), state: view });</script>`,
  );
  return f;
};
const screen = (parts) => ({ name: "A", device: "Mac", frame: "website", parts });
const c = await chrome();
try {
  if (run("pen")) {
    await c.open(file({ name: "pen", screens: [screen([{ kind: "pen", name: "writing", label: "Write" }, { kind: "input", name: "age", label: "Age" }, { kind: "button", text: "Save", intent: "save" }])] }, {}));
    const drawn = await c.evaluate(`(async () => {
      const pad = document.querySelector(".lv-pen svg");
      if (!pad) return { pad: false };
      const r = pad.getBoundingClientRect();
      const ev = (type, i, p) => pad.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: "pen", isPrimary: true, clientX: r.left + 10 + i * 8, clientY: r.top + 20 + (i % 3) * 4, pressure: p, buttons: type === "pointerup" ? 0 : 1 }));
      ev("pointerdown", 0, 0.5); for (let i = 1; i <= 12; i++) ev("pointermove", i, 0.3 + i * 0.03); ev("pointerup", 12, 0);
      ev("pointerdown", 0, 0.8); for (let i = 1; i <= 6; i++) ev("pointermove", i, 0.8); ev("pointerup", 6, 0);
      const age = document.querySelector('[data-name="age"]'); age.value = "34"; age.dispatchEvent(new Event("input", { bubbles: true }));
      const paths = pad.querySelectorAll("path").length;
      [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Save").click();
      await new Promise((ok) => setTimeout(ok, 400));
      const after = document.querySelector(".lv-pen svg");
      return { pad: true, paths, pressed: window.__pressed.length, inputs: window.__pressed[0] && window.__pressed[0].inputs, intent: window.__pressed[0] && window.__pressed[0].intent, after: after ? after.querySelectorAll("path").length : -1 };
    })()`);
    assert.ok(drawn.pad, "a pen part draws a pad (an svg inside .lv-pen)");
    assert.equal(drawn.paths, 2, "each stroke is a path on the pad while drawing");
    assert.equal(drawn.pressed, 1);
    assert.equal(drawn.intent, "save");
    assert.equal(drawn.inputs.age, "34", "the other inputs go with it");
    assert.match(drawn.inputs.writing, /^<svg[\s>]/, "what was drawn is sent as SVG under the part's name");
    assert.equal((drawn.inputs.writing.match(/<path/g) || []).length, 2, "one path per stroke");
    assert.ok(drawn.inputs.writing.length < 4000, "compact: " + drawn.inputs.writing.length + " characters");
    assert.equal(drawn.after, 0, "the pad is empty after the press");
  }
  if (run("image")) {
    const data = { name: "img", screens: [screen([{ kind: "list", collection: "entries", row: [{ kind: "image", text: "{writing}" }] }])] };
    await c.open(file(data, { entries: [{ id: "e1", writing: SVG }, { id: "e2", writing: "plain text" }] }));
    const got = await c.evaluate(`(() => { const imgs = [...document.querySelectorAll(".c-image")]; return { n: imgs.length, svg0: imgs[0] && imgs[0].querySelectorAll("svg path").length, scripts: document.querySelectorAll(".c-image script").length, onload: imgs[0] && imgs[0].querySelector("svg") ? imgs[0].querySelector("svg").getAttribute("onload") : "none", text1: imgs[1] && imgs[1].textContent.trim(), svg1: imgs[1] && imgs[1].querySelectorAll("svg").length, bad: window.__bad || 0 }; })()`);
    assert.deepEqual(got, { n: 2, svg0: 1, scripts: 0, onload: null, text1: "plain text", svg1: 0, bad: 0 });
  }
  if (run("page")) {
    const page = '<div class="list"><template data-each="entries"><div class="w" data-svg="{writing}"></div></template></div>';
    const data = { name: "pg", screens: [screen([{ kind: "page", value: "pg" }])], values: { pg: page } };
    await c.open(file(data, { pg: page, entries: [{ id: "e1", writing: SVG }, { id: "e2", writing: "plain text" }] }));
    const got = await c.evaluate(`(() => { const r = document.querySelector(".pg").shadowRoot; const w = [...r.querySelectorAll(".w")]; return { n: w.length, svg0: w[0] && w[0].querySelectorAll("svg path").length, svg1: w[1] && w[1].querySelectorAll("svg").length, left: r.querySelectorAll("[data-svg]").length, scripts: r.querySelectorAll("script").length, bad: window.__bad || 0 }; })()`);
    assert.deepEqual(got, { n: 2, svg0: 1, svg1: 0, left: 0, scripts: 0, bad: 0 });
  }
  if (run("where")) {
    const tasks = ["Work", "Home", "Health", "Personal"].map((p, i) => ({ id: "t" + i, status: "new", project: p, text: "note " + i }));
    const data = { name: "where", screens: [screen([{ kind: "list", collection: "tasks", where: { status: "new", project: "Work" }, row: [{ kind: "text", text: "{project}" }] }])] };
    await c.open(file(data, { tasks }));
    const got = await c.evaluate(`[...document.querySelectorAll(".c-list li")].map((li) => li.textContent.trim())`);
    assert.deepEqual(got, ["Work"], "every pair of a list's where must match");
  }
  assert.deepEqual(c.errors, [], "no errors on the pages");
  console.log("pen-face" + (ONLY ? " (" + ONLY + ")" : "") + ": ok");
} finally {
  c.close();
  rmSync(dir, { recursive: true, force: true });
}
