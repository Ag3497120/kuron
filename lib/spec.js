// The spec: what a stage decided, written out as a document another tool can build from (Claude Code, Codex, Lovable,
// a person). Made from the stage's own declarations, with no model in between, so it says exactly what the stage does:
// the brief and where its rules came from, every screen and what each control does, every intent with its declared
// rules (write_moves), the data's shape with examples, timers, live bindings, 3D scenes, what the stage could not do yet,
// and what the designer added on its own (to confirm). The pages go next to it as HTML files.
import { intentsOf } from "./hands.js";

const L = {
  ja: {
    title: "仕様書", made: "kuron の舞台から書き出した仕様書です（モデルを通さず、舞台の宣言そのものから作っています）。", use: "使い方", html: (dir) => (dir ? " " + dir + " の HTML" : "同じ場所の HTML"), useText: (html) => `この文書と${html}、data.json を実装する人や AI（Claude Code、Codex、Lovable など）に渡してください。画面は${html} と同じ見た目・ふるまいにし、下の「操作と決まり」をすべて満たすように作ります。`,
    brief: "概要", sources: "決まりの出どころ", screens: "画面", device: "端末", parts: "部品", intents: "操作と決まり", noRule: "（式で書いた決まりはありません。舞台では AI が「概要」の説明に沿ってその都度判断していました。実装では概要の説明どおりに作ります）",
    data: "データ", collections: "一覧（コレクション）", fields: "項目", examples: "例", values: "値", timers: "時間で起きること", every: "秒ごと", live: "端末から毎フレーム読む値", scenes: "3D の場面", missing: "舞台でまだ表せなかったこと", standIn: "舞台での代わり", added: "設計役が自分で足したもの（確認してください）", said: "依頼の言葉（会話から）", unsaid: (n) => `（はじめの ${n} 件は、長いので省きました）`, pages: "ページ（HTML）",
    when: "いつ", if: "条件", changes: "変わること", reply: "返す言葉", rule: "決まり", none: "なし",
  },
  en: {
    title: "Specification", made: "Written out from a kuron stage (made from the stage's own declarations, with no model in between).", use: "How to use it", html: (dir) => (dir ? "the HTML in " + dir : "the HTML files beside it"), useText: (html) => `Give this document, ${html} and data.json to whoever builds it (a person, Claude Code, Codex, Lovable...). The screens should look and behave like ${html}, and every rule under "Actions and rules" must hold.`,
    brief: "Overview", sources: "Where the rules come from", screens: "Screens", device: "Device", parts: "Parts", intents: "Actions and rules", noRule: "(No rule written as expressions: on the stage a model decided each time from the overview. Build it as the overview says.)",
    data: "Data", collections: "Collections", fields: "Fields", examples: "Examples", values: "Values", timers: "What happens with time", every: "s", live: "Values read from the device every frame", scenes: "3D scenes", missing: "What the stage could not show yet", standIn: "Stood in on the stage by", added: "Added by the designer on its own (please confirm)", said: "The request, in the person's words", unsaid: (n) => `(The first ${n} of the person's messages are left out for length.)`, pages: "Pages (HTML)",
    when: "When", if: "If", changes: "Changes", reply: "Reply", rule: "Rule", none: "none",
  },
};

const clip = (s, n = 400) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const js = (v, n = 300) => clip(typeof v === "string" ? v : JSON.stringify(v), n);
const isScene = (v) => v && typeof v === "object" && !Array.isArray(v) && ["medium", "ground", "shapes", "objects", "people", "camera"].some((f) => f in v);
const isPage = (v) => typeof v === "string" && /<\w/.test(v);

