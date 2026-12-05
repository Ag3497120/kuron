// The sharing site: the list of shared stages (stages/index.json, made by pages/build.mjs from the files), and the viewer
// of one stage. A stage is read with kuron's own reader (web/stage-format.js): a file from an older or newer kuron opens as
// far as it can be read, and whose idea it is (its credits, the first maker) is always shown. The stage itself is drawn in a
// sandboxed frame (frame.html) with kuron's face; nothing in it can reach this page.
import { readStage, summary, ownerOf } from "../web/stage-format.js";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const SAFE = /^[\w.\-]+\.kuron\.json$/;
// the page's own words, in the language chosen at the top (pages/kit/lang.js); a stage's own text is never translated
const t = (k, v) => (window.kuronT ? window.kuronT(k, v) : k);

async function gallery() {
  const box = $("stages");
  let list = [];
  try { list = (await (await fetch("stages/index.json", { cache: "no-store" })).json()).stages || []; }
  catch { box.textContent = t("share.fail"); return; }
  box.textContent = "";
  if (!list.length) box.append(el("p", "muted", t("share.none")));
  for (const s of list) {
    if (!SAFE.test(s.file)) continue;
    const a = el("a", "card");
    a.href = "view.html?s=" + encodeURIComponent(s.file);
    a.append(el("b", "", s.name), el("span", "owner", s.owner ? t("share.idea", { owner: s.owner }) : t("share.noOwner")));
    if (s.note) a.append(el("p", "", s.note));
    a.append(el("span", "meta", [s.devices.join("・"), t("share.screens", { n: s.screens }), s.made].filter(Boolean).join(" · ")));
    box.append(a);
  }
}

async function viewer() {
  const file = new URLSearchParams(location.search).get("s") || "";
  if (!SAFE.test(file)) { $("name").textContent = t("view.missing"); return; }
  let text;
  try { text = await (await fetch("stages/" + file, { cache: "no-store" })).text(); }
  catch { $("name").textContent = t("view.cant"); return; }
  const r = readStage(text);
  if (!r.stage) { $("name").textContent = t("view.bad"); $("note").textContent = r.problems.join(" / "); return; }
  const owner = ownerOf(r.meta);
  document.title = r.stage.name + " — kuron";
  $("name").textContent = r.stage.name;
  // the words of the page (whose idea it is, what is in the stage), again when the language changes
  const words = () => {
    $("owner").textContent = owner ? t("view.owner", { owner }) : t("share.noOwner");
    const changed = [...(r.meta.credits || []).slice(1).map((c) => c.by), ...(r.meta.by && r.meta.by !== owner ? [r.meta.by] : [])];
    $("credits").textContent = changed.length ? t("view.changed", { names: changed.join(" → ") }) : "";
    if (r.notes.length) { $("notes").hidden = false; $("notes").textContent = t("view.other", { n: r.notes.length }); }
    const s = summary(r.stage);
    $("facts").textContent = [t("view.facts", { screens: s.screens, devices: s.devices.join("・") || t("view.device") }), s.pages.length ? t("view.pages", { n: s.pages.length }) : "", s.collections ? t("view.data", { c: s.collections, r: s.rows }) : "", r.meta.made, r.meta.app].filter(Boolean).join(" · ");
    if (!r.stage.brief) $("brief").textContent = t("view.noBrief");
  };
  $("note").textContent = r.meta.note || "";
  if (r.stage.brief) $("brief").textContent = r.stage.brief;
  words();
  document.addEventListener("kuron-lang", words);
  const url = new URL("stages/" + file, location.href).href;
  $("download").href = url;
  $("copy").onclick = async () => { try { await navigator.clipboard.writeText(url); $("copy").textContent = t("view.copied"); } catch { prompt(url, url); } };
  // the preview: the stage goes to the sandboxed frame, which draws it and says how tall it is
  const frame = $("preview");
  const send = () => frame.contentWindow.postMessage({ type: "kuron-stage", stage: r.stage }, "*");
  window.addEventListener("message", (e) => {
    if (e.source !== frame.contentWindow) return;
    if (e.data?.type === "kuron-frame-ready") send();
    if (e.data?.type === "kuron-drawn") { frame.style.height = Math.max(560, Math.min(2400, (e.data.height || 0) + 24)) + "px"; document.body.dataset.drawn = String(e.data.screens || 0); }
  });
  send();
}

if (document.body.dataset.page === "gallery") { gallery(); document.addEventListener("kuron-lang", gallery); }
if (document.body.dataset.page === "view") viewer();
