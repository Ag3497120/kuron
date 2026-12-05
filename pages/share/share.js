// The sharing site: the list of shared stages (stages/index.json, made by pages/build.mjs from the files), and the viewer
// of one stage. A stage is read with kuron's own reader (web/stage-format.js): a file from an older or newer kuron opens as
// far as it can be read, and whose idea it is (its credits, the first maker) is always shown. The stage itself is drawn in a
// sandboxed frame (frame.html) with kuron's face; nothing in it can reach this page.
import { readStage, summary, ownerOf } from "../web/stage-format.js";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const SAFE = /^[\w.\-]+\.kuron\.json$/;

async function gallery() {
  const box = $("stages");
  let list = [];
  try { list = (await (await fetch("stages/index.json", { cache: "no-store" })).json()).stages || []; }
  catch { box.textContent = "一覧を読み込めませんでした。"; return; }
  box.textContent = "";
  if (!list.length) box.append(el("p", "muted", "まだ共有された舞台はありません。最初の一つを共有してみませんか。"));
  for (const s of list) {
    if (!SAFE.test(s.file)) continue;
    const a = el("a", "card");
    a.href = "view.html?s=" + encodeURIComponent(s.file);
    a.append(el("b", "", s.name), el("span", "owner", s.owner ? "アイデア: " + s.owner : "アイデアの持ち主は書かれていません"));
    if (s.note) a.append(el("p", "", s.note));
    a.append(el("span", "meta", [s.devices.join("・"), `画面 ${s.screens}`, s.made].filter(Boolean).join(" · ")));
    box.append(a);
  }
}

async function viewer() {
  const file = new URLSearchParams(location.search).get("s") || "";
  if (!SAFE.test(file)) { $("name").textContent = "舞台が指定されていません"; return; }
  let text;
  try { text = await (await fetch("stages/" + file, { cache: "no-store" })).text(); }
  catch { $("name").textContent = "舞台を読み込めませんでした"; return; }
  const r = readStage(text);
  if (!r.stage) { $("name").textContent = "この舞台は開けません"; $("note").textContent = r.problems.join(" / "); return; }
  const owner = ownerOf(r.meta);
  document.title = r.stage.name + " — kuron";
  $("name").textContent = r.stage.name;
  $("owner").textContent = owner ? "このアイデアは " + owner + " のものです" : "アイデアの持ち主は書かれていません";
  const changed = [...(r.meta.credits || []).slice(1).map((c) => c.by), ...(r.meta.by && r.meta.by !== owner ? [r.meta.by] : [])];
  $("credits").textContent = changed.length ? "手を加えた人: " + changed.join(" → ") : "";
  $("note").textContent = r.meta.note || "";
  if (r.notes.length) { $("notes").hidden = false; $("notes").textContent = "別の版の kuron で作られた舞台です。読めない部分は外して表示しています（" + r.notes.length + " か所）。"; }
  const s = summary(r.stage);
  $("facts").textContent = [`画面 ${s.screens}（${s.devices.join("・") || "端末"}）`, s.pages.length ? `ページ ${s.pages.length}` : "", s.collections ? `データ ${s.collections} 種・${s.rows} 件` : "", r.meta.made, r.meta.app].filter(Boolean).join(" · ");
  $("brief").textContent = r.stage.brief || "（説明はありません）";
  const url = new URL("stages/" + file, location.href).href;
  $("download").href = url;
  $("copy").onclick = async () => { try { await navigator.clipboard.writeText(url); $("copy").textContent = "コピーしました"; } catch { prompt("このアドレスをコピーしてください", url); } };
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

if (document.body.dataset.page === "gallery") gallery();
if (document.body.dataset.page === "view") viewer();
