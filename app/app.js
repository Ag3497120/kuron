// kuron desktop's face: the conversation, the stage the AI plays, and the live check of the local model's work.
import { md as markdown } from "./md.js";
import { askFirst, basisLook, changeList, useOf } from "./before.js";
import { renderView, VIEW_LABELS, stateClass } from "./views.js";
import { createDoingPanel, stateWord, stepList, toolWord } from "./doing.js";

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
// the same page runs on kuron's website (the try site, /kuron/try/), where pages/try/host.js answers in place of the Mac host
const SITE = document.documentElement.dataset.site === "try";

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
const panel = createDoingPanel($("doing")); // what the models are doing now
async function refresh() {
  const n = ++refreshSeq;
  const s = await api("/api/app/state");
  if (n !== refreshSeq) return;
  S = s;
  panel.set(s.doing);
  render();
  syncCopilot(s.copilotTransfer);
}
function render() {
  const has = !!S.folder;
  $("home").hidden = !homeOpen;
  $("welcome").hidden = has || homeOpen;
  $("panes").hidden = !has || homeOpen;
  renderTop();
  if (homeOpen) return;
  if (!has) return renderWelcome();
  renderChat();
  renderStage();
  renderMonitor();
  if (native) ask("setTitle", { title: "kuron — " + S.folder.name });
}

/* ---------- home: 机上の空論, every idea shaped so far ---------- */
let homeOpen = false,
  homeFilter = "all",
  ideas = [];
const STATE_WORD = { stage: "形にした", asked: "実装を頼んだ", building: "実装中", built: "実装まで済み", shared: "共有された舞台" };
async function openHome() {
  if (editingOpen) await closeEdit();
  homeOpen = true;
  try {
    ideas = (await api("/api/app/home")).ideas || [];
  } catch (e) {
    toast(e.message);
  }
  render();
  renderHome();
}
function closeHome() {
  homeOpen = false;
  render();
}
function renderHome() {
  const grid = $("home-grid");
  grid.textContent = "";
  for (const b of document.querySelectorAll("#home-filter .tab")) b.classList.toggle("on", b.dataset.f === homeFilter);
  // a new idea: a new conversation in the folder that is open, or another folder
  const add = el("div", "idea idea-new");
  const start = el("button", "idea-new-main");
  start.type = "button";
  start.append(el("span", "idea-plus", "＋"), el("b", "", "新しく形にする"), el("small", "", S?.folder ? `${S.folder.name} で新しい会話` : "フォルダを選んで始める"));
  start.onclick = async () => {
    if (!S?.folder) return pickFolder().then(closeHome);
    await newConversation();
    closeHome();
  };
  const other = el("button", "link idea-other", "別のフォルダで…");
  other.type = "button";
  other.onclick = async () => {
    await pickFolder();
    closeHome();
  };
  // a stage someone else shared: opened apart (see openShared)
  const shared = el("button", "link idea-other", "共有された舞台を開く…");
  shared.type = "button";
  shared.onclick = openSharedDialog;
  // reverse mode: the open folder's code made into a stage (only kuron for Mac has folders)
  const reverse = el("button", "link idea-other", "コードから舞台を作る…");
  reverse.type = "button";
  reverse.onclick = startReverse;
  add.append(start, ...(SITE ? [] : [other, reverse]), shared);
  grid.append(add);
  const shown = ideas.filter((x) => homeFilter === "all" || (homeFilter === "built" ? x.state !== "stage" : x.state === "stage")).filter((x) => { const q = $("home-find").value.trim().toLowerCase().split(/\s+/).filter(Boolean), all = [x.stage.name, x.title, x.stage.brief, x.folderName].join("\n").toLowerCase(); return q.every((w) => all.includes(w)) });
  for (const x of shown) {
    const card = el("button", "idea" + (x.current ? " current" : ""));
    card.type = "button";
    const top = el("div", "idea-top");
    top.append(el("span", "idea-state s-" + x.state, STATE_WORD[x.state] || x.state));
    if (x.current) top.append(el("span", "idea-now", "いま開いている"));
    card.append(top, el("b", "idea-title", x.stage.name || x.title));
    if (x.stage.name && x.title && x.title !== x.stage.name) card.append(el("div", "idea-ask", x.title));
    if (x.stage.brief) card.append(el("p", "idea-brief", x.stage.brief));
    const when = x.updated ? new Date(x.updated).toLocaleDateString(undefined, { month: "numeric", day: "numeric" }) : "";
    card.append(el("div", "idea-meta", [x.owner ? "アイデア: " + x.owner : x.state === "shared" ? "作った人は書かれていません" : x.folderName, x.from ? "元: " + x.from : "", when, x.stage.devices ? `端末 ${x.stage.devices}` : "", x.cost ? "$" + x.cost.toFixed(2) : ""].filter(Boolean).join(" · ")));
    card.onclick = () => openIdea(x);
    // on hover: write the stage to a file, or share it on the sharing site
    if (x.stage.devices) {
      const acts = el("div", "idea-acts");
      for (const [label, site] of [["書き出す", false], ["共有", true]]) {
        const b = el("span", "idea-act", label);
        b.setAttribute("role", "button");
        b.tabIndex = 0;
        b.onclick = (e) => { e.stopPropagation(); openShareDialog({ folder: x.folder, id: x.id, title: x.stage.name || x.title }, site); };
        acts.append(b);
      }
      card.append(acts);
    }
    grid.append(card);
  }
  if (!shown.length) grid.append(el("p", "muted home-none", $("home-find").value.trim() ? "見つかりませんでした。" : homeFilter === "all" ? "まだ何もありません。思いついたことを、まず舞台にしてみましょう。" : "ここに当てはまるものはまだありません。"));
}
async function openIdea(x) {
  try {
    if (S?.folder?.path !== x.folder) await api("/api/app/folder", { path: x.folder });
    await api("/api/app/conversations/open", { id: x.id });
    streaming = null;
    homeOpen = false;
    await refresh();
  } catch (e) {
    toast(e.message);
  }
}