// the controls a page offers: data-intent elements, live bindings, files
function pageControls(html) {
  const out = { intents: [], live: [], files: [] };
  for (const m of html.matchAll(/<([a-z][\w-]*)\b([^>]*)>([^<]{0,80})/gi)) {
    const attrs = m[2], label = m[3].trim();
    const at = (k) => (new RegExp("\\b" + k + "\\s*=\\s*(\"([^\"]*)\"|'([^']*)')", "i").exec(attrs) || [])[2] ?? (new RegExp("\\b" + k + "\\s*=\\s*'([^']*)'", "i").exec(attrs) || [])[1];
    const intent = at("data-intent");
    if (intent) out.intents.push({ intent, label: clip(label || at("aria-label") || at("title") || "", 60), from: at("data-from") || "" });
    for (const k of ["data-live-style", "data-live-text", "data-live-when", "data-live-var"]) { const v = at(k); if (v) out.live.push(k.replace("data-", "") + ": " + clip(v, 160)); }
    if (/type\s*=\s*["']?file/i.test(attrs)) out.files.push(at("name") || "file");
  }
  return out;
}

// the most characters of one thing the person said
export const SAID_EACH = 1200;
// said: what the person said, in order, and unsaid: how many before them are left out; pageFiles: the file each page was
// written to; pagesIn: the folder they are in, seen from the document ("" beside it)
export function specOf(data, { title = "", said = [], unsaid = 0, missing = [], pageFiles = {}, pagesIn = "pages/" } = {}) {
  const d = data || {};
  const t = L[/^ja/i.test(d.lang || "ja") ? "ja" : "en"];
  const o = [];
  const h = (n, s) => o.push("", "#".repeat(n) + " " + s, "");
  o.push(`# ${d.name || title || t.title} — ${t.title}`, "", t.made, "");
  h(2, t.use); o.push(t.useText(t.html(pagesIn)));
  if (d.brief) { h(2, t.brief); o.push(String(d.brief).trim()); }
  if (Array.isArray(d.sources) && d.sources.length) { h(3, t.sources); for (const s of d.sources) o.push(`- ${clip(s.rule, 200)} — ${clip(s.from, 200)}`); }
  if (said.length) { h(3, t.said); if (unsaid) o.push(t.unsaid(unsaid), ""); for (const s of said) o.push("> " + clip(s, SAID_EACH).replace(/\n/g, "\n> "), ""); }

  // screens
  const values = d.values || {}, added = [], allLive = [];
  if ((d.screens || []).length) {
    h(2, t.screens);
    for (const sc of d.screens) {
      h(3, sc.name || "screen");
      o.push(`- ${t.device}: ${sc.device || "?"}${sc.frame ? " (" + sc.frame + ")" : ""}`);
      for (const p of sc.parts || []) {
        const label = p.label || p.text || p.title || p.value || "";
        let line = `- ${p.kind}${label ? ": " + clip(label, 120) : ""}${p.intent ? " → **" + p.intent + "**" : ""}${p.name ? " (name: " + p.name + ")" : ""}${p.collection ? " (list of " + p.collection + ")" : ""}`;
        if (p.kind === "page" && pageFiles[p.value]) line += ` — ${pagesIn}${pageFiles[p.value]}`;
        if (p.kind === "scene") line += ` — ${t.scenes}: ${p.value}`;
        o.push(line);
        if (/^added:/i.test(p.from || "")) added.push(`${sc.name}: ${p.kind} ${clip(label, 60)} — ${clip(p.from.replace(/^added:\s*/i, ""), 160)}`);
        if (p.kind === "page" && isPage(values[p.value])) {
          const c = pageControls(values[p.value]);
          for (const x of c.intents) { o.push(`  - ${x.label || "(control)"} → **${x.intent}**`); if (/^added:/i.test(x.from)) added.push(`${sc.name}: ${clip(x.label, 60)} → ${x.intent} — ${clip(x.from.replace(/^added:\s*/i, ""), 160)}`); }
          for (const f of c.files) o.push(`  - file input: ${f}`);
          allLive.push(...c.live.map((x) => `${p.value}: ${x}`));
        }
      }
    }
  }

  // intents and their declared rules
  const moves = d.moves || {}, intents = [...new Set([...intentsOf(d), ...Object.keys(moves)])];
  if (intents.length) {
    h(2, t.intents);
    for (const name of intents) {
      h(3, name);
      const m = moves[name];
      if (!m) { o.push(t.noRule); continue; }
      if (m.rule) o.push(`${t.rule}: ${clip(m.rule, 600)}`, "");
      for (const w of m.ways || []) {
        o.push(`- **${w.name || "way"}**` + (w.when ? ` — ${t.when}: ${clip(w.when, 200)}` : "") + (w.if ? ` — ${t.if}: \`${clip(w.if, 200)}\`` : ""));
        const some = (x) => x && (Array.isArray(x) ? x.length : typeof x !== "object" || Object.keys(x).length);
        if (some(w.changes)) o.push(`  - ${t.changes}: \`${js(w.changes, 600)}\``);
        if (some(w.values)) o.push(`  - ${t.values}: \`${js(w.values, 400)}\``);
        if (w.reply) o.push(`  - ${t.reply}: ${clip(w.reply, 200)}`);
      }
    }
  }

  // data
  const cols = Object.entries(d.collections || {}).filter(([, v]) => Array.isArray(v));
  const plain = Object.entries(values).filter(([, v]) => !isPage(v) && !isScene(v));
  if (cols.length || plain.length) {
    h(2, t.data);
    if (cols.length) {
      h(3, t.collections);
      for (const [k, rows] of cols) {
        const fields = [...new Set(rows.flatMap((r) => (r && typeof r === "object" ? Object.keys(r) : [])))];
        o.push(`- **${k}** (${rows.length}) — ${t.fields}: ${fields.join(", ") || t.none}`);
        for (const r of rows.slice(0, 3)) o.push(`  - ${js(r, 300)}`);
      }
    }
    if (plain.length) { h(3, t.values); for (const [k, v] of plain.slice(0, 80)) o.push(`- ${k}: \`${js(v, 200)}\``); }
  }
  if ((d.timers || []).length) { h(2, t.timers); for (const x of d.timers) o.push(`- ${x.name}: ${x.every} ${t.every} → **${x.intent}**`); }
  if (allLive.length) { h(2, t.live); for (const x of allLive.slice(0, 60)) o.push("- " + x); }
  const scenes = Object.entries(values).filter(([, v]) => isScene(v));
  if (scenes.length) {
    h(2, t.scenes);
    for (const [k, v] of scenes) o.push(`### ${k}`, "", "```json", JSON.stringify(v, null, 1).slice(0, 20000), "```");
  }
  if (missing.length) { h(2, t.missing); for (const m of missing) o.push(`- ${clip(m.what, 300)}${m.standIn ? ` — ${t.standIn}: ${clip(m.standIn, 300)}` : ""}`); }
  if (added.length) { h(2, t.added); for (const a of added.slice(0, 80)) o.push("- " + a); }
  if (Object.keys(pageFiles).length) { h(2, t.pages); for (const [k, f] of Object.entries(pageFiles)) o.push(`- ${k}: ${pagesIn}${f}`); }
  return o.join("\n").replace(/\n{3,}/g, "\n\n") + "\n";
}
