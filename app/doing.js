// What the models are doing now, in words: one line per run (the designer's reply, a press being played, the scenarios, a
// job), from what the host heard of it (lib/app/doing.js). A run that is silent is not called stuck: its line says since when
// there was no sign, and whether its process is still there. It counts on by itself between the host's words.
const el = (tag, cls, txt) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt != null) n.textContent = txt;
  return n;
};
// the tools in the person's words; a name not listed is shown as it is
export const TOOL_WORDS = {
  Read: "ファイルを読む", Glob: "ファイルを探す", Grep: "ファイルの中を探す", WebSearch: "ウェブで調べる", WebFetch: "ウェブのページを読む", Workflow: "担当に分ける", Agent: "担当に頼む", Task: "担当に頼む", ToolSearch: "道具を探す",
  overview: "舞台を読む", query: "一覧を読む", apply: "データを変える", define_screen: "画面を作る", notify: "知らせを出す", look: "写真を見る", listen: "音を聞く", play_sounds: "音を並べる", shape_sound: "音を整える", speak: "声に出す",
  draw: "絵を描く", write_page: "ページを書く", edit_page: "ページを直す", edit_brief: "ブリーフを直す", set_stage: "動く舞台を作る", set_scene: "3D の場面を作る", set_timer: "タイマーを置く", write_brief: "ブリーフを書く", add_check: "確かめの筋書きを足す", remove_check: "確かめの筋書きを外す", set_reality: "実物の見積もりを書く",
  write_moves: "決まりを書く", probe_moves: "決まりを試す", show_preview: "試作を出す", show_scene: "場面を出す", show_steps: "手順を示す", look_at_stage: "舞台の絵を見る", check_sources: "出どころを確かめる", report_missing: "足りない力を記録する", ask_person: "質問する",
  parts_search: "部品を探す", parts_describe: "部品の説明を読む", parts_try: "部品を試す", parts_extend: "部品に選択肢を足す", delegate_checks: "確かめ方を読む", delegate_start: "実装を頼む", delegate_update: "実装の仕様を直す", delegate_status: "実装の様子を見る", delegate_diff: "差分を読む", delegate_stop: "実装を止める",
  ask_check: "確かめ方を提案する", vision_frames: "録画を見る", web_search: "ウェブで調べる", web_fetch: "ウェブのページを読む",
};
export const toolWord = (name) => TOOL_WORDS[name] || name;
const WHO = { reply: "設計役", press: "操作", check: "筋書き", job: "実装" };
const STATE = { queued: "順番を待っています", starting: "起動しています", asked: "モデルの返事を待っています", thinking: "考えています", writing: "返答を書いています", giving: "道具に渡す中身を書いています", using: "道具を使っています", agents: "担当が終わるのを待っています", retry: "モデルにつながらず、つなぎ直しています", compacting: "長くなった会話を縮めています", reply: "返答を受け取っています", checking: "確かめのコマンドを走らせています" };
const HOW = { done: "終わりました", stopped: "止めました", failed: "失敗しました", needs: "設計役の判断を待っています" };
export const stateWord = (r) => (r ? STATE[r.state] || r.state : "");
export const span = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), two = (x) => String(x).padStart(2, "0"); return s < 3600 ? Math.floor(s / 60) + ":" + two(s % 60) : Math.floor(s / 3600) + ":" + two(Math.floor(s / 60) % 60) + ":" + two(s % 60) };
// from here on a silence is said in full, not only counted. It changes the words and the colour, and decides nothing.
const QUIET = 60000;
const MARK = { doing: "✱", done: "✓", todo: "○" };
export function stepList(steps) {
  const box = el("ol", "plan");
  for (const s of steps) { const li = el("li", "plan-step " + s.state); li.append(el("i", "", MARK[s.state] || "○"), el("span", "task-name", s.text)); box.append(li) }
  return box;
}