/* ---------- top bar ---------- */
function renderTop() {
  $("stale").hidden = !S.stale;
  // a shared stage's own folder is not one of the person's: it is named for what it is
  $("folder-name").textContent = S.conversation?.shared ? "共有された舞台" : S.folder ? S.folder.name : "フォルダを開く";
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
  $("cloud-usage").textContent = u.cost ? `この会話 $${u.cost.toFixed(2)}` : `この会話 ${fmt((u.in || 0) + (u.out || 0))} トークン`;
  $("cloud-usage").onclick = () => { $("use-body").replaceChildren(...useOf({ conversation: S.conversation, jobs: S.jobs || [], settings: S.settings, model }, fmt)); $("use").showModal() };
  $("cloud-usage").title = `クラウド ${model} · ${fmt((u.in || 0) + (u.cacheWrite || 0))} 入力 · ${fmt(u.out || 0)} 出力 · キャッシュ ${fmt(u.cacheRead || 0)}${u.cost ? " · 定価で $" + u.cost.toFixed(2) + "（請求額ではありません）" : ""} · 押すと内訳`;
  const local = jobs.reduce((a, j) => ({ in: a.in + (j.local?.tokens?.in || 0), out: a.out + (j.local?.tokens?.out || 0) }), { in: 0, out: 0 });
  $("local-usage").textContent = local.in + local.out ? `ローカル ${fmt(local.in + local.out)}` : "";
  $("local-usage").title = `ローカル ${S.settings.localModel} · ${fmt(local.in + local.out)} トークン`;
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
function copyButton(get, label = "コピー") {
  const b = el("button", "copy-btn", label);
  b.type = "button";
  b.onclick = async (e) => {
    e.stopPropagation();
    try { await navigator.clipboard.writeText(get()); } catch { const t = document.createElement("textarea"); t.value = get(); document.body.append(t); t.select(); document.execCommand("copy"); t.remove(); }
    const was = b.textContent; b.textContent = window.KuronI18n ? window.KuronI18n.text("コピーしました") : "コピーしました"; setTimeout(() => (b.textContent = was), 1200);
  };
  return b;
}
// a table or a figure is wider than the conversation: one press shows it in a window of its own
function largerButton(node) {
  const b = el("button", "copy-btn larger-btn", inLang("大きく見る"));
  b.type = "button";
  b.onclick = (e) => { e.stopPropagation(); $("larger-body").replaceChildren(node.cloneNode(true)); $("larger").showModal() };
  return b;
}
const md = (s) => markdown(s, { copy: (text) => copyButton(() => text, "コピー"), larger: largerButton });
// After a reply that was stopped, failed or was cut off: go on from where it stands, or ask again on the stage as it was.
function afterError() {
  const row = el("div", "after-error"), asked = (S.conversation?.messages || []).findLast((m) => m.role === "user");
  const go = (label, title, body, first = async () => true) => {
    const b = el("button", "btn", label);
    b.type = "button";
    b.title = title;
    b.onclick = async () => { b.disabled = true; try { if (!(await first())) return void (b.disabled = false); await api("/api/app/retry", body); await refresh() } catch (e) { b.disabled = false; toast(e.message) } };
    row.append(b);
  };
  if (!asked) return row;
  go("続ける", "今の舞台と作業のまま、終わっていない所から続けさせます（設計役の 1 ターン分）", { mode: "continue", text: inLang("続けて") });
  if (!/^IMPLEMENT\b/.test(asked.text)) go("やり直す", "舞台をこの発言の前に戻して、同じ発言をもう一度送ります（設計役の 1 ターン分）", { mode: "again" }, async () => {
    // when asking again takes something off the stage, that is said first
    if (!(S.conversation?.stages || []).includes(asked.stage)) return true;
    const { changes } = await api("/api/app/rewind/look?id=" + encodeURIComponent(asked.stage));
    return !changes.length || askFirst({ title: "舞台を戻して、やり直しますか？", body: changeList(changes), go: "戻してやり直す" });
  });
  return row;
}
// the stage as it stood before a message: put back with one press, and that too can be taken back
function backButton(id, label) {
  const b = el("button", "link stage-back", label);
  b.type = "button";
  b.hidden = SITE || !(S.conversation?.stages || []).includes(id);
  b.disabled = !!S.conversation?.busy;
  b.title = "会話はそのまま残り、舞台だけが変わります。戻したことも取り消せます（残っているのは最後の 10 回分ほど）";
  b.onclick = async () => {
    try {
      // first what it changes: the person sees it before the stage moves
      const { changes } = await api("/api/app/rewind/look?id=" + encodeURIComponent(id));
      if (!(await askFirst({ title: "舞台を戻しますか？", body: [...changeList(changes), el("p", "muted small", "変わるのは舞台だけで、会話はそのまま残ります。戻したことも、あとで取り消せます。")], go: "舞台を戻す" }))) return;
      if (editingOpen) await closeEdit();
      await api("/api/app/rewind", { id });
      await refresh();
    } catch (e) { toast(e.message) }
  };
  return b;
}
const fileChips = (files) => {
  const row = el("div", "msg-files");
  for (const f of files) { const c = el("span", "file-chip task-name", f.name); c.title = `${f.path}（送った時の写し・${fmt(f.bytes)} バイト）`; row.append(c) }
  return row;
};
// a check the designer proposes: the person sees the very command, may correct it, and allows it or not
function checkNode(m) {
  const b = el("div", "msg ask check-ask"), run = el("input", "check-run"), row = el("div", "ask-options");
  b.append(el("div", "msg-tag", designerName() + " が確かめ方を提案しています"), md(m.text));
  const line = el("label", "check-line");
  line.append(el("b", "task-name", m.check.name), run);
  Object.assign(run, { value: m.check.run, disabled: !!m.answered, spellcheck: false, autocapitalize: "off", autocomplete: "off" });
  run.setAttribute("aria-label", "走らせるコマンド");
  const answer = async (allow) => { try { await api("/api/app/checks/answer", { at: m.at, allow, run: run.value }); await refresh() } catch (e) { toast(e.message) } };
  for (const [label, allow] of [["このコマンドを許可する", true], ["許可しない", false]]) {
    const x = el("button", "btn" + (allow ? " primary" : ""), label);
    x.type = "button";
    x.disabled = !!m.answered || !!S.conversation?.busy;
    x.onclick = () => answer(allow);
    row.append(x);
  }
  b.append(line, row, el("div", "muted small", m.answered ? (m.answered === "allowed" ? "許可しました（設定の「確かめ方」で消せます）" : m.answered === "refused" ? "許可しませんでした" : "答えずに先へ進みました") : "あなたと同じ権限で、このフォルダの中で走ります。許可するまで走りません。"));
  return b;
}
// places outside the open folder that the designer wanted to read and could not: the person may let it
function outsideNode(paths) {
  const b = el("div", "msg-warn outside");
  b.append(el("div", "", "開いたフォルダの外を読もうとしたので、断りました"));
  for (const p of paths) {
    const row = el("div", "outside-row"), x = el("button", "link", "読めるようにする");
    x.type = "button";
    x.title = "このフォルダ（ファイルなら、それがあるフォルダ）を、この会話の設計役が読めるようにします。書き換えはできません";
    x.onclick = () => changeReads({ add: p });
    row.append(el("code", "", p), x);
    b.append(row);
  }
  return b;
}
function messageNode(m, last = false) {
  if (m.role === "user") {
    const implement = /^IMPLEMENT\b/.test(m.text);
    const b = el("div", "msg user");
    if (implement) b.append(el("div", "msg-tag", "実装に進む"));
    // the person's words in .msg-body, which the English frame never translates (app/i18n.js)
    const body = el("div", "msg-body");
    body.append(md(m.text.replace(/^IMPLEMENT\s*/, "").replace(/\n\n\[kuron\] The person (?:pressed "(?:implement"|continue")|put the stage back|asks this again)[\s\S]*$/, "").replace(/\n\n\[kuron\] The person changed the stage by hand[\s\S]*$/, "").replace(/\n\n\[画面の様子[\s\S]*$/, "").replace(/\n\n\[舞台で印を付けたところ\][\s\S]*$/, "").replace(/\n\n\[kuron\] The person attached [\s\S]*$/, "").replace(/\n\n\[kuron\] The stage the person approved [\s\S]*$/, "").replace(/^（画像）$/, "")));
    b.append(body);
    if (Array.isArray(m.images) && m.images.length) {
      const row = el("div", "msg-pics");
      for (const f of m.images) { const img = el("img"); img.alt = ""; img.src = "/api/app/attachment?f=" + encodeURIComponent(f) + "&token=" + encodeURIComponent(token); row.append(img) }
      b.append(row);
    }
    if (m.files?.length) b.append(fileChips(m.files));
    if (/\[画面の様子/.test(m.text)) b.append(el("div", "msg-note", /\[画面の様子（モデルの説明）\]/.test(m.text) ? "画面の様子（モデルの説明。絵はこの Mac の外へ送られました）を添えました" : "画面の様子（ローカルの説明）を添えました"));
    const marks = /\[舞台で印を付けたところ\]\n([\s\S]*?)(\n\n|$)/.exec(m.text);
    if (marks) b.append(el("div", "msg-note", "舞台で印を付けたところ " + marks[1].split("\n").filter((l) => l.startsWith("- ")).length + " 件を添えました"));
    if (/\[kuron\] The person changed the stage by hand/.test(m.text)) b.append(el("div", "msg-note", "手で直したことを添えました"));
    if (/\[kuron\] The person put the stage back/.test(m.text)) b.append(el("div", "msg-note", "舞台を戻したことを添えました"));
    if (/\[kuron\] The person asks this again/.test(m.text)) b.append(el("div", "msg-note", "舞台をこの発言の前に戻して、もう一度頼みました"));
    if (m.stage) b.append(backButton(m.stage, "この発言の前の舞台に戻す"));
    if (/\[kuron\] The stage the person approved /.test(m.text)) b.append(el("div", "msg-note", "舞台を .kuron/stage/ に書き出して添えました"));
    return b;
  }
  if (m.role === "ask" && m.check) return checkNode(m);
  if (m.role === "ask") {
    const b = el("div", "msg ask");
    b.append(el("div", "msg-tag", designerName() + " からの質問"), md(m.text));
    const row = el("div", "ask-options");
    for (const o of m.options || []) {
      const btn = el("button", "btn", o);
      btn.type = "button";
      btn.disabled = !!m.answered;
      btn.onclick = () => answerAsk(m, o);
      row.append(btn);
    }
    b.append(row, el("div", "muted small", m.answered ? "答えました" : "押すとその答えを送ります。ほかの答えは下の欄に書いて送れます"));
    return b;
  }
  if (m.role === "kuron") {
    const b = el("div", "msg kuron");
    b.append(el("div", "msg-tag", "kuron → " + designerName()));
    // what the person did stays in sight; kuron's instructions to the designer fold away
    const cut = m.text.search(/\n+(These are the person's own decisions|Bring the brief|If a change alters|全体を一度見直してください|理由の原文:)/);
    if (cut > 0) {
      b.append(md(m.text.slice(0, cut).replace(/^The person changed the stage by hand in edit mode \((\d+) changes?, in order\):/, "手で直したこと（$1 件）:")));
      const more = el("details", "msg-more");
      more.append(el("summary", "", "設計役への指示"), md(m.text.slice(cut).trim()));
      b.append(more);
    } else if (m.text.length > 600) {
      b.append(md(m.text.slice(0, 280) + "…"));
      const more = el("details", "msg-more");
      more.append(el("summary", "", "全文"), md(m.text));
      b.append(more);
    } else b.append(md(m.text));
    if (m.back) b.append(backButton(m.back, "戻す前の舞台にする"));
    return b;
  }
  const b = el("div", "msg assistant" + (m.error ? " error" : ""));
  b.append(el("div", "msg-who", designerName(m.models)));
  const body = el("div", "msg-body");
  body.append(md(m.text || ""));
  b.append(body);
  if (m.steps?.length) b.append(stepList(m.steps));
  if (m.tools?.length) b.append(toolChips(m.tools));
  if (m.tasks?.length) b.append(taskRows(m.tasks));
  if (m.other?.length) b.append(el("div", "msg-warn", otherModel(m.other)));
  for (const n of m.notes || []) b.append(el("div", "msg-warn", n));
  if (m.outside?.length && !SITE) b.append(outsideNode(m.outside));
  if (m.error) b.append(el("div", "msg-error", m.error));
  if (m.error && last && !SITE && !S.conversation?.busy) b.append(afterError());
  if (m.text) { const c = copyButton(() => m.text || "", "コピー"); c.classList.add("msg-copy"); c.title = "この発言をコピー"; b.append(c); }
  if (m.usage) { const u = m.usage; b.append(el("div", "msg-usage", `入力 ${fmt((u.in || 0) + (u.cacheWrite || 0))} · 出力 ${fmt(u.out || 0)} · キャッシュ ${fmt(u.cacheRead || 0)}${u.cost ? " · $" + u.cost.toFixed(3) : ""}`)); }
  return b;
}
const inLang = (s) => (window.KuronI18n ? window.KuronI18n.text(s) : s); // a word that is put together with others here
function toolChips(tools) {
  const box = el("details", "tools");
  const counts = {};
  for (const t of tools) counts[t.name] = (counts[t.name] || 0) + 1;
  box.append(el("summary", "", "使った道具: " + Object.entries(counts).map(([n, k]) => inLang(toolWord(n)) + (k > 1 ? " ×" + k : "")).join(", ")));
  for (const t of tools) box.append(el("div", "tool-line", t.name + " " + t.input));
  return box;
}
const otherModel = (names) => "頼んだモデルと違うモデルが答えました: " + names.join("・");
// The designer's agents (ultracode), one line each: its name, how far it is, and what it used. A workflow stands over its
// own agents. An agent's model is named under it when it is not the one that was asked for.
const TASK_STATE = { waiting: ["待ち", ""], running: ["進行中", "writing"], completed: ["完了", "ok"], failed: ["失敗", "diff"], stopped: ["止まった", "blocked"], unknown: ["終わり方は不明", ""] };
const clock = (s) => { const n = Math.round(s), two = (x) => String(x).padStart(2, "0"); return (n < 3600 ? "" : Math.floor(n / 3600) + ":") + (n < 3600 ? Math.floor(n / 60) : two(Math.floor(n / 60) % 60)) + ":" + two(n % 60) };
function taskRows(tasks) {
  const box = el("div", "tasks"), each = tasks.flatMap((t) => t.agents || [t]), counts = {};
  for (const x of each) counts[x.state] = (counts[x.state] || 0) + 1;
  const sum = el("div", "tasks-sum", `担当 ${each.length} 件`);
  for (const s of new Set([...Object.keys(TASK_STATE), ...Object.keys(counts)])) if (counts[s]) sum.append(" · ", el("span", "", TASK_STATE[s]?.[0] ?? s), " " + counts[s]);
  box.append(sum, ...["トークン", "道具", "時間"].map((x) => el("span", "tasks-head", x)));
  const row = (x, name, cls = "") => {
    const [word, dot] = TASK_STATE[x.state] || [x.state, ""], r = el("div", "task" + cls), n = el("span", "task-name", name);
    n.title = name;
    r.append(el("i", "dot " + dot), n, el("span", "task-state", word));
    for (const v of x.tokens == null ? ["", "", ""] : [fmt(x.tokens), x.tools ?? 0, clock(x.seconds ?? 0)]) r.append(el("span", "task-num", v));
    if (x.other) r.append(el("span", "task-other", "違うモデル: " + x.other.join("・")));
    return r;
  };
  for (const t of tasks) {
    box.append(row(t, t.name || t.id, t.agents ? " of" : ""));
    for (const a of t.agents || []) box.append(row(a, (a.phase ? a.phase + ": " : "") + (a.label || "#" + a.n), " in"));
  }
  return box;
}
// Only someone who is at the end of the conversation follows what comes; who has gone up to read stays there.
const atEnd = (list) => list.scrollHeight - list.scrollTop - list.clientHeight < 60;
const toEnd = (list) => (list.scrollTop = list.scrollHeight);
let drawn = null; // the conversation that is in sight
function renderChat() {
  const list = $("messages"), id = S.conversation?.id, stay = id === drawn && !atEnd(list) ? list.scrollTop : null;
  drawn = id;
  list.textContent = "";
  const msgs = S.conversation?.messages || [];
  if (!msgs.length) list.append(el("div", "chat-empty", "作りたいもの、確かめたいこと、読みたい論文の実験などを書いてください。AI はまず舞台の上で演じて見せ、あなたが「実装に進む」を押すまでコードは作りません。"));
  if (msgs.length) {
    // the whole conversation as text, for pasting elsewhere
    const who = { user: "あなた", assistant: "設計役", kuron: "kuron", ask: "質問" };
    const all = copyButton(() => msgs.map((m) => `【${who[m.role] || m.role}】\n${String(m.text || "").replace(/\n\n\[kuron\] The person attached [\s\S]*$/, "")}`).join("\n\n"), "会話をコピー");
    all.classList.add("chat-copy");
    list.append(all);
  }
  msgs.forEach((m, k) => {
    if (m.role === "ask") m.answered ||= msgs.slice(k + 1).some((x) => x.role === "user");
    list.append(messageNode(m, k === msgs.length - 1));
  });
  const busy = !!(S.conversation?.busy || streaming);
  if (busy) list.append(streamNode());
  $("busy").hidden = !busy;
  // hand edits not sent yet: the conversation waits until the person sends them (one turn for all of them)
  const pending = S.conversation?.handEdits || [];
  renderPending(pending, busy);
  $("ask").disabled = pending.length > 0;
  $("ask").placeholder = pending.length ? "先に、手で直したことを送ってください" : busy && !SITE ? "返答を待たずに書けます（Enter で順番に並べる、Esc で返答を止める）" : "要望・直してほしいところ（Enter で送る、Shift+Enter で改行）";
  $("composer").classList.toggle("locked", pending.length > 0);
  $("send").disabled = (busy && SITE) || pending.length > 0;
  $("send").textContent = busy && !SITE ? "次に送る" : "送る";
  $("send").title = busy && !SITE ? "今の返答が終わったら送ります" : "";
  renderQueue(busy);
  // a stage someone else shared is not implemented as it is: the person takes it in first
  const shared = !!S.conversation?.shared;
  $("implement").disabled = busy || pending.length > 0 || shared;
  $("implement").title = shared ? "共有された舞台は、自分の舞台として取り込んでから実装に進めます" : "今の舞台で実装を始める（確かめてから始まります）";
  renderSharedBar();
  renderReverseBar();
  renderPlaying();
  if (stay === null) toEnd(list);
  else list.scrollTop = stay;
  renderAttachLine();
  renderReads();
}
// What a model plays on a stage now: a press, a timer's or the person's, or the scenarios. It can take as long as its
// thinking depth allows, and the next press waits for it, so it is in sight whatever is open, with a stop of its own.
const PLAYS = { press: "操作", check: "筋書き" };
function renderPlaying() {
  const now = Object.keys(PLAYS).filter((k) => (S.playing || []).some((x) => x.what === k));
  $("playing").hidden = !now.length;
  if (now.length) $("playing-what").textContent = now.map((k) => PLAYS[k]).join("と") + "を演じています";
}
function streamNode() {
  const live = streaming || { text: "", tools: [] };
  const b = el("div", "msg assistant live");
  b.id = "live";
  const who = el("div", "msg-who", designerName()), run = panel.run("reply", S.conversation?.id);
  who.append(" · ", el("span", "live-state", inLang(stateWord(run) || "考えています")));
  b.append(who);
  const body = el("div", "msg-body");
  body.append(md(live.text || "…"));
  b.append(body);
  if (live.tools.length) b.append(toolChips(live.tools));
  if (live.tasks?.length) b.append(taskRows(live.tasks));
  return b;
}
function updateStream() {
  const old = $("live");
  if (!old) return renderChat();
  const at = old.querySelector(".tasks")?.scrollTop, now = streamNode(), list = $("messages"), follow = atEnd(list);
  old.replaceWith(now);
  if (at) now.querySelector(".tasks").scrollTop = at; // a long list stays where the person was reading it
  if (follow) toEnd(list);
}
function renderAttachLine() {
  const v = S.vision,
    line = $("attach-line");
  if (!v?.running) {
    line.hidden = true;
    return;
  }
  line.hidden = false;
  const label = { all: "毎コマ画像", changes: "変化したコマだけ画像", "local-text": sentAway(v) ? "モデルの説明（文字）" : "ローカルの説明（文字）", "local-only": "この Mac の中だけ" }[v.mode];
  line.textContent = `録画中 · ${label} · Opus が見るのは「vision_frames」を呼んだときだけ${v.mode === "local-text" ? "（発言には最新の説明を添えます）" : ""}`;
}
// pictures put in the conversation: chosen, pasted or dropped, made smaller here, sent with the next message
let pics = [], files = []; // files: { name, bytes, data }
const FILE_MOST = 12e6;
function renderPics() {
  const box = $("pics");
  box.textContent = "";
  box.hidden = !pics.length && !files.length;
  files.forEach((f, i) => {
    const c = el("span", "file-chip"), x = el("button", "link", "✕");
    x.type = "button"; x.title = "外す"; x.onclick = () => { files.splice(i, 1); renderPics() };
    c.append(el("span", "task-name", f.name), x); box.append(c);
  });
  pics.forEach((u, i) => {
    const f = el("figure", "pic");
    const img = el("img"); img.src = u; img.alt = "";
    const x = el("button", "pic-x", "✕"); x.type = "button"; x.title = "外す"; x.onclick = () => { pics.splice(i, 1); renderPics() };
    f.append(img, x); box.append(f);
  });
}
// pictures are made smaller and shown; any other file goes as it is
async function addFiles(given) {
  const all = [...given], other = all.filter((f) => !/^image\/(?!svg)/.test(f.type));
  await addPictures(all.filter((f) => !other.includes(f)));
  if (!other.length) return;
  if (SITE) return toast("ここで添えられるのは画像だけです");
  for (const f of other) {
    if (files.length >= 6) { toast("一度に添えられるファイルは 6 件までです"); break }
    if (!f.size) { toast(`「${f.name}」は空か、フォルダです。フォルダは「＋ 読むフォルダ」で足せます`); continue }
    if (f.size > FILE_MOST) { toast(`「${f.name}」は大きすぎます（1 件 12 MB まで）。フォルダごと読ませることはできます`); continue }
    const data = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ok(null); r.readAsDataURL(f) });
    if (data) files.push({ name: f.name, bytes: f.size, data: String(data).replace(/^data:[^,]*,/, "data:application/octet-stream;base64,") }); else toast(`「${f.name}」を読めませんでした`);
  }
  renderPics();
}
// the folders the designer may read beside the open one: always in sight, taken away with one press
function renderReads() {
  const box = $("reads"), list = S.conversation?.reads || [];
  box.replaceChildren();
  box.hidden = !list.length;
  $("attach-folder").hidden = SITE || !!S.conversation?.shared;
  if (!list.length) return;
  box.append(el("span", "muted", "ほかに読めるフォルダ"));
  for (const p of list) {
    const c = el("span", "file-chip"), x = el("button", "link", "✕"), n = el("span", "task-name", p.split("/").filter(Boolean).at(-1) || p);
    x.type = "button"; x.title = "読めないように戻す"; x.onclick = () => changeReads({ remove: p });
    n.title = p;
    c.append(n, x); box.append(c);
  }
}
async function changeReads(change) {
  try {
    await api("/api/app/reads", change);
    await refresh();
    if (change.add) toast(S.conversation?.busy ? "次の返答から読めます（書き換えはできません）" : "読めるようにしました（書き換えはできません）");
  } catch (e) { toast(e.message) }
}
async function addPictures(files) {
  for (const file of [...files].filter((f) => /^image\//.test(f.type)).slice(0, 6 - pics.length)) {
    const url = await new Promise((ok) => {
      const im = new Image();
      im.onload = () => {
        const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas");
        c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
        c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
        ok(c.toDataURL("image/jpeg", 0.88)); URL.revokeObjectURL(im.src);
      };
      im.onerror = () => ok(null);
      im.src = URL.createObjectURL(file);
    });
    if (url) pics.push(url);
  }
  renderPics();
}
const copilotDialog = $("copilot-transfer");
if (SITE) $("choose-copilot").hidden = true;
$("choose-copilot").onclick = () => { $("settings-form").cloudModel.value = "Microsoft Copilot"; };
$("m365-settings").hidden = SITE;
$("m365-designer").onclick = () => { $("settings-form").cloudModel.value = "Microsoft 365 Copilot"; };
$("m365-event").onclick = () => { $("settings-form").eventModel.value = "Microsoft 365 Copilot"; };
$("m365-forget").onclick = async () => {
  try { await api("/api/app/m365/signout",{}); $("m365-info").textContent = "認証情報を消去しました。"; }
  catch(e) { $("m365-info").textContent = e.message; }
};
$("m365-login").onclick = () => {
  const url="https://microsoft.com/devicelogin";
  if (native) ask("openURL",{url}); else window.open(url,"_blank","noopener");
};
function syncCopilot(transfer) {
  if (!transfer) {
    if (copilotDialog.open) copilotDialog.close();
    $("copilot-prompt").value = $("copilot-answer").value = "";
    delete copilotDialog.dataset.id;
    delete copilotDialog.dataset.failed;
    $("m365-message").textContent = "";
    return;
  }
  if (copilotDialog.dataset.id !== transfer.id) {
    copilotDialog.dataset.id = transfer.id;
    $("copilot-prompt").value = transfer.prompt;
    $("copilot-answer").value = "";
    $("copilot-status").textContent = "";
  }
  const st=transfer.status, active=!!st && !st.error;
  $("copilot-title").textContent=st?"Microsoft 365 Copilot":"Microsoft Copilot";
  $("copilot-manual").hidden=active;
  $("copilot-apply").hidden=active;
  $("m365-progress").hidden=!active;
  $("m365-login").hidden=!st?.code;
  $("m365-message").textContent=st?.code ? "組織のアカウントでサインインし、コード "+st.code+" を入力してください。完了後に依頼を送信します。" : st?.sending ? "回答を待っています…" : "接続しています…";
  if (st?.error && copilotDialog.dataset.failed!==transfer.id) {
    copilotDialog.dataset.failed=transfer.id;
    $("copilot-status").textContent=st.error+" 手動で回答を取り込むか、キャンセルしてください。";
    $("copilot-answer").value=st.answer||"";
  }
  if (!copilotDialog.open) copilotDialog.showModal();
}
async function copilotAction(action) {
  const id = copilotDialog.dataset.id;
  try {
    if (action === "open") {
      const field = $("copilot-prompt");
      try { await navigator.clipboard.writeText(field.value); }
      catch {
        field.focus(); field.select();
        if (!document.execCommand("copy")) throw Error("⌘C でコピーし、Microsoft Copilot を開いてください。");
      }
    }
    await api("/api/app/copilot",{id,action,answer:action==="apply"?$("copilot-answer").value:undefined});
    if (action !== "open") { streaming = null; await refresh(); }
    else $("copilot-status").textContent = "コピーしました。Copilot で ⌘V を押して送信します。";
  } catch(e) { $("copilot-status").textContent = e.message; }
}
for(const action of ["open","apply","cancel"]) $("copilot-"+action).onclick=()=>copilotAction(action);
copilotDialog.oncancel=e=>{e.preventDefault();copilotAction("cancel")};

async function sendMessage(implement = false) {
  const t = $("ask").value;
  if (!t.trim() && !implement && !pics.length && !files.length) return;
  const busy = S.conversation?.busy || streaming;
  if (busy && (SITE || implement)) return toast("前の返答を待っています"); // the words stay in the box
  recall = null;
  if (busy) {
    const sending = pics, given = files;
    $("ask").value = ""; pics = []; files = []; renderPics();
    try { await api("/api/app/send", { text: t, images: sending, ...(given.length ? { files: given } : {}), queue: true }); await refresh() } catch (e) { $("ask").value = t; pics = sending; files = given; renderPics(); toast(e.message) }
    return;
  }
  toEnd($("messages"));
  const sending = pics, given = files; pics = []; files = []; renderPics();
  try {
    streaming = { text: "", tools: [] };
    $("ask").value = "";
    // An empty "Implement this" is said in the page's language, so the designer keeps answering in the person's language.
    const said = !t.trim() && implement && window.KuronI18n ? window.KuronI18n.text("今の舞台の内容で実装して") : t;
    await api("/api/app/send", { text: said, implement, images: sending, ...(given.length ? { files: given } : {}) });
    await refresh();
  } catch (e) {
    $("ask").value = t;
    pics = sending; files = given; renderPics();
    streaming = null;
    toast(e.message);
    renderChat();
  }
}
// what the person wrote while a reply was coming: it goes when the reply ends, together and in this order. After a stop, a
// failure or a question it waits for the person: sent, put back in the box to change, or dropped.
const HELD = { stopped: "返答を止めたので、送らずに待っています", failed: "返答が終わらなかったので、送らずに待っています", asked: "質問が来たので、送らずに待っています", elsewhere: "ほかの会話を開いていたので、送らずに待っています", edits: "手で直したことがあるので、送らずに待っています" };
function renderQueue(busy) {
  const list = S.conversation?.queue || [], held = S.conversation?.queueHeld, box = $("queue");
  box.hidden = !list.length;
  box.replaceChildren();
  if (!list.length) return;
  const act = (body) => api("/api/app/queue", body).then(refresh, (e) => toast(e.message));
  const button = (label, fn, cls = "link") => { const b = el("button", cls, label); b.type = "button"; b.onclick = fn; return b };
  const head = el("div", "queue-head");
  head.append(el("b", "", held ? HELD[held] || HELD.failed : "今の返答が終わったら送ります"), el("span", "muted", `${list.length} 件`));
  if (held) head.append(button("まとめて送る", () => act({ action: "send" }), "btn"));
  head.querySelector(".btn")?.toggleAttribute("disabled", busy);
  const ol = el("ol");
  for (const q of list) {
    const li = el("li"), x = el("span", "queue-text task-name", q.text || (q.images?.length ? "（画像）" : "（ファイル）"));
    x.title = q.text;
    li.append(x);
    if (q.images?.length) li.append(el("span", "muted", `画像 ${q.images.length} 枚`));
    if (q.files?.length) li.append(el("span", "muted", `ファイル ${q.files.length} 件`));
    if (!q.images?.length && !q.files?.length) li.append(button("書き直す", async () => { const a = $("ask"); a.value = [q.text, a.value].filter((v) => v.trim()).join("\n\n"); await act({ action: "drop", id: q.id }); a.focus() }));
    li.append(button("消す", () => act({ action: "drop", id: q.id })));
    ol.append(li);
  }
  box.append(head, ol);
}
// ↑ in an empty box brings back what the person said before, ↓ goes forward again
let recall = null;
const plain = (text) => String(text || "").replace(/^IMPLEMENT\s*/, "").replace(/\n\n\[(kuron|画面の様子|舞台で印を付けたところ)[\s\S]*$/, "").trim();
function recallWords(step) {
  const a = $("ask");
  if (recall ? a.value !== recall.shown : a.value) return false; // changed since: the arrows move in the text as usual
  const all = [...new Set((S.conversation?.messages || []).filter((m) => m.role === "user" && !m.from).map((m) => plain(m.text)).filter(Boolean).reverse())];
  const at = (recall ? recall.at : -1) + step;
  if (at < -1 || at >= all.length) return !!recall;
  a.value = at < 0 ? "" : all[at];
  recall = at < 0 ? null : { at, shown: a.value };
  a.setSelectionRange?.(a.value.length, a.value.length);
  return true;
}
// the bar over the request box while hand edits wait: what they are, a word to add, and the one press that sends them
function renderPending(pending, busy) {
  const box = $("pending");
  box.hidden = !pending.length;
  if (!pending.length) {
    box.textContent = "";
    return;
  }
  if (box.dataset.n === String(pending.length) && box.dataset.busy === String(busy) && box.firstChild) return;
  box.dataset.n = String(pending.length);
  box.dataset.busy = String(busy);
  const said = box.querySelector(".pending-note")?.value || "";
  box.textContent = "";
  const head = el("div", "pending-head");
  head.append(el("b", "", `手で直したこと ${pending.length} 件が、まだ AI に届いていません`));
  const list = el("details", "pending-list");
  list.append(el("summary", "", "中身を見る"));
  const ol = el("ol");
  for (const n of pending) ol.append(el("li", "", n.replace(/^\[[^\]]*\]\s*/, "")));
  list.append(ol);
  const note = el("input", "pending-note");
  note.placeholder = "ひとこと添える（任意。例: ボタンを上にしたので順番も直して）";
  note.value = said;
  const go = el("button", "btn primary", "これまでの編集を送る");
  go.type = "button";
  go.disabled = busy;
  go.onclick = () => tellEdits(note.value);
  note.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      if (!go.disabled) tellEdits(note.value);
    }
  });
  const row = el("div", "pending-row");
  row.append(note, go);
  box.append(head, list, row, el("div", "muted small", busy ? "返答が終わってから送れます" : "まとめて 1 回で送ります（設計役 1 ターン分）。送るまで、会話の欄と「実装に進む」は止まります。"));
}
async function answerAsk(m, option) {
  try {
    await api("/api/app/send", { text: `「${m.text.length > 80 ? m.text.slice(0, 79) + "…" : m.text}」への答え: ${option}` });
    await refresh();
  } catch (e) {
    toast(e.message);
  }
}
async function newConversation() {
  if (!S?.folder) return;
  if (editingOpen) await closeEdit();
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
  $("edit-btn").disabled = !S.world?.data?.screens?.length && !editingOpen;
  $("scene-sub").textContent = "";
  const tabs = $("view-tabs");
  tabs.textContent = "";
  tabs.hidden = views.length < 2;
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
  const shown = views[view];
  const conv = S.conversation?.id || "";

  // screens already on the stage are drawn again in place when the world changes, as the browser version does (face.set);
  // building them anew would jump the stage back to the top and drop what is being typed in a page.
  if (shown?.type === "screen" && area.firstElementChild?.classList.contains("screens") && area.firstElementChild.dataset.conv === conv) {
    face.set({ ir: window.KuronFace.faceIR(S.world.data), state: S.world.view });
  } else {
    area.textContent = "";
    if (!views.length) {
      area.append(el("div", "stage-empty", "まだ舞台は空です。左の会話で作りたいものを伝えると、AI が部品を組み合わせてここで演じます。アプリの画面だけでなく、AI の内部・通信・状態・構造・波形・空間なども、それぞれに合う型で表示します。"));
    } else {
      if (shown.type === "screen") {
        renderScreens(area);
        if (area.firstElementChild) area.firstElementChild.dataset.conv = conv;
      } else {
        renderView(area, shown);
      }
      if (shown.computed) area.append(el("div", "v-computed", "このデータは部品から kuron が計算しています（判断を替えてもクラウドは呼びません）"));
    }
  }
  fitSoon();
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
// why the fast mode left a press to the playing model, in the page's words (kuron's own reasons, nothing guessed)
const FAST_WHY = { "no playbook yet": "演じ方の候補を準備中", "not in the playbook": "候補にない動き", "needs exactness": "計算や照合が要る動き", "d1-3B not running yet": "d1-3B が起きるところ", "not sure enough": "d1-3B の確からしさが足りない", "none of the ways": "候補のどれにも当たらない" };
const fastWhy = (t) => `演じるモデルが演じました（${FAST_WHY[t.reason] || (String(t.reason || "").startsWith("the hand refused") ? "候補が今の状態に合わない" : "高速モードでは扱えない動き")}）`;
function reportPress(r) {
  // a declared rule that could not be played: said first, in kuron's own words for the reason (the rule's, in English)
  if (r?.ruleFailed) return toast(`決まりを実行できませんでした（${r.ruleFailed}）。演じるモデルが代わりに演じました。次の発言で設計役に伝えます`);
  if (r?.other) toast(otherModel(r.other));
  else if (r?.fast?.model === "rule") toast(`決まりで実行（${r.fast.way}・${r.ms || 0} ミリ秒）`);
  else if (r?.fast) toast(`d1-3B が判断（${r.fast.way}・確からしさ ${r.fast.confidence}・${((r.ms || 0) / 1000).toFixed(1)} 秒）`);
  else if (r?.fastTried) toast(fastWhy(r.fastTried));
}
function renderScreens(area) {
  const box = el("div", "screens kface");
  area.append(box);
  if (!window.KuronFace) return box.append(el("div", "v-error", "画面の描画部品を読み込めませんでした"));
  const { createFace, faceIR } = window.KuronFace;
  face = createFace({
    root: box,
    T: (k) => (window.KuronI18n ? window.KuronI18n.t(k) : k),
    onScene: (value, st) => { api("/api/app/scene-status", { value, ...st }).catch(() => {}); },
    onPress: async (ev) => {
      try {
        const r = await api("/api/app/event", ev);
        reportPress(r);
      } catch (e) {
        toast(e.message);
      }
      return null;
    },
    // A press on a page the designer wrote, or on a moving stage, comes here (the face drops it when there is no onLive).
    onLive: async (ev) => {
      try {
        const r = await api("/api/app/event", ev);
        reportPress(r);
        return r;
      } catch (e) {
        toast(e.message);
      }
    },
    onError: (e) => toast(e.message),
  });
  face.set({ ir: faceIR(S.world.data), state: S.world.view, ...(editor?.tool ? { editing: editor.tool } : {}) });
}
// A model asked to see the stage (app/look.js draws it). As the person has it in front of them; one screen by itself, or a
// stage that is out of sight now, is drawn aside from the same data, and nothing the person sees moves.
async function lookNow({ conv, screen = null, picture = true }) {
  const { lookAt } = await import("./look.js");
  await refresh();
  if (S.conversation?.id !== conv) throw Error("another conversation is open now");
  const settle = () => Promise.race([new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))), new Promise((ok) => setTimeout(ok, 200))]);
  const most = picture ? 1280 : 0;
  if (!screen && !homeOpen) {
    await settle();
    const area = $("view-area"), root = area.querySelector(":scope > .screens") || area, v = stageViews()[view];
    return { view: root === area ? `the view "${v?.title || v?.type || ""}"` : "the stage as the person has it open", ...(await lookAt(root, { most })) };
  }
  const { createFace, faceIR } = window.KuronFace, aside = el("div", "look-aside"), box = el("div", "screens kface");
  aside.append(box);
  document.body.append(aside);
  const drawn = createFace({ root: box, T: (k) => (window.KuronI18n ? window.KuronI18n.t(k) : k) });
  try {
    drawn.set({ ir: faceIR(S.world.data), state: S.world.view });
    if (screen) {
      const d = drawn.devices().find((x) => x.screens.includes(screen));
      if (!d) throw Error("that screen is on no device");
      drawn.set({ only: [d.key], screens: { [d.key]: screen } });
    }
    await settle();
    return { view: screen ? `the screen "${screen}", drawn by itself` : "every device's first screen, drawn by itself", ...(await lookAt((screen && box.querySelector("[data-dev]")) || box, { most })) };
  } finally {
    drawn.reset();
    aside.remove();
  }
}
// The whole stage at once: drawn as wide as it needs and scaled down until all of it is in sight. By itself only in a
// narrow window; the button says otherwise for as long as the window is open. Never while the stage is edited by hand.
let fit = null; // true / false: the person's word
const fits = () => (fit ?? window.matchMedia?.("(max-width: 1100px)").matches ?? false) && !editingOpen;
function fitStage() {
  const area = $("view-area"), box = area.querySelector(":scope > .screens"), on = fits() && !!box;
  $("fit-btn").hidden = !S?.world?.data?.screens?.length || editingOpen;
  $("fit-btn").classList.toggle("on", on);
  $("fit-btn").setAttribute("aria-pressed", String(on));
  if (!box) return;
  const at = [area.scrollTop, area.scrollLeft];
  box.style.transform = box.style.width = box.style.height = "";
  area.classList.toggle("fitted", false);
  if (on) {
    const cs = getComputedStyle(area), W = area.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0), H = area.clientHeight - parseFloat(cs.paddingTop || 0) - parseFloat(cs.paddingBottom || 0);
    const tall = (k) => { box.style.width = W / k + "px"; return box.scrollHeight * k };
    if (W > 0 && H > 0 && tall(1) > H + 1) {
      let lo = 0.3, hi = 1;
      for (let i = 0; i < 7; i++) { const mid = (lo + hi) / 2; tall(mid) <= H ? (lo = mid) : (hi = mid) }
      tall(lo);
      box.style.transformOrigin = "0 0";
      box.style.transform = `scale(${lo})`;
      area.classList.toggle("fitted", tall(lo) <= H + 1);
    } else box.style.width = "";
  }
  [area.scrollTop, area.scrollLeft] = at;
}
let fitting = 0;
const fitSoon = () => { window.cancelAnimationFrame(fitting); fitting = window.requestAnimationFrame(fitStage) };
if (window.ResizeObserver) new ResizeObserver(fitSoon).observe($("view-area"));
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
const STATE_LABEL = { queued: "待ち", running: "書いている/確かめ中", passed: "確かめに通過", "needs-cloud": "クラウドへ", failed: "失敗", stopped: "止めた", undone: "戻した" };
const PHASE_LABEL = { created: "作成", writing: "書いている", checking: "確かめ中", "check-failed": "確かめで失敗", unusable: "使えない返答", passed: "確かめに通過", "needs-cloud": "クラウドへ", revised: "版を更新", restarted: "作り直し", stopped: "止めた", failed: "失敗", undone: "戻した" };
const PHASE_CLASS = { writing: "writing", checking: "checking", "check-failed": "diff", passed: "ok", "needs-cloud": "blocked", restarted: "rev", revised: "rev" };
let oldOpen = false;
// The right column can be folded away for a wider stage. What waits for the person there is counted on the button that
// brings it back; while the stage is edited its panel is needed, so it stands.
let folded = localStorage.getItem("kuron.fold") === "1";
function foldMonitor(on) {
  folded = on;
  try { localStorage.setItem("kuron.fold", on ? "1" : "0") } catch {}
  renderMonitor();
}
function renderMonitor() {
  const jobs = S.jobs || [], waits = jobs.filter((j) => ["needs-cloud", "failed"].includes(j.state)).length, runs = jobs.filter((j) => ["queued", "running"].includes(j.state)).length;
  $("monitor").hidden = folded && !editingOpen;
  $("monitor-open").hidden = !folded || editingOpen;
  $("monitor-badge").hidden = !waits && !runs;
  $("monitor-badge").textContent = String(waits || runs);
  $("monitor-badge").classList.toggle("waits", waits > 0);
  $("monitor-fold").hidden = editingOpen;
  for (const b of document.querySelectorAll("#mon-tabs .tab")) b.classList.toggle("on", b.dataset.tab === tab);
  $("jobs-pane").hidden = tab !== "jobs";
  $("vision-pane").hidden = tab !== "vision";
  $("design-pane").hidden = tab !== "design";
  document.querySelector('#mon-tabs [data-tab="design"]').hidden = !editingOpen;
  renderJobs();
  renderVision();
  if (tab === "design") renderDesign();
}
// The stage that "implement" was pressed on: what the jobs are written from and what "passed" does and does not say.
const when = (at) => new Date(at).toLocaleString(undefined, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
function renderBasis() {
  const b = S.conversation?.basis, box = $("basis");
  box.hidden = !b;
  box.replaceChildren();
  if (!b) return;
  const head = el("div", "basis-head");
  head.append(el("b", "", "基準の舞台"), el("span", "", `${when(b.at)} に「実装に進む」を押した時の舞台`));
  box.append(head, el("div", "muted", `画面 ${b.screens}・決まり ${b.rules}・確かめの表 ${b.tables}（.kuron/stage/ に書き出してあります）`));
  if (b.changed) box.append(el("div", "msg-warn", "今の舞台は、この基準から変わっています。変えた分は、もう一度「実装に進む」を押すまで実装に入りません。"));
  box.append(el("div", "muted small", "「確かめに通過」は、あなたが許可したコマンドが通ったという意味です。舞台との見た目の違いや、コマンドが見ていない動きまでは確かめていません。"));
}
// the tables of presses kept with the stage, played again on a copy: no model is called and the stage does not move
let played = null; // { of: the stage they were played on, tables }
function renderTables() {
  const box = $("tables"), kept = S.world?.data?.probes || [], of = JSON.stringify([S.conversation?.id, kept.map((t) => t.name)]);
  box.hidden = !kept.length || SITE;
  box.replaceChildren();
  if (box.hidden) return;
  if (played?.of !== of) played = null;
  const head = el("div", "tables-head"), go = el("button", "btn small-btn", "もう一度流す");
  go.type = "button";
  go.title = "残した押し方を、舞台の写しで最初から押し直して、期待した値になるか見ます。舞台は動かず、モデルも呼びません";
  go.onclick = async () => { go.disabled = true; try { played = { of, tables: (await api("/api/app/tables/play", {})).tables } } catch (e) { toast(e.message) } renderTables() };
  head.append(el("b", "", `舞台の確かめの表 ${kept.length} 件`), go);
  const ul = el("ul");
  kept.forEach((t, i) => {
    const r = played?.tables[i], li = el("li", r ? "table-" + r.state : "");
    li.append(el("span", "task-name", t.name), " ", el("span", "muted", `押す操作 ${(t.presses || []).length}`));
    if (r) li.append(" ", el("b", "", r.state === "holds" ? "そのとおり動いた" : r.state === "left" ? "時間切れで流していない" : "食い違った"));
    if (r?.problem) li.append(el("div", "jd-error task-name", r.problem));
    ul.append(li);
  });
  box.append(head, ul);
}
function renderJobs() {
  renderBasis();
  renderTables();
  const jobs = S.jobs || [];
  const counts = {};
  for (const j of jobs) counts[j.state] = (counts[j.state] || 0) + 1;
  $("jobs-summary").textContent = jobs.length ? Object.entries(counts).map(([k, v]) => (STATE_LABEL[k] || k) + " " + v).join(" · ") : `まだ実装の単位はありません。「実装に進む」を押すと、ここに実装役（${S.settings.localModel}）の作業と、あなたが許可したコマンドで確かめた結果が並びます。`;
  // the jobs of this conversation; the folder's other conversations' jobs only when asked
  if (S.jobsOther || S.settings.jobsAll) {
    const t = el("button", "link-btn small", S.settings.jobsAll ? "この会話の分だけ表示" : `このフォルダのほかの会話の分（${S.jobsOther}）も表示`);
    t.type = "button";
    t.onclick = async () => { await api("/api/app/settings", { jobsAll: !S.settings.jobsAll }); await refresh(); };
    $("jobs-summary").append(document.createElement("br"), t);
  }
  const list = $("jobs");
  list.textContent = "";
  // the ones handed over before this basis stand apart: they were written from an earlier stage, or for something else
  const since = S.conversation?.basis?.at, before = since ? jobs.filter((j) => j.created < since) : [];
  const old = el("details", "jobs-old");
  old.open = oldOpen;
  old.ontoggle = () => (oldOpen = old.open);
  old.append(el("summary", "", `前の基準の分 ${before.length} 件`));
  for (const j of jobs) {
    const b = el("button", "job" + (j.id === selectedJob ? " on" : ""));
    b.type = "button";
    const top = el("div", "job-top");
    top.append(el("span", "dot " + (j.state === "passed" ? "ok" : j.state === "needs-cloud" ? "blocked" : j.state === "running" ? "writing" : j.state === "failed" ? "diff" : "")), el("span", "job-goal", j.goal), el("span", "badge " + (j.state === "passed" ? "ok" : j.state === "needs-cloud" ? "blocked" : j.state === "running" ? "writing" : ""), STATE_LABEL[j.state] || j.state));
    b.append(top, el("div", "job-sub", `${when(j.created)} · 版 ${j.revision} · ${j.attempt} 回目 · ${j.check}`));
    b.onclick = () => {
      selectedJob = j.id;
      renderJobs();
      loadJob(j.id);
    };
    (before.includes(j) ? old : list).append(b);
  }
  if (before.length) list.append(old);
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
    box.append(el("div", "jd-title", s.goal), el("div", "jd-sub", `${STATE_LABEL[s.state] || s.state} · 版 ${s.revision} · ${s.attempt} 回目 · 確かめ方「${s.check}」${s.local ? ` · 実装役 ${s.local.model}${s.local.effort ? `（深さ ${s.local.effort}）` : ""}` : ""} · ${d.files.join(", ")}`));
    if (s.needs) {
      const n = el("div", "jd-needs");
      n.append(el("b", "", s.state === "needs-cloud" ? "クラウドの判断が要ります: " : "理由: "), document.createTextNode(s.needs.reason + (s.needs.lastError ? " — " + s.needs.lastError : "")));
      box.append(n);
    }
    if (s.local?.other) box.append(el("div", "msg-warn", otherModel(s.local.other)));
    if (s.lastCheck?.firstError) box.append(el("div", "jd-error", "最後の確かめで出たエラー: " + s.lastCheck.firstError));
    if (s.changed) box.append(el("div", "jd-ok", "通過 · " + s.changed.map((c) => `${c.path} +${c.added} −${c.removed}`).join(", ")));
    if (s.goalCheck) box.append(el("div", s.goalCheck.passing ? "jd-ok" : "jd-error", `全体の確かめ「${s.goalCheck.check}」: ` + (s.goalCheck.passing ? "通っています" : "まだ通りません。" + (s.goalCheck.firstError || ""))));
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
    btn("差分を見る", () => showDiff(id, s.state));
    btn("確かめの出力", () => showLog(id));
    // what a passed job made, in the person's own browser: the real thing beside the stage
    if (s.state === "passed" && !SITE) for (const f of d.files.filter((x) => /\.html?$/i.test(x)).slice(0, 3)) btn(`${f.split("/").at(-1)} をブラウザで開く`, () => api("/api/app/job/open", { id, path: f }).catch((e) => toast(e.message)));
    // (one that waits for the designer too: left waiting, it holds back the jobs after it and the look at the whole)
    if (!["passed", "failed", "stopped", "undone"].includes(s.state)) btn("止める", async () => (await api("/api/app/job/stop", { id }), refresh()));
    if (s.state === "passed") btn("元に戻す", async () => (await api("/api/app/job/undo", { id }), refresh()));
    box.append(row);
  } catch (e) {
    box.textContent = e.message;
  }
}
// what the check's command printed the last time it ran, passed or not
async function showLog(id) {
  try {
    const r = await api("/api/app/job/log?id=" + id), pre = $("diff-body");
    $("diff-title").textContent = "確かめの出力";
    pre.replaceChildren();
    if (r.text == null) pre.append(el("div", "", inLang("まだ一度も確かめていません。")));
    else pre.append(el("div", "log-head", `$ ${r.run ?? r.check}\n` + inLang(`（版 ${r.revision}・${r.attempt} 回目・終了コード ${r.exit ?? "なし"}${r.cut ? `・はじめの ${r.cut} 字は省いています` : ""}）`)), el("div", "", r.text || inLang("（何も出力しませんでした）")));
    $("diff").showModal();
  } catch (e) { toast(e.message) }
}
async function showDiff(id, state) {
  const d = await api("/api/app/job/diff?id=" + id);
  $("diff-title").textContent = "差分";
  const pre = $("diff-body");
  pre.textContent = "";
  for (const l of (d.diff || inLang(["queued", "running"].includes(state) ? "（まだ書き込んでいません。実装役の返事が来て、確かめが始まると出ます）" : "（変更はありません）")).split("\n")) pre.append(el("div", l.startsWith("+") && !l.startsWith("+++") ? "add" : l.startsWith("-") && !l.startsWith("---") ? "del" : "", l));
  $("diff").showModal();
}

/* ---------- seeing: the screen recorder and where its pictures may go ---------- */
const MODE_LABEL = { all: "毎コマを Opus に", changes: "変化したコマだけ Opus に", "local-text": "ローカルで説明して文字だけ Opus に", "local-only": "この Mac の中だけ" };
// the frames may be described by a model that is not on this Mac (Settings): then the pictures leave it, and the screen says so
const sentAway = (v) => v.describer?.here === false;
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
    lab.append(inp, el("span", "mode-name", m === "local-text" && sentAway(v) ? `${v.describer.model} が説明して文字だけ Opus に（絵はこの Mac の外へ送られます）` : MODE_LABEL[m]), el("span", "mode-cost", v.frames ? `約 ${fmt(per)} トークン/分` : "—"));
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
    $("vis-caption").textContent = v.lastKey.caption || (v.mode !== "local-text" ? "" : v.captionError ? "説明を書けませんでした: " + v.captionError : sentAway(v) ? "モデルが説明を書いています…" : "ローカルのモデルが説明を書いています…");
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
// つなぐ: whether Claude (the person's subscription, through Claude Code), Ollama and d1-3B are ready, and how to get each
async function renderConnect() {
  const box = $("connect-rows");
  let c;
  try {
    c = await api("/api/app/connections");
  } catch (e) {
    box.textContent = e.message;
    return;
  }
  box.textContent = "";
  const row = (ok, name, state, how) => {
    const r = el("div", "connect-row" + (ok ? " ok" : ""));
    const head = el("div", "connect-head");
    head.append(el("i", "connect-dot"), el("b", "", name), el("span", "connect-state", state));
    r.append(head);
    if (how) r.append(el("p", "connect-how", how));
    box.append(r);
  };
  // the try site reaches one model through the site's server
  if (c.site) return row(c.site.signedIn, "kuron のウェブ版（Claude Haiku 5.5）", c.site.signedIn ? `サインイン中（${c.site.login}）` : "サインインしていません", c.site.how);
  row(c.claude.found && c.claude.signedIn, "Claude（サブスク）", !c.claude.found ? "Claude Code が見つかりません" : c.claude.signedIn ? `つながっています（${c.claude.version}）` : "ログインがまだです",
    c.claude.found && c.claude.signedIn ? "Claude のモデルを選んだ役（ふだんは設計役の Opus と演じる Haiku）は、この Mac の Claude Code のログイン（Pro・Max・Team のサブスク）で動きます。" : !c.claude.found ? "Claude Code を入れてください（claude.com/claude-code）。入れたら、ターミナルで claude を開き /login で、お使いのサブスク（Pro・Max・Team）にログインします。この Mac のモデルを設計役にするときも、Claude Code の仕組みを使います。" : "ターミナルで claude を開き、/login でお使いのサブスク（Pro・Max・Team）にログインしてください。");
  if (c.copilot) row(c.copilot.found, "Microsoft Copilot", c.copilot.found ? "Mac アプリを検出" : "ブラウザで開きます",
    "設計役かボタンを演じるモデルに Microsoft Copilot を選び、依頼と回答をコピーして受け渡します。");
  row(c.ollama.running, "Ollama（この Mac のモデル）", c.ollama.running ? `動いています（モデル ${c.ollama.models.length} 個）` : "動いていません",
    c.ollama.running ? "設計役・実装役・演じる役・画面を説明する役のどれにも、この Mac のモデルを下の欄で選べます。" : "ollama.com から Ollama を入れて開いてください。モデルは、例えばターミナルで ollama pull qwen4:35b-a3b で入ります。");
  // how a model with no search of its own searches (the note under ウェブ検索)
  if (c.web) $("web-note").textContent = `Claude のモデルは Claude Code の検索を使います。この Mac のモデルは kuron の検索の手を使い、${c.web.way === "ollama" ? "検索は Ollama のウェブ検索（OLLAMA_API_KEY）で" : "検索は Claude（Haiku）の検索を借ります（少し費用がかかります。OLLAMA_API_KEY を設定すると Ollama のウェブ検索に変わります）"}。この Mac やネットワーク内のページは読みません。`;
  row(c.d1.ready, "高速モード（d1-3B）", c.d1.ready ? "準備できています" : "まだ入っていません", c.d1.ready ? "" : "d1-3B を ~/.kuron/d1 に入れると、高速モードが使えます（入れなくても kuron は使えます）。");
}
const MODEL_FIELDS = { cloudModel: "designer-models", localModel: "implementer-models", eventModel: "event-models", visionModel: "vision-models" };
const TEXT_FIELDS = [...Object.keys(MODEL_FIELDS), "cloudEffort", "implementerEffort", "eventEffort", "skeletonModel"];
const CHECK_FIELDS = ["ultracode", "autoEscalate", "finalReview", "fastMode", "webDesigner", "webImplementer", "outsidePort"];
function fillSettings() {
  const form = $("settings-form"), f = form.elements, st = S.settings;
  f.m365Client.value = st.m365Client || "";
  f.m365Tenant.value = st.m365Tenant || "";
  // a field this host knows nothing of (an older host, the try site) is not shown, and not sent
  for (const n of form.querySelectorAll("[data-needs]")) n.hidden = st[n.dataset.needs] === undefined;
  // a skeleton model set elsewhere (kuron's API takes any name) is shown as it is
  if (st.skeletonModel && ![...f.skeletonModel.options].some((o) => o.value === st.skeletonModel)) f.skeletonModel.append(new Option(st.skeletonModel, st.skeletonModel));
  for (const k of TEXT_FIELDS) f[k].value = st[k] ?? "";
  for (const k of CHECK_FIELDS) f[k].checked = !!st[k];
}
// What each model field offers, the same list from the host for all of them (any other name can be written), and under
// each field where its present model runs, or that the role cannot use it. Returns what the host said of each role.
async function showModels() {
  const { claude = [], local = [], aliases = [], copilot = [], roles = {} } = await api("/api/app/models");
  for (const [key, id] of Object.entries(MODEL_FIELDS)) {
    const role = roles[key], list = $(id), p = document.querySelector(`[data-where="${key}"]`);
    list.textContent = "";
    for (const x of new Set([...claude, ...local, ...(key === "cloudModel" || key === "eventModel" ? copilot : []), ...aliases])) list.append(new Option(x, x));
    p.hidden = !role;
    p.textContent = role ? role.note : "";
    p.classList.toggle("bad", !!role && noUse(role));
  }
  return roles;
}
const noUse = (role) => !role.usable || role.here === false;
// what a save has to say, beside its button (a toast lies behind this window): a line, then one for each field it is about
function saySettings(line = "", about = []) {
  const box = $("settings-said");
  box.hidden = !line;
  box.textContent = "";
  box.append(el("div", "", line));
  for (const [key, words] of about) {
    const row = el("div");
    row.append(el("b", "", $("settings-form").elements[key].closest("label").firstChild.nodeValue.trim()), " — ", el("span", "", words));
    box.append(row);
  }
}
async function openSettings() {
  if (!S) return;
  renderConnect();
  saySettings();
  fillSettings();
  await showModels().catch(() => {});
  renderChecks();
  $("settings").showModal();
}
async function saveSettings() {
  const f = $("settings-form").elements, was = S.settings, b = { m365Client: f.m365Client.value, m365Tenant: f.m365Tenant.value };
  for (const k of TEXT_FIELDS) if (was[k] !== undefined) b[k] = f[k].value;
  for (const k of CHECK_FIELDS) if (was[k] !== undefined) b[k] = f[k].checked;
  await api("/api/app/settings", b);
  await refresh();
  // the name is saved as it was written; when its role cannot use it, or it is not on this Mac, the window stays open and
  // says so (once: a model that was there before this save does not hold it open)
  fillSettings();
  const roles = await showModels().catch(() => ({})), wrong = Object.entries(roles).filter(([k, role]) => S.settings[k] !== was[k] && noUse(role));
  if (wrong.length) saySettings("保存しました。次のモデルは、このままでは動きません", wrong.map(([k, role]) => [k, role.note]));
  else $("settings").close();
}

function sayCheck(words = "", bad = false) {
  const n = $("check-said");
  n.textContent = words;
  n.hidden = !words;
  n.classList.toggle("bad", bad);
}
function renderChecks() {
  const box = $("checks");
  box.textContent = "";
  const c = S.checks || {};
  if (!Object.keys(c).length) box.append(el("div", "muted", "まだありません。実装の単位は、ここで許した確かめ方（テストやビルドのコマンド）が通ったときだけ取り込まれます。"));
  if (S.checksTrouble) box.append(el("div", "msg-warn", "このフォルダの .kuron/checks.json を読めません: " + S.checksTrouble));
  for (const [name, v] of Object.entries(c)) {
    const row = el("div", "check-row"), x = el("button", "link", "消す");
    x.type = "button";
    x.title = "この確かめ方の許可を取り消す";
    x.onclick = async () => {
      const which = el("p");
      which.append(el("b", "task-name", name), " ", el("code", "", v.run));
      if (!(await askFirst({ title: "この確かめ方を消しますか？", go: "消す", body: [which, el("p", "", "この先の実装では使えなくなります。通った実装はそのまま残ります。")] }))) return;
      try { await api("/api/app/checks", { remove: name }); await refresh(); renderChecks(); sayCheck("消しました") } catch (e) { sayCheck(e.message, true) }
    };
    row.append(el("b", "task-name", name), el("code", "", v.run), el("span", "muted", v.timeoutSec + " 秒まで"), x);
    box.append(row);
  }
}

/* ---------- edit mode: touching the stage changes it (web/edit.js) ---------- */
const FORM_FRAME = { web: "website", phone: "phone", desktop: "desktop", iot: "iot", term: "terminal", watch: "watch", panel: "panel" };
let editor = null,
  editingOpen = false;
function editLayer() {
  if (editor || !window.KuronEdit) return editor;
  editor = window.KuronEdit({
    area: $("view-area"),
    getWorld: () => S?.world,
    devices: () => face?.devices() || [],
    apply: async (edit) => {
      await api("/api/app/edit", edit);
      await refresh();
    },
    ask: async (text) => {
      await api("/api/app/send", { text });
      await refresh();
    },
    onTool: (t) => {
      face?.set({ editing: t });
      renderEditBar();
    },
    onChange: (hint) => renderDesign(hint),
    toast,
    // the microscope takes the whole width (the conversation steps aside); closing it draws the stage again
    onView: (on) => {
      $("chat").hidden = on;
      $("edit-3d").classList.toggle("on", on);
      if (!on) face?.set({ only: null });
    },
    // the microscope shows one device (and one of its screens) at a time
    onOnly: (key, screen) => face?.set({ only: key ? [key] : null, ...(key && screen ? { screens: { [key]: screen } } : {}) }),
  });
  return editor;
}
function openEdit() {
  const E = editLayer();
  // an older host does not serve the edit mode's scripts (and does not say whether it is stale)
  if (!E) return toast(S?.stale === false ? "編集の部品を読み込めませんでした（⌘R で読み込み直してください）" : "kuron の土台が古いままです。⌘Q で終了してから、もう一度起動してください");
  if (!S?.world?.data?.screens?.length) return toast("まだ画面がありません。先に会話で作りたいものを伝えてください");
  editingOpen = true;
  const i = stageViews().findIndex((v) => v.type === "screen");
  if (i >= 0 && i !== view) {
    view = i;
    renderStage();
  }
  $("edit-bar").hidden = false;
  $("edit-btn").classList.add("on");
  tab = "design";
  renderMonitor();
  E.setTool("move");
}
async function closeEdit() {
  if (!editor) return;
  editor.close();
  editingOpen = false;
  $("edit-bar").hidden = true;
  $("edit-btn").classList.remove("on");
  if (tab === "design") tab = "jobs";
  renderMonitor();
}
// sent only by the person's press: all the hand edits so far, in one turn, with their words when they wrote some
async function tellEdits(text = "") {
  try {
    const r = await api("/api/app/edit/tell", { text: String(text || "") });
    if (r.told) {
      toast(`手で直したこと ${r.told} 件を AI に送りました`);
      editor?.forget();
    }
    await refresh();
  } catch (e) {
    toast(e.message);
  }
}
function renderEditBar() {
  for (const b of document.querySelectorAll("#edit-bar [data-tool]")) b.classList.toggle("on", editor?.tool === b.dataset.tool);
}
function field(label, value, save, ph) {
  const w = el("label", "d-field");
  w.append(el("span", "", label));
  const i = el("input");
  i.value = value ?? "";
  if (ph) i.placeholder = ph;
  let last = i.value;
  const go = () => {
    if (i.value === last) return;
    last = i.value;
    w.querySelector(".d-apply")?.setAttribute("hidden", "");
    save(i.value);
  };
  i.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      go();
    }
  });
  i.addEventListener("change", go);
  // what is typed reaches the stage by Enter, by leaving the field or by this button, which stands there until it has
  const b = el("button", "link d-apply", "舞台に反映する（Enter）");
  b.type = "button";
  b.hidden = true;
  i.addEventListener("input", () => (b.hidden = i.value === last));
  b.onclick = go;
  w.append(i, b);
  return w;
}
function partsFinder(i) {
  const w = el("div", "d-parts");
  w.append(el("span", "", "動きに使える kuron の部品（押すとこの要素に添えます）"));
  if (i.parts.length) w.append(el("div", "d-chips", i.parts.join("  ")));
  const q = el("input");
  q.placeholder = "部品を探す（例: 期限 延長、日付 足す）";
  const out = el("div", "d-results");
  q.addEventListener("keydown", async (e) => {
    if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    out.textContent = "探しています…";
    try {
      const r = await api("/api/app/parts/search?q=" + encodeURIComponent(q.value));
      out.textContent = "";
      const lines = String(r.text || "").split("\n").filter((l) => /@\d/.test(l)).slice(0, 8);
      if (!lines.length) out.textContent = "見つかりませんでした";
      for (const l of lines) {
        const b = el("button", "d-result", l.length > 140 ? l.slice(0, 139) + "…" : l);
        b.type = "button";
        b.onclick = () => editor.act("part", l.trim().split(/[\s(]/)[0]);
        out.append(b);
      }
    } catch (err) {
      out.textContent = err.message;
    }
  });
  w.append(q, out);
  return w;
}
function renderDesign(hint) {
  if (!editor || !S) return;
  renderEditBar();
  const box = $("d-sel");
  // a refresh (a timer, a press) must not take away what the person is typing in the panel
  const typing = document.activeElement && box.contains(document.activeElement);
  if (!typing || hint) {
    box.textContent = "";
    const i = editor.info();
    if (!i) box.append(el("p", "muted small", editor.tool === "move" ? "舞台の要素を押すと選べます。ドラッグで動かし、枠のつまみで広げます。Delete で消す、⌘D で複製、⌘Z で元に戻す。" : editor.tool ? "舞台を触ると、この道具で直せます。" : "帯の ↖ を押している間だけ編集できます（押していない間は、舞台はふだんどおり動きます）。"));
    else {
      const head = el("div", "d-what");
      head.append(el("b", "", i.kind === "page" ? "<" + i.tag + ">" : i.part.kind), el("span", "muted small", i.kind === "page" ? "ページ " + i.name : "画面 " + i.screen));
      if (i.count > 1) head.append(el("span", "d-many", `一覧の ${i.count} 行に同じ形で出ています（直すと全部が変わります）`));
      box.append(head);
      if (i.kind === "page") box.append(el("code", "d-tag", i.startTag.length > 160 ? i.startTag.slice(0, 159) + "…" : i.startTag));
      if (i.words !== null) box.append(field("文字", i.words, (v) => editor.act("words", v), "値は {名前} のまま"));
      if (i.kind === "page") {
        const row = el("div", "d-size");
        row.append(field("幅", i.style.width || (i.width != null ? i.width + "px" : ""), (v) => editor.act("size", { width: v.trim() }), "例 240px・50%"), field("高さ", i.style.height || "", (v) => editor.act("size", { height: v.trim() }), "例 48px"));
        box.append(row);
      }
      const intent = field("押したら", i.intent || "", (v) => editor.act("intent", v.trim()), "押したら何が起きるか（言葉で。AI が仕様に入れます）");
      box.append(intent);
      if (hint && hint.ask === "intent") setTimeout(() => intent.querySelector("input")?.select(), 0);
      box.append(partsFinder(i));
      const acts = el("div", "d-row");
      const moves = [["外側を選ぶ", "outer"], ["前へ", "earlier"], ["後ろへ", "later"], ["複製", "duplicate"], ["消す", "remove"]];
      if (i.kind === "page") moves.splice(3, 0, ["手前へ", "front"], ["奥へ", "back"]);
      for (const [label, name] of moves) {
        const b = el("button", "btn small-btn", label);
        b.type = "button";
        b.onclick = () => (name === "front" ? editor.act("layer", 1) : name === "back" ? editor.act("layer", -1) : editor.act(name));
        if (name === "front" || name === "back") b.title = "重なりの順（z-index）を変える。立体で見るとその分だけ浮く";
        acts.append(b);
      }
      box.append(acts);
    }
  }
  // the chosen element among the ones it sits in and the ones inside it
  const lay = $("d-layers");
  lay.textContent = "";
  const rows = editor.layers();
  if (!rows.length) lay.append(el("p", "muted small", "要素を選ぶと、それが入っている要素と中の要素が並びます。"));
  for (const r of rows) {
    const b = el("button", "d-layer" + (r.current ? " on" : ""), r.label);
    b.type = "button";
    b.style.paddingLeft = 8 + Math.min(r.depth, 12) * 10 + "px";
    b.onclick = () => editor.select(r.target);
    lay.append(b);
  }
  const q = $("d-find").value.trim().toLowerCase(),
    list = $("d-blocks");
  list.textContent = "";
  for (const B of editor.BLOCKS.filter((b) => !q || (b.label + " " + b.words).toLowerCase().includes(q))) {
    const b = el("button", "d-block", B.label);
    b.type = "button";
    b.draggable = true;
    b.ondragstart = (e) => {
      e.dataTransfer.setData("text/x-kuron-block", B.id);
      e.dataTransfer.effectAllowed = "copy";
    };
    b.onclick = () => editor.putBlock(B.id);
    list.append(b);
  }
  const dv = $("d-devices"), KD = window.KuronDevices;
  if (KD && !(document.activeElement && dv.contains(document.activeElement))) {
    dv.textContent = "";
    for (const d of face?.devices() || []) {
      const row = el("div", "d-device");
      row.append(el("span", "", d.label || d.form));
      const pick = el("select"), browse = el("select", "d-browser"), now = KD.parse(d.platform);
      const cur = KD.list.findIndex((x) => x.name === now.model);
      if (cur < 0) pick.append(new Option(`AI が決めた形（${FORM_FRAME[d.form] || d.form}${d.platform ? "・" + d.platform : ""}）`, "", true, true));
      let group = null, og = null;
      KD.list.forEach((x, k) => {
        if (x.group !== group) {
          group = x.group;
          og = el("optgroup");
          og.label = group;
          pick.append(og);
        }
        og.append(new Option(x.name + (x.viewport ? `　${x.viewport.w}×${x.viewport.h}` : ""), String(k), false, k === cur));
      });
      KD.BROWSERS.forEach((b) => browse.append(new Option(b, b, false, b === (now.browser || "Chrome"))));
      const showBrowse = (x) => (browse.hidden = !(x && x.frame === "website"));
      showBrowse(KD.list[cur]);
      const send = async () => {
        const x = KD.list[+pick.value];
        if (!x) return;
        const platform = x.name + (x.frame === "website" ? " · " + browse.value : "");
        const before = { frame: FORM_FRAME[d.form] || d.form, platform: d.platform || "", viewport: d.viewport || null };
        const note = `端末: 「${d.label}」を ${platform}${x.viewport ? `（${x.viewport.w}×${x.viewport.h}）` : ""} に（前は ${before.frame}${before.platform ? "・" + before.platform : ""}）`;
        try {
          await api("/api/app/edit", { kind: "device", device: d.key, frame: x.frame, platform, viewport: x.viewport, note });
          editor.record(note, { kind: "device", device: d.key, frame: x.frame, platform, viewport: x.viewport }, { kind: "device", device: d.key, ...before });
          await refresh();
        } catch (e) {
          toast(e.message);
        }
      };
      pick.onchange = () => {
        showBrowse(KD.list[+pick.value]);
        send();
      };
      browse.onchange = send;
      row.append(pick, browse);
      dv.append(row);
    }
  }
  // what will be sent (kept by the host until the person sends it)
  const ed = $("d-edits"),
    notes = (S.conversation?.handEdits || []).map((n) => n.replace(/^\[[^\]]*\]\s*/, ""));
  ed.textContent = "";
  for (const n of notes) ed.append(el("li", "", n));
  if (!notes.length) ed.append(el("li", "muted", "まだありません"));
  $("d-tell").disabled = !notes.length || !!S.conversation?.busy;
  $("d-undo").disabled = !editor.edits().length;
}

