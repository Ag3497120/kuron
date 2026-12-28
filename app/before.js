// What a press is about to do, said before it is done, and what a figure on the page stands for. Everything here is counted
// or named by the host (lib/app/basis.js); nothing is weighed, and the person decides.
const el = (tag, cls, txt) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt != null) n.textContent = txt;
  return n;
};
const $ = (id) => document.getElementById(id);
const name = (s) => el("span", "task-name", s); // the stage's own word: the English frame leaves it as it is

// A question with two answers: true when the person presses go. A second question takes the place of the first.
let answer = null;
export function askFirst({ title, body = [], go, cancel = "やめる" }) {
  answer?.(false);
  const d = $("before");
  $("before-title").textContent = title;
  $("before-body").replaceChildren(...body);
  $("before-go").textContent = go;
  $("before-cancel").textContent = cancel;
  return new Promise((ok) => {
    const over = (v) => { if (answer !== over) return; answer = null; d.close(); ok(v) };
    answer = over;
    $("before-go").onclick = () => over(true);
    $("before-cancel").onclick = () => over(false);
    d.oncancel = (e) => { e.preventDefault(); over(false) };
    d.onclose = () => over(false); // a press outside it
    d.showModal();
  });
}

const WHAT = { screen: "画面", page: "ページ", rule: "決まり", table: "確かめの表", rows: "一覧", value: "値", brief: "説明（ブリーフ）", timers: "タイマー" };
const HOW = { gone: "消えます", new: "戻ってきます", changed: "変わります" };
const MOST = 12;
export function changeList(changes) {
  if (!changes.length) return [el("p", "", "今の舞台と同じです。変わる所はありません。")];
  const ul = el("ul", "before-list");
  for (const c of changes.slice(0, MOST)) {
    const li = el("li", "how-" + c.how);
    li.append(el("span", "muted", WHAT[c.what] || c.what), " ");
    if (c.name) li.append(name(c.name), " ");
    if (c.what === "rows" && c.how === "changed" && c.from !== c.to) li.append(el("span", "", `${c.from} 件 → ${c.to} 件`));
    else if (c.what === "value" && c.how === "changed" && c.from != null) li.append(name(`${c.from} → ${c.to}`));
    else li.append(el("span", "", HOW[c.how]));
    ul.append(li);
  }
  if (changes.length > MOST) ul.append(el("li", "muted", `ほかに ${changes.length - MOST} か所`));
  return [ul];
}

const fold = (label, rows) => {
  const d = el("details", "before-fold"), ul = el("ul");
  d.append(el("summary", "", label), ul);
  for (const r of rows.slice(0, 60)) { const li = el("li"); li.append(name(r.what || r.where || r), ...(r.why ? [el("span", "muted", " — "), name(r.why)] : [])); ul.append(li) }
  if (rows.length > 60) ul.append(el("li", "muted", `ほかに ${rows.length - 60} か所`));
  return d;
};
// what becomes the basis of the implementation, and what of it nobody has asked for or tried
export function basisLook(look) {
  const { counts: c, checks } = look, out = [el("p", "", `基準になるもの: 画面 ${c.screens}・押せる操作 ${c.presses}・決まり ${c.rules}・確かめの表 ${c.tables}`)];
  if (look.added.length) out.push(fold(`AI が自分で足したもの ${look.added.length} 件（頼んでいない物がないか、見てください）`, look.added));
  if (look.unsourced.length) out.push(fold(`どこから来たか書かれていないもの ${look.unsourced.length} 件`, look.unsourced));
  if (look.untried.length) out.push(fold(`確かめの表で一度も押していない操作 ${look.untried.length} 件`, look.untried));
  if (look.missing.length) out.push(fold(`舞台では代わりのもので演じている力 ${look.missing.length} 件`, look.missing));
  const names = Object.entries(checks), p = el("p", names.length ? "" : "before-warn");
  if (!names.length) p.textContent = "確かめ方は、まだ許可されていません。設計役がこのフォルダに合うコマンドを提案するので、中身を見て、許可するか決めてください。";
  else { p.append("確かめ方: "); names.forEach(([n, v], i) => p.append(...(i ? ["、"] : []), name(n), " ", el("code", "", v.run))) }
  out.push(p, el("p", "muted small", "舞台がまちがっていれば、まちがったまま実装されます。確かめるのは、許可したコマンドが見る所だけです。"));
  return out;
}

// the figure at the top right: whose use it is, what it is counted from and what it is not
export function useOf({ conversation: c, jobs = [], settings, model }, short) {
  const u = c?.usage || {}, t = el("table", "use-table"), money = (n) => "$" + (n || 0).toFixed(2);
  const row = (who, by, tokens, cost) => { const tr = el("tr"); tr.append(el("th", "", who), el("td", "task-name", by), el("td", "", tokens), el("td", "", cost)); t.append(tr) };
  row("設計役の返答", model, `${short((u.in || 0) + (u.cacheWrite || 0) + (u.cacheRead || 0))} 入力・${short(u.out || 0)} 出力`, u.cost ? money(u.cost) : "—");
  const mine = jobs.filter((j) => j.mine !== false), tok = (k) => mine.reduce((n, j) => n + (j.local?.tokens?.[k] || 0), 0), cost = mine.reduce((n, j) => n + (j.local?.cost || 0), 0);
  if (mine.length) row("実装役", [...new Set(mine.map((j) => j.local?.model).filter(Boolean))].join("・") || settings.localModel, `${short(tok("in"))} 入力・${short(tok("out"))} 出力`, cost ? money(cost) : "—");
  const last = c?.messages?.findLast?.((m) => m.role === "assistant" && m.usage);
  return [
    el("p", "", "この会話で使った量の目安です。上の帯の数字は、設計役の返答の分です。"), t,
    el("p", "", "金額は、Claude Code が定価で計算した額で、請求額ではありません。サブスク（Pro・Max・Team）で使っているときは、プランの利用枠から使われます。実際の請求と残りの枠は、Claude の設定の「使用量」で確かめられます。"),
    el("p", "muted small", "入っていないもの: 舞台のボタンを演じた分、最初の骨組み、画面を説明した分。途中で止めた返答の分は、次の返答のあとに足します。"),
    ...(last ? [el("p", "muted small", "最後に数えたのは " + new Date(last.at).toLocaleString(undefined, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }))] : []),
  ];
}
