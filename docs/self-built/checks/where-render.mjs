// Check (kuron#1), drawn by kuron's own face in Chrome: a page template keeps a row only when every pair of its
// data-where matches (four projects × four tasks gives four rows, each under its own tag, not sixteen); an empty object
// keeps every row; a data-where that is not a JSON object keeps none (and data-empty shows); a page that starts with a
// template still shows it (the HTML parser puts a leading template into the head); several leading styles keep their
// order (the later one wins); an included value that starts with a template shows it too.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chrome } from "./chrome.mjs";

const K = fileURLToPath(new URL("../../", import.meta.url));
const projects = ["Work", "Home", "Health", "Personal"];
const tasks = projects.map((p, i) => ({ id: "t" + i, status: "new", project: p, priority: i, text: "note " + i }));
const perProject = projects.map((p) => `<template data-each="tasks" data-where='{"status":"new","project":"${p}"}' data-sort="priority"><div class="r" data-p="${p}">{project}</div></template>`).join("");
const dir = mkdtempSync(join(tmpdir(), "kuron-check-where-"));
let n = 0;
const file = (values) => {
  const world = { data: { name: "where", screens: [{ name: "A", device: "iPad", frame: "website", parts: [{ kind: "page", value: "pg" }] }], values, collections: { tasks } }, view: { ...values, tasks } };
  const f = join(dir, "p" + n++ + ".html");
  writeFileSync(f, `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="file://${K}web/face.css"><div id="root"></div>
<script src="file://${K}ui/parts.js"></script><script src="file://${K}web/face.js"></script>
<script>const world = ${JSON.stringify(world).replace(/</g, "\\u003c")};
const { createFace, faceIR } = window.KuronFace;
createFace({ root: document.getElementById("root"), T: (k) => k, onPress: async () => null, onError: (e) => console.error(e.message) }).set({ ir: faceIR(world.data), state: world.view });</script>`);
  return f;
};
const read = `(() => {
  const r = document.querySelector(".pg").shadowRoot;
  const rows = [...r.querySelectorAll(".r")];
  const s = r.querySelector(".s");
  const text = [...r.children].filter((e) => e.tagName !== "STYLE").map((e) => e.textContent).join(" ");
  return { rows: rows.length, wrong: rows.filter((x) => x.textContent !== x.dataset.p).length, text: text.replace(/\\s+/g, " ").trim().slice(0, 80), color: s ? getComputedStyle(s).color : null };
})()`;
const c = await chrome();
try {
  const show = async (values) => (await c.open(file(values)), c.evaluate(read));
  let got = await show({ pg: `<div class="list">${perProject}</div>` });
  assert.deepEqual([got.rows, got.wrong], [4, 0], "every pair must match: four rows, each under its own tag: " + JSON.stringify(got));
  got = await show({ pg: perProject });
  assert.deepEqual([got.rows, got.wrong], [4, 0], "a page that starts with templates shows them: " + JSON.stringify(got));
  got = await show({ pg: `<div><template data-each="tasks" data-where='{}'><div class="r" data-p="{project}">{project}</div></template></div>` });
  assert.equal(got.rows, 4, "an empty object keeps every row");
  for (const bad of [`{"status":"new"`, `[1]`, `null`, `3`]) {
    got = await show({ pg: `<div><template data-each="tasks" data-where='${bad}' data-empty="none"><div class="r" data-p="{project}">{project}</div></template></div>` });
    assert.equal(got.rows, 0, "a data-where that is not a JSON object keeps no row: " + bad);
    assert.equal(got.text, "none", "data-empty shows: " + bad);
  }
  got = await show({ pg: `<style>.s{color:rgb(1, 1, 1)}</style><style>.s{color:rgb(2, 2, 2)}</style><p class="s">x</p>` });
  assert.equal(got.color, "rgb(2, 2, 2)", "leading styles keep their order");
  got = await show({ shared: `<template data-each="tasks" data-where='{"project":"Work"}'><div class="r" data-p="{project}">{project}</div></template>`, pg: `<div data-include="shared"></div>` });
  assert.deepEqual([got.rows, got.wrong], [1, 0], "an included value that starts with a template shows it");
  assert.deepEqual(c.errors, [], "no errors on the pages");
  console.log("where-render: ok");
} finally {
  c.close();
  rmSync(dir, { recursive: true, force: true });
}