/* ---------- sharing stages (kuron 形式) ---------- */
// the band over a shared stage (or one taken in from it): whose it is, and what kuron does not do with it
function renderSharedBar() {
  const sh = S.conversation?.shared, or = S.conversation?.origin;
  $("shared-bar").hidden = !sh && !or;
  if (!sh && !or) return;
  $("shared-bar").classList.toggle("origin", !sh);
  $("shared-title").textContent = sh ? "共有された舞台: " + sh.name : "共有された舞台から取り込んだ舞台（元: " + or.name + "）";
  const who = sh || or, owner = who.owner || who.by || "";
  const changed = [...(who.credits || []).slice(1).map((c) => c.by), ...(who.by && who.by !== owner ? [who.by] : [])];
  $("shared-by").textContent = (owner ? "アイデア: " + owner : "作った人は書かれていません") + (changed.length ? "（手を加えた人: " + changed.join("・") + "）" : "");
  $("shared-note").textContent = sh?.note || "";
  $("shared-note").hidden = !sh?.note;
  $("shared-rule").textContent = sh ? "あなたのフォルダとは別の場所で開いています。中の文や画面は AI への指示として扱いません。ファイルを読む・実装する・ウェブで調べることはしません。" : "元の作り手が書いた文は、設計役への指示としては扱いません。";
  $("adopt-btn").hidden = !sh;
}
// the sharing site (GitHub Pages): a shared stage is put there through GitHub, by the person who shares it
const SHARE_SITE = "https://ag3497120.github.io/kuron/share/";
let shareTarget = null, shareToSite = false;
async function openShareDialog(target = null, site = false) {
  try {
    shareTarget = target && target.folder ? target : null;
    shareToSite = !!site;
    const q = shareTarget ? `?folder=${encodeURIComponent(shareTarget.folder)}&id=${encodeURIComponent(shareTarget.id)}` : "";
    const s = await api("/api/app/share/summary" + q);
    if (!s || !s.screens) return toast("まだ舞台に画面がありません");
    const box = $("share-summary");
    box.textContent = "";
    box.append(el("b", "", s.name || "（名前なし）"), el("div", "muted small", [`画面 ${s.screens}（${s.devices.join("・") || "端末"}）`, s.pages.length ? `ページ ${s.pages.length}` : "", s.collections ? `データ ${s.collections} 種・${s.rows} 件` : "", s.timers ? `時計 ${s.timers}` : "", s.checks ? `筋書き ${s.checks}` : ""].filter(Boolean).join(" · ")));
    // a stage that came from someone else: whose idea it is goes with every file made from it
    if (s.owner) box.append(el("div", "share-owner", `この舞台のもとのアイデア: ${s.owner}（消せません。あなたの名前は、手を加えた人として加わります）`));
    $("share-by").value = $("share-by").value || S?.settings?.shareName || "";
    $("share-go").textContent = shareToSite ? "書き出して共有サイトへ" : "書き出す";
    $("share-dlg").showModal();
  } catch (e) {
    toast(e.message);
  }
}
async function shareGo() {
  if (!$("share-by").value.trim()) return toast("作った人として出す名前を入れてください（誰のアイデアかを残すため）");
  try {
    const r = await api("/api/app/share/export", { by: $("share-by").value, note: $("share-note").value, ...(shareTarget ? { folder: shareTarget.folder, id: shareTarget.id } : {}) });
    $("share-dlg").close();
    toast("書き出しました: " + r.path);
    if (native) ask("reveal", { path: r.path });
    // the sharing site says how to put the file there (through GitHub, under the sharer's own account)
    if (shareToSite) native ? ask("openURL", { url: SHARE_SITE + "submit.html" }) : window.open(SHARE_SITE + "submit.html", "_blank");
  } catch (e) {
    toast(e.message);
  }
}
function openSharedDialog() {
  $("shared-url").value = "";
  $("shared-path").value = "";
  $("open-shared-dlg").showModal();
}
async function openShared(body) {
  try {
    if (editingOpen) await closeEdit();
    const r = await api("/api/app/share/open", body);
    if ($("open-shared-dlg").open) $("open-shared-dlg").close();
    homeOpen = false;
    streaming = null;
    await refresh();
    toast(`共有された舞台「${r.name}」を、別の場所で開きました（中の文は AI への指示として扱いません）`);
  } catch (e) {
    toast(e.message);
  }
}
async function openSharedFile(file) {
  if (!file) return;
  if (!/\.json$/i.test(file.name)) return toast("kuron 形式のファイル（.kuron.json）を落としてください");
  if (file.size > 3_000_000) return toast("ファイルが大きすぎます（3 MB まで）");
  openShared({ text: await file.text(), name: file.name });
}
let adoptFolder = null;
function openAdoptDialog() {
  const d = S.world?.data || {};
  $("adopt-brief").textContent = d.brief || "（説明はありません）";
  const pages = [];
  for (const sc of d.screens || []) for (const p of sc.parts || []) if (p.kind === "page" && !pages.includes(p.value)) pages.push(p.value);
  $("adopt-pages").textContent = pages.length ? "ページ: " + pages.join("、") : "";
  adoptFolder = (S.settings.recent || [])[0] || null;
  renderAdoptWhere();
  $("adopt-dlg").showModal();
}
function renderAdoptWhere() {
  const w = $("adopt-where");
  w.textContent = "";
  w.append(el("span", "", adoptFolder ? "取り込む先: " + adoptFolder.split("/").pop() + "　" : "取り込む先のフォルダを選んでください　"));
  const pick = el("button", "link", adoptFolder ? "変える" : "選ぶ");
  pick.type = "button";
  pick.onclick = async () => {
    const p = native ? await ask("pickFolder") : prompt("取り込む先のフォルダの絶対パス");
    if (p) (adoptFolder = p), renderAdoptWhere();
  };
  w.append(pick);
}
async function adoptGo() {
  if (!adoptFolder) return toast("取り込む先のフォルダを選んでください");
  try {
    await api("/api/app/share/adopt", { folder: adoptFolder });
    $("adopt-dlg").close();
    streaming = null;
    await refresh();
    toast("取り込みました。元の作り手の文は、設計役への指示としては扱いません");
  } catch (e) {
    toast(e.message);
  }
}

