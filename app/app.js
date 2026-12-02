// kuron desktop's face: the conversation, the stage the AI plays, and the live check of the local model's work.
import { renderView, VIEW_LABELS, stateClass } from "/app/views.js";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, txt) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt != null) n.textContent = txt;
  return n;
};
const token = new URLSearchParams(location.search).get("token") || "";
const api = async (path, body) => {
  const r = await fetch(path, { method: body ? "POST" : "GET", headers: { "x-kuron-token": token, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(j.error || r.status);
  return j;
};
const fmt = (n) => (n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + "k" : String(n ?? 0));

/* ---------- the Mac app around the page (folder picker, menus, badge); a plain browser falls back ---------- */
const waiting = new Map();
let seq = 0;
const native = window.webkit?.messageHandlers?.kuron;
const ask = (type, payload = {}) =>
  native
    ? new Promise((ok) => {
        const id = ++seq;
        waiting.set(id, ok);
        native.postMessage({ id, type, ...payload });
      })
    : Promise.resolve(null);
window.kuronNative = {
  resolve(id, value) {
    waiting.get(id)?.(value);
    waiting.delete(id);
  },
  emit(type, payload) {
    if (type === "openFolder" && payload?.path) openFolder(payload.path);
    if (type === "newConversation") newConversation();
    if (type === "settings") openSettings();
    if (type === "focusComposer") $("ask").focus();
  },
};
async function pickFolder() {
  const path = native ? await ask("pickFolder") : prompt("開くフォルダの絶対パス");
  if (path) openFolder(path);
}
async function openFolder(path) {
  try {
    await api("/api/app/folder", { path });
    await refresh();
  } catch (e) {
    toast(e.message);
  }
}

/* ---------- state ---------- */
let S = null,
  streaming = null,
  view = null,
  selectedJob = null,
  face = null,
  tab = "jobs";

// Only the newest answer is drawn: an older request that comes back late must not bring back an ended turn.
let refreshSeq = 0;
async function refresh() {
  const n = ++refreshSeq;
  const s = await api("/api/app/state");
  if (n !== refreshSeq) return;
  S = s;
  render();
}
function render() {
  const has = !!S.folder;
  $("welcome").hidden = has;
  $("panes").hidden = !has;
  renderTop();
  if (!has) return renderWelcome();
  renderChat();
  renderStage();
  renderMonitor();
  if (native) ask("setTitle", { title: "kuron — " + S.folder.name });
}

/* ---------- top bar ---------- */
function renderTop() {
  $("folder-name").textContent = S.folder ? S.folder.name : "フォルダを開く";
  $("folder-btn").title = S.folder ? S.folder.path : "";
  const sel = $("convs");
  sel.textContent = "";
  for (const c of S.conversations) {
    const o = el("option", "", c.title || "会話");
    o.value = c.id;
    if (c.id === S.conversation?.id) o.selected = true;
    sel.append(o);
  }
  sel.disabled = !S.folder;
  const jobs = S.jobs || [];
  const open = jobs.filter((j) => !["passed", "undone", "stopped", "failed"].includes(j.state));
  const phase = open.length ? "実装中" : jobs.some((j) => j.state === "passed") ? "完成" : "試作";
  for (const p of ["試作", "実装中", "完成"]) $("phase").querySelector(`[data-p="${p}"]`).classList.toggle("on", p === phase);
  const u = S.conversation?.usage || {};
  // The model that actually answered (an alias such as "opus" moves with the CLI's version) and Claude Code's own
  // list-price figure, when it gave one.
  const model = u.models?.length ? u.models.join("・") : S.settings.cloudModel;
  $("cloud-usage").textContent = `クラウド ${model} · ${fmt((u.in || 0) + (u.cacheWrite || 0))} 入力 · ${fmt(u.out || 0)} 出力 · キャッシュ ${fmt(u.cacheRead || 0)}${u.cost ? " · 定価で $" + u.cost.toFixed(2) : ""}`;
  const local = jobs.reduce((a, j) => ({ in: a.in + (j.local?.tokens?.in || 0), out: a.out + (j.local?.tokens?.out || 0) }), { in: 0, out: 0 });
  $("local-usage").textContent = `ローカル ${S.settings.localModel} · ${fmt(local.in + local.out)} トークン`;
  const needs = jobs.filter((j) => j.state === "needs-cloud").length;
  if (native) ask("setBadge", { text: needs ? String(needs) : "" });
}
function renderWelcome() {
  const list = $("recent");
  list.textContent = "";
  for (const p of S.settings.recent || []) {
    const b = el("button", "recent", p);
    b.type = "button";
    b.onclick = () => openFolder(p);
    list.append(b);
  }
}

/* ---------- conversation ---------- */
const md = (s) => {
  // A small, safe subset: paragraphs, `code`, ```blocks```, **bold**. Everything is text nodes.
  const frag = document.createDocumentFragment();
  const parts = String(s).split(/```(?:\w+)?\n?/);
  parts.forEach((chunk, i) => {
    if (i % 2) {
      const pre = el("pre", "md-code", chunk.replace(/\n$/, ""));
      frag.append(pre);
      return;
    }
    for (const para of chunk.split(/\n{2,}/)) {
      if (!para.trim()) continue;
      const p = el("p");
      for (const tokn of para.split(/(`[^`]+`|\*\*[^*]+\*\*)/)) {
        if (/^`[^`]+`$/.test(tokn)) p.append(el("code", "", tokn.slice(1, -1)));
        else if (/^\*\*[^*]+\*\*$/.test(tokn)) p.append(el("b", "", tokn.slice(2, -2)));
        else
          tokn.split("\n").forEach((line, k, all) => {
            p.append(line);
            if (k < all.length - 1) p.append(el("br"));
          });
      }
      frag.append(p);
    }
  });
  return frag;
};
function messageNode(m) {
  if (m.role === "user") {
    const implement = /^IMPLEMENT\b/.test(m.text);
    const b = el("div", "msg user");
    if (implement) b.append(el("div", "msg-tag", "これで実装して"));
    b.append(md(m.text.replace(/^IMPLEMENT\s*/, "").replace(/\n\n\[画面の様子[\s\S]*$/, "")));
    if (/\[画面の様子/.test(m.text)) b.append(el("div", "msg-note", "画面の様子（ローカルの説明）を添えました"));
    return b;
  }
  if (m.role === "kuron") {
    const b = el("div", "msg kuron");
    b.append(el("div", "msg-tag", "kuron → Opus"), md(m.text));
    return b;
  }
  const b = el("div", "msg assistant" + (m.error ? " error" : ""));
  b.append(el("div", "msg-who", "Opus"));
  const body = el("div", "msg-body");
  body.append(md(m.text || ""));
  b.append(body);
  if (m.tools?.length) b.append(toolChips(m.tools));
  if (m.error) b.append(el("div", "msg-error", m.error));
  if (m.usage) b.append(el("div", "msg-usage", `入力 ${fmt(m.usage.in + m.usage.cacheWrite)} · 出力 ${fmt(m.usage.out)} · キャッシュ ${fmt(m.usage.cacheRead)}${m.usage.cost ? " · $" + m.usage.cost.toFixed(3) : ""}`));
  return b;
}
function toolChips(tools) {
  const box = el("details", "tools");
  const counts = {};
  for (const t of tools) counts[t.name] = (counts[t.name] || 0) + 1;
  box.append(el("summary", "", "使った道具: " + Object.entries(counts).map(([n, k]) => n + (k > 1 ? " ×" + k : "")).join(", ")));
  for (const t of tools) box.append(el("div", "tool-line", t.name + " " + t.input));
  return box;
}
function renderChat() {
  const list = $("messages");
  list.textContent = "";
  const msgs = S.conversation?.messages || [];
  if (!msgs.length) list.append(el("div", "chat-empty", "作りたいもの、確かめたいこと、読みたい論文の実験などを書いてください。AI はまず舞台の上で演じて見せ、あなたが「これで実装して」と言うまでコードは作りません。"));
  for (const m of msgs) list.append(messageNode(m));
  const busy = !!(S.conversation?.busy || streaming);
  if (busy) list.append(streamNode());
  $("busy").hidden = !busy;
  $("send").disabled = busy;
  $("implement").disabled = busy;
  list.scrollTop = list.scrollHeight;
  renderAttachLine();
}
function streamNode() {
  const live = streaming || { text: "", tools: [] };
  const b = el("div", "msg assistant live");
  b.id = "live";
  b.append(el("div", "msg-who", "Opus · 考えています"));
  const body = el("div", "msg-body");
  body.append(md(live.text || "…"));
  b.append(body);
  if (live.tools.length) b.append(toolChips(live.tools));
  return b;
}
function updateStream() {
  const old = $("live");
  if (!old) return renderChat();
  old.replaceWith(streamNode());
  $("messages").scrollTop = $("messages").scrollHeight;
}
function renderAttachLine() {
  const v = S.vision,
    line = $("attach-line");
  if (!v?.running) {
    line.hidden = true;
    return;
  }
  line.hidden = false;
  const label = { all: "毎コマ画像", changes: "変化したコマだけ画像", "local-text": "ローカルの説明（文字）", "local-only": "この Mac の中だけ" }[v.mode];
  line.textContent = `録画中 · ${label} · Opus が見るのは「vision_frames」を呼んだときだけ${v.mode === "local-text" ? "（発言には最新の説明を添えます）" : ""}`;
}
async function sendMessage(implement = false) {
  const t = $("ask").value;
  if (!t.trim() && !implement) return;
  try {
    streaming = { text: "", tools: [] };
    $("ask").value = "";
    // An empty "Implement this" is said in the page's language, so the designer keeps answering in the person's language.
    const said = !t.trim() && implement && window.KuronI18n ? window.KuronI18n.text("今の舞台の内容で実装して") : t;
    await api("/api/app/send", { text: said, implement });
    await refresh();
  } catch (e) {
    $("ask").value = t;
    streaming = null;
    toast(e.message);
    renderChat();
  }
}
async function newConversation() {
  if (!S?.folder) return;
  await api("/api/app/conversations/new", {});
  streaming = null;
  await refresh();
  $("ask").focus();
}

/* ---------- stage ---------- */
function stageViews() {
  const views = [...(S.scene?.views || [])];
  if (S.world?.data?.screens?.length && !views.some((v) => v.type === "screen")) views.unshift({ type: "screen", title: "画面" });
  return views;
}
function renderStage() {
  const views = stageViews();
  $("scene-title").textContent = S.scene?.title || S.world?.data?.name || "舞台";
  $("scene-sub").textContent = views.length ? "AI が部品を組み合わせて演じている舞台 · 型は場面ごとに AI が選ぶ" : "";
  const tabs = $("view-tabs");
  tabs.textContent = "";
  if (view == null || view >= views.length) view = 0;
  views.forEach((v, i) => {
    const b = el("button", "tab" + (i === view ? " on" : ""), v.title || VIEW_LABELS[v.type] || v.type);
    b.type = "button";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(i === view));
    b.onclick = () => {
      view = i;
      renderStage();
    };
    tabs.append(b);
  });
  // The steps of the flow stay in sight whatever view is open.
  const flow = $("flow-strip");
  flow.textContent = "";
  const steps = S.scene?.flow || [];
  flow.hidden = !steps.length;
  steps.forEach((f, i) => {
    if (i) flow.append(el("span", "flow-arrow", "→"));
    const n = el("div", "flow-step " + stateClass(f.state));
    n.append(el("div", "flow-label", f.label));
    if (f.part) n.append(el("div", "flow-part", f.part));
    flow.append(n);
  });
  const area = $("view-area");
  area.textContent = "";
  if (!views.length) {
    area.append(el("div", "stage-empty", "まだ舞台は空です。左の会話で作りたいものを伝えると、AI が部品を組み合わせてここで演じます。アプリの画面だけでなく、AI の内部・通信・状態・構造・波形・空間なども、それぞれに合う型で表示します。"));
  } else {
    const v = views[view];
    if (v.type === "screen") renderScreens(area);
    else renderView(area, v);
    if (v.computed) area.append(el("div", "v-computed", "このデータは部品から kuron が計算しています（判断を替えてもクラウドは呼びません）"));
  }
  const chips = $("parts-strip");
  chips.textContent = "";
  const refs = S.scene?.parts || [];
  $("parts-box").hidden = !refs.length;
  for (const r of refs) {
    const b = el("button", "part-chip");
    b.type = "button";
    const m = /^([^{@]+)(\{([^}]*)\})?@(\d+)$/.exec(r) || [];
    b.append(el("div", "part-id", m[1] || r), el("div", "part-opts", (m[3] || "既定の判断").split(",").join(" · ")));
    b.onclick = () => openAxes(r);
    chips.append(b);
  }
}
function renderScreens(area) {
  const box = el("div", "screens");
  area.append(box);
  if (!window.KuronFace) return box.append(el("div", "v-error", "画面の描画部品を読み込めませんでした"));
  const { createFace, faceIR } = window.KuronFace;
  face = createFace({
    root: box,
    T: (k) => (window.KuronI18n ? window.KuronI18n.t(k) : k),
    onPress: async (ev) => {
      try {
        await api("/api/app/event", ev);
      } catch (e) {
        toast(e.message);
      }
      return null;
    },
    onError: (e) => toast(e.message),
  });
  face.set({ ir: faceIR(S.world.data), state: S.world.view });
}
async function openAxes(ref) {
  const d = $("axes");
  const body = $("axes-body");
  body.textContent = "読み込み中…";
  d.showModal();
  try {
    const a = await api("/api/app/parts/axes?ref=" + encodeURIComponent(ref));
    body.textContent = "";
    body.append(el("h3", "", a.title), el("p", "muted", a.summary), el("code", "ref", a.ref));
    for (const ax of a.axes) {
      const f = el("fieldset", "axis");
      f.append(el("legend", "", ax.title));
      for (const o of ax.options) {
        const lab = el("label", "opt" + (o.name === ax.chosen ? " on" : ""));
        const inp = el("input");
        inp.type = "radio";
        inp.name = ax.name;
        inp.checked = o.name === ax.chosen;
        inp.onchange = async () => {
          try {
            const r = await api("/api/app/scene/option", { ref: a.ref, axis: ax.name, option: o.name });
            d.close();
            toast("判断を替えました: " + ax.title + " → " + o.name + "（クラウド呼び出し 0）");
            await refresh();
            if (r.ref) openAxes(r.ref);
          } catch (e) {
            toast(e.message);
          }
        };
        lab.append(inp, el("b", "", o.name), el("span", "muted", o.is ? " — " + o.is : ""));
        f.append(lab);
      }
      body.append(f);
    }
  } catch (e) {
    body.textContent = e.message;
  }
}

/* ---------- monitor: the local model's work, checked as it happens ---------- */
const STATE_LABEL = { queued: "待ち", running: "書いている/確かめ中", passed: "一致", "needs-cloud": "クラウドへ", failed: "失敗", stopped: "止めた", undone: "戻した" };
const PHASE_LABEL = { created: "作成", writing: "書いている", checking: "確かめ中", "check-failed": "差分", unusable: "使えない返答", passed: "一致", "needs-cloud": "クラウドへ", revised: "版を更新", restarted: "作り直し", stopped: "止めた", failed: "失敗", undone: "戻した" };
const PHASE_CLASS = { writing: "writing", checking: "checking", "check-failed": "diff", passed: "ok", "needs-cloud": "blocked", restarted: "rev", revised: "rev" };
function renderMonitor() {
  for (const b of document.querySelectorAll("#mon-tabs .tab")) b.classList.toggle("on", b.dataset.tab === tab);
  $("jobs-pane").hidden = tab !== "jobs";
  $("vision-pane").hidden = tab !== "vision";
  renderJobs();
  renderVision();
}
function renderJobs() {
  const jobs = S.jobs || [];
  const counts = {};
  for (const j of jobs) counts[j.state] = (counts[j.state] || 0) + 1;
  $("jobs-summary").textContent = jobs.length ? Object.entries(counts).map(([k, v]) => (STATE_LABEL[k] || k) + " " + v).join(" · ") : "まだ実装の単位はありません。「これで実装して」と言うと、ここに Inkling の作業と kuron の照合が並びます。";
  const list = $("jobs");
  list.textContent = "";
  for (const j of jobs) {
    const b = el("button", "job" + (j.id === selectedJob ? " on" : ""));
    b.type = "button";
    const top = el("div", "job-top");
    top.append(el("span", "dot " + (j.state === "passed" ? "ok" : j.state === "needs-cloud" ? "blocked" : j.state === "running" ? "writing" : j.state === "failed" ? "diff" : "")), el("span", "job-goal", j.goal), el("span", "badge " + (j.state === "passed" ? "ok" : j.state === "needs-cloud" ? "blocked" : j.state === "running" ? "writing" : ""), STATE_LABEL[j.state] || j.state));
    b.append(top, el("div", "job-sub", `版 ${j.revision} · ${j.attempt} 回目 · ${j.check}`));
    b.onclick = () => {
      selectedJob = j.id;
      renderJobs();
      loadJob(j.id);
    };
    list.append(b);
  }
  if (!selectedJob && jobs[0]) {
    selectedJob = jobs[0].id;
    loadJob(selectedJob);
  }
  if (!jobs.length) $("job-detail").textContent = "";
}
async function loadJob(id) {
  const box = $("job-detail");
  try {
    const d = await api("/api/app/job?id=" + id);
    if (selectedJob !== id) return;
    box.textContent = "";
    const s = d.status;
    box.append(el("div", "jd-title", s.goal), el("div", "jd-sub", `${STATE_LABEL[s.state] || s.state} · 版 ${s.revision} · ${s.attempt} 回目 · 確かめ方「${s.check}」 · ${d.files.join(", ")}`));
    if (s.needs) {
      const n = el("div", "jd-needs");
      n.append(el("b", "", "クラウドの判断が要ります: "), document.createTextNode(s.needs.reason + (s.needs.lastError ? " — " + s.needs.lastError : "")));
      box.append(n);
    }
    if (s.lastCheck?.firstError) box.append(el("div", "jd-error", "最後の確かめで出たエラー: " + s.lastCheck.firstError));
    if (s.changed) box.append(el("div", "jd-ok", "通過 · " + s.changed.map((c) => `${c.path} +${c.added} −${c.removed}`).join(", ")));
    if (d.revisions.length > 1) {
      const a = d.revisions.at(-2),
        b = d.revisions.at(-1);
      const diff = el("div", "jd-rev");
      diff.append(el("div", "jd-h", `作業票の版 ${a.revision} → ${b.revision}（変わった行だけ）` + (b.note ? " · " + b.note : "")));
      const before = new Set(a.spec.split("\n")),
        after = new Set(b.spec.split("\n"));
      for (const l of a.spec.split("\n")) if (!after.has(l) && l.trim()) diff.append(el("div", "del", "− " + l));
      for (const l of b.spec.split("\n")) if (!before.has(l) && l.trim()) diff.append(el("div", "add", "+ " + l));
      box.append(diff);
    }
    const ev = el("ol", "jd-events");
    for (const e of d.events.slice(-14).reverse()) {
      const li = el("li", PHASE_CLASS[e.phase] || "");
      li.append(el("span", "t", new Date(e.at).toLocaleTimeString("ja-JP", { hour12: false })), el("span", "", `版 ${e.revision} · ${PHASE_LABEL[e.phase] || e.phase}${e.attempt ? " #" + e.attempt : ""}${e.firstError ? " — " + e.firstError : ""}${e.reason ? " — " + e.reason : ""}${e.note ? " — " + e.note : ""}`));
      ev.append(li);
    }
    box.append(el("div", "jd-h", "出来事"), ev);
    const row = el("div", "jd-actions");
    const btn = (label, fn, cls = "") => {
      const b = el("button", "btn " + cls, label);
      b.type = "button";
      b.onclick = fn;
      row.append(b);
    };
    btn("差分を見る", () => showDiff(id));
    if (!["passed", "needs-cloud", "failed", "stopped", "undone"].includes(s.state)) btn("止める", async () => (await api("/api/app/job/stop", { id }), refresh()));
    if (s.state === "passed") btn("元に戻す", async () => (await api("/api/app/job/undo", { id }), refresh()));
    box.append(row);
  } catch (e) {
    box.textContent = e.message;
  }
}
async function showDiff(id) {
  const d = await api("/api/app/job/diff?id=" + id);
  const pre = $("diff-body");
  pre.textContent = "";
  for (const l of (d.diff || "（変更はありません）").split("\n")) pre.append(el("div", l.startsWith("+") && !l.startsWith("+++") ? "add" : l.startsWith("-") && !l.startsWith("---") ? "del" : "", l));
  $("diff").showModal();
}

/* ---------- seeing: the screen recorder and where its pictures may go ---------- */
const MODE_LABEL = { all: "毎コマを Opus に", changes: "変化したコマだけ Opus に", "local-text": "ローカルで説明して文字だけ Opus に", "local-only": "この Mac の中だけ" };
function renderVision() {
  const v = S.vision;
  if (!v) return;
  $("vis-start").hidden = v.running;
  $("vis-stop").hidden = !v.running;
  $("vis-source").disabled = v.running;
  $("vis-fps").disabled = v.running;
  const modes = $("vis-modes");
  modes.textContent = "";
  for (const m of S.modes) {
    const lab = el("label", "mode" + (v.mode === m ? " on" : ""));
    const inp = el("input");
    inp.type = "radio";
    inp.name = "vmode";
    inp.checked = v.mode === m;
    inp.onchange = async () => {
      S.vision = await api("/api/app/vision/mode", { mode: m });
      renderVision();
    };
    const per = v.perMinute?.[m] ?? 0;
    lab.append(inp, el("span", "mode-name", MODE_LABEL[m]), el("span", "mode-cost", v.frames ? `約 ${fmt(per)} トークン/分` : "—"));
    modes.append(lab);
  }
  $("vis-stats").textContent = v.frames ? `撮った ${v.frames} コマ · 変化した ${v.keyframes} コマ · 説明 ${v.captions} · 1 枚 ${v.tokensPerImage} トークン${v.size ? `（${v.size.w}×${v.size.h}）` : ""} · Opus に渡した 画像 ${v.sent.images} 枚・約 ${fmt(v.sent.tokens)} トークン` : v.running ? "録画を始めています…" : "録画していません";
  $("vis-error").hidden = !v.error;
  $("vis-error").textContent = v.error || "";
  const img = $("vis-img");
  if (v.lastKey) {
    img.hidden = false;
    const src = "/api/app/vision/frame?name=" + v.lastKey.name + "&token=" + token;
    if (img.dataset.src !== src) {
      img.dataset.src = src;
      img.src = src;
    }
    $("vis-caption").textContent = v.lastKey.caption || (v.mode === "local-text" ? "ローカルのモデルが説明を書いています…" : "");
  } else img.hidden = true;
}
async function startVision() {
  const src = $("vis-source").value;
  let windowId = null,
    label = "画面全体";
  if (src.startsWith("w:")) {
    windowId = +src.slice(2);
    label = $("vis-source").selectedOptions[0].textContent;
  }
  try {
    S.vision = await api("/api/app/vision/start", { source: windowId ? "window" : "screen", windowId, label, fps: +$("vis-fps").value, mode: S.vision?.mode || "changes" });
    renderVision();
    renderAttachLine();
  } catch (e) {
    toast(e.message);
  }
}
async function fillWindows() {
  const sel = $("vis-source");
  const list = (await ask("windows")) || [];
  sel.textContent = "";
  sel.append(new Option("画面全体", "screen"));
  for (const w of list) sel.append(new Option(`${w.owner}${w.name ? " — " + w.name : ""}`, "w:" + w.id));
  if (!native) sel.append(new Option("（ウィンドウ選択は Mac アプリで使えます）", "screen"));
}

/* ---------- settings ---------- */
async function openSettings() {
  if (!S) return;
  const f = $("settings-form");
  const st = S.settings;
  f.cloudModel.value = st.cloudModel;
  f.cloudEffort.value = st.cloudEffort;
  f.eventModel.value = st.eventModel;
  f.autoEscalate.checked = !!st.autoEscalate;
  try {
    const m = await api("/api/app/models");
    for (const name of ["localModel", "visionModel"]) {
      const sel = f[name];
      sel.textContent = "";
      for (const x of new Set([st[name], ...m.local])) sel.append(new Option(x, x, false, x === st[name]));
    }
  } catch {}
  renderChecks();
  $("settings").showModal();
}
function renderChecks() {
  const box = $("checks");
  box.textContent = "";
  const c = S.checks || {};
  if (!Object.keys(c).length) box.append(el("div", "muted", "まだありません。実装の単位は、ここで許した確かめ方（テストやビルドのコマンド）が通ったときだけ取り込まれます。"));
  for (const [name, v] of Object.entries(c)) {
    const row = el("div", "check-row");
    row.append(el("b", "", name), el("code", "", v.run), el("span", "muted", v.timeoutSec + " 秒まで"));
    box.append(row);
  }
}

/* ---------- small things ---------- */
let toastTimer = null;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 4200);
}

/* ---------- live events ---------- */
function listen() {
  const es = new EventSource("/api/app/events?token=" + token);
  let pend = null;
  const later = (fn, ms = 150) => {
    clearTimeout(pend);
    pend = setTimeout(fn, ms);
  };
  es.onmessage = async (m) => {
    const e = JSON.parse(m.data);
    if (e.type === "chat-start" && e.conv === S?.conversation?.id) {
      streaming = { text: "", tools: [] };
      S.conversation.busy = true;
      renderChat();
    }
    if (e.type === "chat-delta" && e.conv === S?.conversation?.id) {
      (streaming ||= { text: "", tools: [] }).text += e.text;
      updateStream();
    }
    if (e.type === "chat-tool" && e.conv === S?.conversation?.id) {
      (streaming ||= { text: "", tools: [] }).tools.push(e.tool);
      updateStream();
    }
    if (e.type === "chat-kuron" && e.conv === S?.conversation?.id) later(refresh);
    if (e.type === "chat-done" && e.conv === S?.conversation?.id) {
      streaming = null;
      await refresh();
    }
    if (["world", "scene", "jobs", "folder", "conversation"].includes(e.type)) later(refresh, e.type === "world" ? 250 : 80);
    if (e.type === "job") {
      later(async () => {
        await refresh();
        if (selectedJob) loadJob(selectedJob);
      }, 120);
      const say = (s) => (window.KuronI18n ? window.KuronI18n.text(s) : s);
      if (e.event.phase === "needs-cloud" && native) ask("notify", { title: "kuron", body: say("実装の単位がクラウドの判断を待っています") });
      if (e.event.phase === "passed" && native) ask("notify", { title: "kuron", body: say("実装の単位が確かめに通りました") });
    }
    if (e.type === "vision" && S) {
      S.vision = e.stats;
      renderVision();
    }
    // A part the local model added to the catalog (or could not): the chat shows the call, this says how it ended.
    if (e.type === "extend") {
      if (e.phase === "start") toast("ローカルモデルが部品の選択肢を書いています: " + e.axis + "=" + e.option);
      else if (e.result?.ok) toast("部品を足しました: " + e.result.family + " の " + e.result.axis + "=" + e.result.option + "（" + e.result.attempts + " 回、" + e.result.seconds + " 秒、クラウド 0）");
      else toast("部品を足せませんでした: " + (e.result?.problems?.[0] ?? e.error ?? "").slice(0, 120));
    }
  };
  es.onerror = () => {
    es.close();
    setTimeout(listen, 2000);
  };
}

/* ---------- wiring ---------- */
$("folder-btn").onclick = pickFolder;
$("open-folder").onclick = pickFolder;
$("new-conv").onclick = newConversation;
$("convs").onchange = async (e) => {
  await api("/api/app/conversations/open", { id: e.target.value });
  streaming = null;
  await refresh();
};
$("send").onclick = () => sendMessage(false);
$("implement").onclick = () => sendMessage(true);
$("stop").onclick = () => api("/api/app/stop", {}).catch((e) => toast(e.message));
$("ask").addEventListener("keydown", (e) => {
  // Enter sends; Shift+Enter starts a new line; nothing is sent while Japanese input is still being composed.
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    sendMessage(false);
  }
});
$("settings-btn").onclick = openSettings;
$("settings-form").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    await api("/api/app/settings", { cloudModel: f.cloudModel.value, cloudEffort: f.cloudEffort.value, eventModel: f.eventModel.value, localModel: f.localModel.value, visionModel: f.visionModel.value, autoEscalate: f.autoEscalate.checked });
    $("settings").close();
    await refresh();
  } catch (err) {
    toast(err.message);
  }
};
$("check-form").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    const r = await api("/api/app/checks", { name: f.cname.value, run: f.crun.value, timeout: +f.ctimeout.value });
    S.checks = r.checks;
    f.reset();
    renderChecks();
  } catch (err) {
    toast(err.message);
  }
};
for (const id of ["settings", "diff", "axes"]) $(id).querySelector("[data-close]").onclick = () => $(id).close();
for (const b of document.querySelectorAll("#mon-tabs .tab"))
  b.onclick = () => {
    tab = b.dataset.tab;
    if (tab === "vision") fillWindows();
    renderMonitor();
  };
$("vis-start").onclick = startVision;
$("vis-stop").onclick = async () => {
  S.vision = await api("/api/app/vision/stop", {});
  renderVision();
  renderAttachLine();
};
document.addEventListener("dragover", (e) => e.preventDefault());

refresh()
  .then(listen)
  .catch((e) => {
    document.body.textContent = "kuron に接続できません: " + e.message;
  });