// box: where the lines stand. set(view): what the host last told; offline(on): the page lost the host.
export function createDoingPanel(box, { interval = 1000 } = {}) {
  let v = null, skew = 0, off = false, timer = null;
  const now = () => Date.now() - skew;
  function line(r) {
    const row = el("div", "doing-run"), silent = now() - r.last, quiet = silent >= QUIET && r.state !== "queued";
    if (quiet) row.classList.add("quiet");
    row.dataset.state = r.state;
    const head = el("div", "doing-head");
    head.append(el("i", "dot " + (r.state === "queued" ? "" : quiet || r.state === "retry" ? "blocked" : "writing")), el("b", "", WHO[r.what] || r.what));
    if (r.what !== "reply" && r.title) head.append(el("span", "doing-title task-name", r.title));
    head.append(el("span", "doing-state", stateWord(r)));
    if (r.name) head.append(el("span", "doing-tool", toolWord(r.name)));
    if (r.on) head.append(el("span", "doing-on task-name", r.on));
    if (r.state === "retry") head.append(el("span", "doing-n", `${r.n ?? "?"} / ${r.most ?? "?"} 回目${r.why ? "・" + r.why : ""}`));
    else if (r.n) head.append(el("span", "doing-n", r.state === "thinking" ? `${r.n} トークン` : `${r.n} 字`));
    if (r.agents) head.append(el("span", "doing-n", `担当 ${r.agents} 件`));
    if (r.behind) head.append(el("span", "doing-n", `ほかに ${r.behind} 件が順番待ち`));
    const foot = el("div", "doing-foot");
    foot.append(el("span", "", "始めてから " + span(now() - r.began)));
    if (r.state !== "queued") foot.append(el("span", "doing-sign", quiet ? `${span(silent)} のあいだ、動きの合図がありません` : silent < 3000 ? "いま動いています" : `最後の動き ${Math.floor(silent / 1000)} 秒前`));
    if (quiet && r.alive !== null) foot.append(el("span", "doing-alive", r.alive ? "プロセスは残っています" : "プロセスは終わっています"));
    row.append(head, foot);
    // what it did so far, by the tools it called: how far it is, without asking it or stopping it
    const did = Object.entries(r.did || {});
    if (did.length) {
      const d = el("div", "doing-did");
      d.append(el("span", "", "ここまで"));
      for (const [name, n] of did.slice(-8)) { const x = el("span", "doing-one"); x.append(el("span", "", toolWord(name)), ...(n > 1 ? [` ×${n}`] : [])); d.append(x) }
      row.append(d);
    }
    if (r.steps?.length) row.append(stepList(r.steps));
    return row;
  }
  function draw() {
    const runs = v?.runs || [], last = v?.ended?.[0];
    box.hidden = !off && !runs.length && !last;
    box.classList.toggle("idle", !runs.length);
    const out = off ? [el("div", "doing-off", "kuron とつながっていません。つなぎ直しています（下は最後に聞いた様子です）")] : [];
    if (runs.length) out.push(...runs.map(line));
    else if (last) {
      const row = el("div", "doing-idle"), min = Math.floor((now() - last.at) / 60000);
      row.append(el("span", "", "いま動いているものはありません"), el("span", "", "最後: "), el("span", "", WHO[last.what] || last.what), el("span", "", HOW[last.how] || last.how), el("span", "", min < 1 ? "1 分以内" : min < 60 ? `${min} 分前` : `${Math.floor(min / 60)} 時間前`));
      out.push(row);
    }
    box.replaceChildren(...out);
    window.clearTimeout(timer);
    if (runs.length || last) timer = window.setTimeout(draw, runs.length ? interval : 30000);
  }
  return {
    set(next) { v = next || null; if (v) skew = Date.now() - v.now; draw() },
    offline(on) { if (off !== on) { off = on; draw() } },
    run: (what, conv) => v?.runs.find((r) => r.what === what && (!conv || r.conv === conv)) || null,
    close: () => window.clearTimeout(timer),
  };
}