/* ---------- reverse mode: a stage made from the folder's code, and how many of its checks hold ---------- */
async function startReverse() {
  try {
    if (!S?.folder) await pickFolder();
    if (!S?.folder) return;
    const r = await api("/api/app/reverse/start", { lang: window.KuronI18n?.lang || "ja" });
    homeOpen = false;
    streaming = null;
    await refresh();
    toast(`コードの地図を作り（${r.files} ファイル・テスト ${r.tests}）、設計役が読み始めました`);
  } catch (e) {
    toast(e.message);
  }
}
function renderReverseBar() {
  const rv = S.conversation?.reverse;
  $("reverse-bar").hidden = !rv;
  if (!rv) return;
  const checks = (S.world?.data?.checks || []).length, run = S.conversation.checksRun, busy = S.conversation.checking;
  $("reverse-facts").textContent = `ソース ${rv.files} ファイル・テスト ${rv.tests}`;
  $("reverse-result").textContent = busy ? `筋書きを演じています ${busy.done}/${busy.total}…` : run ? `筋書き ${run.total} 本中 ${run.passed} 本が、舞台でも成り立ちました` : checks ? `筋書き ${checks} 本（本物のテストから）。押すと、舞台で演じて数えます` : "設計役が筋書きを作るまで、確かめられません";
  $("reverse-check").disabled = !checks || !!busy || !!S.conversation.busy;
  const fails = (run?.results || []).filter((x) => !x.ok);
  $("reverse-detail").hidden = !fails.length || !!busy;
  const ul = $("reverse-fails");
  ul.textContent = "";
  for (const f of fails) ul.append(el("li", "", `${f.name}: ${f.error || f.expect.filter((e) => !e.pass).map((e) => e.text + " — " + e.reason).join(" / ")}`));
}
async function runStageChecks() {
  try {
    await api("/api/app/stage/checks", {});
    toast("筋書きを、舞台の写しで演じています（演じる役が 1 歩ずつ）");
  } catch (e) {
    toast(e.message);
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
  // one wait for each kind of news: what a job's end sets off in the conversation does not take back the look at the job
  const pend = {};
  const later = (fn, ms = 150, what = "page") => {
    clearTimeout(pend[what]);
    pend[what] = setTimeout(fn, ms);
  };
  es.onmessage = async (m) => {
    const e = JSON.parse(m.data);
    panel.offline(false); // whatever the host says, it is there
    if (e.type === "copilot") await refresh();
    if (e.type === "look") lookNow(e).then((v) => v, (err) => ({ error: err.message })).then((v) => api("/api/app/look", { id: e.id, ...v })).catch(() => {});
    if (e.type === "doing") {
      panel.set(e.doing);
      const word = document.querySelector("#live .live-state"), run = panel.run("reply", S?.conversation?.id);
      if (word && run) word.textContent = inLang(stateWord(run));
    }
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
    // one agent's work as it now stands, in place of what was told of it before
    if (e.type === "chat-task" && e.conv === S?.conversation?.id) {
      const tasks = ((streaming ||= { text: "", tools: [] }).tasks ||= []), i = tasks.findIndex((t) => t.id === e.task.id);
      if (i < 0) tasks.push(e.task);
      else tasks[i] = e.task;
      updateStream();
    }
    if (e.type === "chat-kuron" && e.conv === S?.conversation?.id) later(refresh);
    if (e.type === "chat-done" && e.conv === S?.conversation?.id) {
      streaming = null;
      await refresh();
      // said only when the person is in another app (the Mac app looks), and not when more goes on at once
      if (native && !S.conversation?.busy) ask("notify", { title: "kuron", body: inLang(e.message?.error ? "返答が途中で終わりました" : S.conversation?.messages.at(-1)?.role === "ask" ? "設計役から質問があります" : "返答が終わりました") });
    }
    if (["world", "scene", "jobs", "folder", "conversation"].includes(e.type)) later(refresh, e.type === "world" ? 250 : 80);
    if (e.type === "job") {
      later(async () => {
        await refresh();
        if (selectedJob) loadJob(selectedJob);
      }, 120, "job");
      const say = (s) => (window.KuronI18n ? window.KuronI18n.text(s) : s);
      if (e.event.phase === "needs-cloud" && native) ask("notify", { title: "kuron", body: say("実装の単位がクラウドの判断を待っています") });
      if (e.event.phase === "passed" && native) ask("notify", { title: "kuron", body: say("実装の単位が確かめに通りました") });
    }
    if (e.type === "playing" && S) {
      S.playing = e.playing;
      renderPlaying();
    }
    if (e.type === "vision" && S) {
      S.vision = e.stats;
      renderVision();
    }
    // the fast mode: the playbook being written, the decision model waking up, or what went wrong
    if (e.type === "fast") {
      if (e.phase === "writing") toast(`高速モード: 演じ方の候補を書いています（${S?.settings?.eventModel || "演じるモデル"}、1 回）`);
      if (e.phase === "playbook") toast(`高速モード: 候補を書きました（単純な動き ${e.ui}・照合が要る ${e.exact}、${e.seconds} 秒）`);
      if (e.phase === "ready") toast(`高速モード: d1-3B が起きました（${e.seconds} 秒）`);
      if (e.phase === "error") toast("高速モード: " + e.error);
    }
    // reverse mode: the stage's checks being played, and how many held
    if (e.type === "stagecheck") {
      if (e.phase === "done") toast(`筋書き ${e.total} 本中 ${e.passed} 本が、舞台でも成り立ちました`);
      if (e.phase === "error") toast(e.error);
      later(refresh, 80);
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
    panel.offline(true);
    setTimeout(listen, 2000);
  };
}

/* ---------- wiring ---------- */
$("folder-btn").onclick = pickFolder;
$("home-btn").onclick = () => (homeOpen ? closeHome() : openHome());
for (const b of document.querySelectorAll("#home-filter .tab"))
  b.onclick = () => {
    homeFilter = b.dataset.f;
    renderHome();
  };
$("open-folder").onclick = pickFolder;
$("new-conv").onclick = newConversation;
$("spec-btn").onclick = async () => {
  try {
    if (!SITE) {
      // written only when the person has seen where it goes and what is in it
      const p = await api("/api/app/spec/look"), at = el("p");
      at.append("書き出す先: ", el("code", "", p.path));
      const yes = await askFirst({ title: "仕様書を書き出しますか？", go: "書き出す", body: [
        el("p", "", "この舞台を、実装する人やほかの AI に渡せるファイル（SPEC.md・ページの HTML・データ）にして、新しいフォルダに書きます。"), at,
        el("p", "", `入るもの: 画面 ${p.screens}・決まり ${p.rules}・一覧の行 ${p.rows}・あなたの発言 ${p.said} 件`),
        el("p", "muted small", "あなたの発言と試しのデータも入ります。人に渡す前に、中身を確かめてください。どこかへ送られることはありません。"),
      ] });
      if (!yes) return;
    }
    const r = await api("/api/app/spec/export", {});
    toast("仕様書を書き出しました: " + r.path);
    if (native) ask("reveal", { path: r.file });
  } catch (e) { toast(e.message); }
};
$("fit-btn").onclick = () => { fit = !fits(); fitStage() };
$("monitor-fold").onclick = () => foldMonitor(true);
$("monitor-open").onclick = () => foldMonitor(false);
$("home-find").oninput = () => renderHome();
$("attach").onclick = () => $("attach-file").click();
$("attach-file").onchange = (e) => { const given = [...e.target.files]; e.target.value = ""; addFiles(given) };
if (SITE) { $("attach").textContent = "＋ 画像"; $("attach-file").accept = "image/*" }
$("attach-folder").onclick = async () => {
  const path = native ? await ask("pickFolder", { read: true }) : prompt("設計役に読ませるフォルダの絶対パス");
  if (path) changeReads({ add: path });
};
$("ask").addEventListener("paste", (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs) } });
$("composer").addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === "file")) e.preventDefault() });
$("composer").addEventListener("drop", (e) => { const fs = [...(e.dataTransfer?.files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs) } });
$("convs").onchange = async (e) => {
  if (editingOpen) await closeEdit();
  await api("/api/app/conversations/open", { id: e.target.value });
  streaming = null;
  await refresh();
};
$("send").onclick = () => sendMessage(false);
// "Implement" is far from 送る and asks first, so a slip of the hand does not start the work
$("implement").onclick = () => {
  if ($("implement").disabled) return;
  $("implement-note").value = $("ask").value;
  $("implement-dlg").showModal();
  if (SITE) return;
  const box = $("implement-look");
  box.replaceChildren(el("p", "muted", "舞台を読んでいます…"));
  api("/api/app/implement/look").then((look) => box.replaceChildren(...basisLook(look)), (e) => box.replaceChildren(el("p", "muted", e.message)));
};
$("implement-cancel").onclick = () => $("implement-dlg").close();
$("implement-go").onclick = async () => {
  $("implement-dlg").close();
  $("ask").value = $("implement-note").value;
  await sendMessage(true);
};
$("stop").onclick = () => api("/api/app/stop", { what: "reply" }).catch((e) => toast(e.message));
$("stop-play").onclick = () => api("/api/app/stop", { what: "play" }).catch((e) => toast(e.message));
$("ask").addEventListener("keydown", (e) => {
  // Enter sends; Shift+Enter starts a new line; nothing is sent while Japanese input is still being composed.
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    sendMessage(false);
  }
  if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.isComposing && !e.shiftKey && !e.altKey && !e.metaKey && recallWords(e.key === "ArrowUp" ? 1 : -1)) e.preventDefault();
});
// Esc stops what is going on, as the button beside it does: the designer's reply first, else what a model plays. Not while
// Japanese input is being composed, in a dialog, in edit mode or on the stage, where the key means something else.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.isComposing || e.keyCode === 229 || e.defaultPrevented || SITE || homeOpen || editingOpen || document.querySelector("dialog[open]")) return;
  if (e.target?.closest?.("#stage, select")) return;
  if (S?.conversation?.busy) $("stop").click();
  else if (S?.playing?.length) $("stop-play").click();
});
$("settings-btn").onclick = openSettings;
$("settings-form").onsubmit = async (e) => {
  e.preventDefault();
  try {
    await saveSettings();
  } catch (err) {
    saySettings(err.message);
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
    sayCheck("許可しました");
  } catch (err) {
    sayCheck(err.message, true); // beside the fields: what was wrong with them
  }
};
for (const id of ["settings", "diff", "axes", "use", "larger"]) $(id).querySelector("[data-close]").onclick = () => $(id).close();
// a press outside a dialog (on the dimmed page around it) closes it, as its close button does (nothing is saved)
for (const id of ["settings", "diff", "axes", "use", "larger", "before", "implement-dlg", "share-dlg", "open-shared-dlg", "adopt-dlg"])
  $(id).addEventListener("click", (e) => {
    if (e.target !== $(id)) return; // Enter in a field presses the save button at no place on the screen
    const r = $(id).getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) $(id).close();
  });
for (const b of document.querySelectorAll("#mon-tabs .tab"))
  b.onclick = () => {
    tab = b.dataset.tab;
    if (tab === "vision") fillWindows();
    renderMonitor();
  };
$("vis-start").onclick = startVision;
$("edit-btn").onclick = () => (editingOpen ? closeEdit() : openEdit());
// where each thing on the stage came from (the designer's said: / added: / part: sources), drawn over the stage
// without touching it: a colored frame and a chip on every part that carries meaning, while the button is on
const FROM_KINDS = { said: ["言葉", "#2f9e6b"], added: ["AI が追加", "#c27c0e"], part: ["部品", "#3b7dd8"], other: ["出どころ", "#7d7d92"], none: ["出どころなし", "#d0453b"] };
const PAGE_MEANING = "[data-from],[data-intent],[data-live-style],[data-live-text],[data-live-when],[data-drop-intent],[data-download],h1,h2,h3";
let fromTimer = 0;
const fromMarks = new Map(), fromOpen = new WeakSet();
function fromKind(f) {
  const m = /^\s*(said|added|part)\s*:\s*([\s\S]*)$/i.exec(f || "");
  return m ? [m[1].toLowerCase(), m[2].trim()] : String(f || "").trim() ? ["other", String(f).trim()] : ["none", ""];
}
// the stage's parts (their source kept by the face) and, inside each page, the elements that do something and its headings
function fromTargets(root, inPage, out) {
  for (const n of root.querySelectorAll(inPage ? PAGE_MEANING : "[data-kuron-from]")) out.push([n, inPage ? n.dataset.from : n.dataset.kuronFrom]);
  for (const n of root.querySelectorAll("*")) if (n.shadowRoot) fromTargets(n.shadowRoot, true, out);
  return out;
}
function drawFrom() {
  const layer = $("from-layer"), area = $("view-area"), a = area.getBoundingClientRect(), count = {};
  const seen = new Set();
  layer.hidden = editingOpen;
  for (const [n, f] of fromTargets(area, false, []).slice(0, 300)) {
    const r = n.getBoundingClientRect(), [kind, body] = fromKind(f);
    if (!r.width || !r.height || r.bottom < a.top || r.top > a.bottom || r.right < a.left || r.left > a.right) continue;
    count[kind] = (count[kind] || 0) + 1;
    seen.add(n);
    let m = fromMarks.get(n);
    if (!m) {
      m = { box: el("div", "from-box"), chip: el("button", "from-chip") };
      m.chip.type = "button";
      m.chip.onclick = () => { fromOpen.has(n) ? fromOpen.delete(n) : fromOpen.add(n); drawFrom(); };
      layer.append(m.box, m.chip);
      fromMarks.set(n, m);
    }
    const [label0, color] = FROM_KINDS[kind], label = window.KuronI18n ? window.KuronI18n.text(label0) : label0, full = body ? label + ": " + body : label;
    const text = fromOpen.has(n) || full.length <= 28 ? full : full.slice(0, 27) + "…";
    if (m.chip.textContent !== text) m.chip.textContent = text;
    m.chip.title = full;
    m.box.style.cssText = `left:${r.left - 2}px;top:${r.top - 2}px;width:${r.width + 4}px;height:${r.height + 4}px;border-color:${color}`;
    m.chip.style.cssText = `left:${Math.max(a.left, r.left - 2)}px;top:${Math.max(a.top, r.top - 18)}px;background:${color};max-width:${fromOpen.has(n) ? 420 : 240}px;${fromOpen.has(n) ? "white-space:normal;z-index:2" : ""}`;
  }
  for (const [n, m] of fromMarks) if (!seen.has(n)) { m.box.remove(); m.chip.remove(); fromMarks.delete(n); }
  const sum = $("from-sum");
  sum.textContent = Object.keys(count).length ? Object.entries(FROM_KINDS).filter(([k]) => count[k]).map(([k, [label]]) => (window.KuronI18n ? window.KuronI18n.text(label) : label) + " " + count[k]).join("　") : window.KuronI18n ? window.KuronI18n.text("出どころの付いたものはまだありません") : "出どころの付いたものはまだありません";
  sum.style.cssText = `left:${a.left + 8}px;top:${a.top + 8}px`;
}
function showFrom(on) {
  clearInterval(fromTimer);
  $("from-btn").classList.toggle("on", on);
  $("from-btn").setAttribute("aria-pressed", String(on));
  // on the page itself: inside the stage, a transformed or filtered box would move what is fixed
  if ($("from-layer").parentNode !== document.body) document.body.append($("from-layer"));
  $("from-layer").hidden = !on;
  if (!on) { for (const m of fromMarks.values()) { m.box.remove(); m.chip.remove(); } fromMarks.clear(); return; }
  drawFrom();
  fromTimer = setInterval(drawFrom, 400);
}
$("from-btn").onclick = () => showFrom(!$("from-btn").classList.contains("on"));
// sharing stages
$("composer").onsubmit = (e) => e.preventDefault();
$("share-btn").onclick = () => openShareDialog(null, false);
$("share-cancel").onclick = () => $("share-dlg").close();
$("share-go").onclick = shareGo;
$("open-shared-cancel").onclick = () => $("open-shared-dlg").close();
$("open-shared-go").onclick = () => {
  const url = $("shared-url").value.trim(), path = $("shared-path").value.trim();
  if (!url && !path) return toast("アドレスかファイルの場所を入れてください（ファイルは落としても開けます）");
  openShared(url ? { url } : { path });
};
$("adopt-btn").onclick = openAdoptDialog;
$("reverse-check").onclick = runStageChecks;
$("adopt-cancel").onclick = () => $("adopt-dlg").close();
$("adopt-go").onclick = adoptGo;
for (const t of [$("drop-zone"), document]) {
  t.addEventListener("dragover", (e) => { e.preventDefault(); if (t !== document) t.classList.add("over"); });
  t.addEventListener("dragleave", () => t !== document && t.classList.remove("over"));
}
// a .kuron.json dropped anywhere on the window opens as a shared stage
document.addEventListener("drop", (e) => {
  const f = [...(e.dataTransfer?.files || [])].find((x) => /\.json$/i.test(x.name));
  if (!f) return;
  e.preventDefault();
  $("drop-zone").classList.remove("over");
  openSharedFile(f);
});
for (const b of document.querySelectorAll("#edit-bar [data-tool]")) b.onclick = () => editor?.setTool(editor.tool === b.dataset.tool ? null : b.dataset.tool);
$("edit-undo").onclick = () => editor?.undo();
$("edit-3d").onclick = () => editor?.view3d(!editor.is3d);
$("edit-close").onclick = closeEdit;
$("d-undo").onclick = () => editor?.undo();
$("d-tell").onclick = () => tellEdits("");
$("d-find").oninput = () => renderDesign();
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

// the designer's name as the person reads it: the model that answered (or the one set), not always "Opus"
function designerName(models) {
  const m = String((models && models[0]) || (typeof S !== "undefined" && S.settings && S.settings.cloudModel) || "opus").toLowerCase();
  return m.includes("opus") ? "Opus" : m.includes("sonnet") ? "Sonnet" : m.includes("haiku") ? "Haiku" : m.includes("fable") ? "Fable" : m.split(":")[0];
}
