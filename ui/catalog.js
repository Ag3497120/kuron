// The catalog on the face: find a family, choose an option for each decision, and read the source and the
// answers that concrete part will have. Nothing here calls a model.
export async function catalogShelf(parent, { api, lang }) {
  const t = (ja, en) => (lang === "ja" ? ja : en);
  const box = document.createElement("details");
  parent.append(box);
  const add = (to, tag, text, cls) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    to.append(n);
    return n;
  };
  const head = add(box, "summary", t("部品カタログ", "Part catalog"));
  const s = await api("/api/parts/stats");
  if (!box.isConnected) return;
  const n = (x) => Number(x).toLocaleString();
  head.textContent =
    t("部品カタログ", "Part catalog") +
    " · " + t("族 ", "families ") + n(s.families) +
    " · " + t("区別できた具体部品 ", "concrete parts told apart ") + n(s.distinct) +
    " · " + t("分野 ", "fields ") + s.fieldsCovered + "/" + s.fields;
  add(
    box,
    "p",
    t(
      "族は判断点（軸）を持つ汎用部品です。軸ごとに選択肢を選ぶと具体部品が決まり、その部品の実装と期待値が出ます。数は台帳に記録した実行結果です（実行した組み合わせ " + n(s.declared) + "、評価 " + n(s.evals) + " 回）。",
      "A family is a general part with decision points. Choosing an option on each gives a concrete part with its source and expected answers. The numbers are what the ledger recorded by running them (" + n(s.declared) + " combinations, " + n(s.evals) + " evaluations).",
    ),
    "note",
  );
  const query = add(box, "input");
  query.placeholder = t("探す言葉（例: ページ 範囲外 / rate limit）", "Words to look for");
  query.setAttribute("aria-label", query.placeholder);
  const field = add(box, "input");
  field.placeholder = t("分野の番号（任意。例: 2.4）", "Field number (optional, e.g. 2.4)");
  field.setAttribute("aria-label", field.placeholder);
  const go = add(box, "button", t("探す", "Search"), "b");
  const map = add(box, "button", t("分野の地図", "Map of fields"), "b");
  const list = add(box, "div");
  const detail = add(box, "div");
  const show = (lines) => {
    list.replaceChildren();
    const pre = add(list, "pre", lines, "code");
    pre.style.maxHeight = "14rem";
    pre.style.overflow = "auto";
  };
  async function open(id, opt = {}) {
    const pairs = Object.entries(opt);
    const ref = pairs.length ? id.replace("@", "{" + pairs.map(([k, v]) => k + "=" + v).join(",") + "}@") : id;
    const d = await api("/api/parts/describe?ref=" + encodeURIComponent(ref));
    detail.replaceChildren();
    add(detail, "h3", d.title + " — " + d.family);
    add(detail, "p", d.summary, "note");
    add(detail, "p", "(" + d.params.join(", ") + ") → " + d.returns, "t");
    const chosen = { ...opt };
    for (const a of d.axes) {
      const label = add(detail, "label", a.title);
      const select = document.createElement("select");
      for (const [name, meaning] of Object.entries(a.options)) select.add(new Option(name + " — " + meaning, name));
      select.value = chosen[a.name] ?? Object.keys(a.options)[0];
      chosen[a.name] = select.value;
      select.onchange = () => open(id, { ...chosen, [a.name]: select.value }).catch((e) => add(detail, "p", e.message));
      label.append(select);
    }
    if (!d.part) return open(id, chosen);
    add(detail, "p", t("具体部品: ", "Concrete part: ") + d.part + " · " + t("この族の具体部品 ", "concrete parts in this family ") + n(d.concreteParts) + (d.toldApart != null ? t("（区別できた数 ", " (told apart ") + n(d.toldApart) + "）" : ""), "t");
    add(detail, "pre", d.source, "code");
    add(detail, "pre", d.expected.map((e) => JSON.stringify(e.args) + " → " + JSON.stringify(e.expected)).join("\n"), "code");
    const body = add(detail, "textarea");
    body.rows = 4;
    body.placeholder = t("別に書いた実装をここに貼ると、この部品の答えと照合します", "Paste an implementation written elsewhere to compare it with this part");
    body.setAttribute("aria-label", body.placeholder);
    const check = add(detail, "button", t("提出して照合", "Hand in and compare"), "b");
    const verdict = add(detail, "pre", "", "code");
    check.onclick = async () => {
      try {
        const r = await api("/api/parts/submit", { ref: d.part, body: body.value });
        verdict.textContent = r.matched ? t("一致（" + r.compared + " 件）", "matched (" + r.compared + ")") : JSON.stringify(r.differences, null, 1);
      } catch (e) {
        verdict.textContent = e.message;
      }
    };
  }
  async function search() {
    try {
      const r = await api("/api/parts/search?q=" + encodeURIComponent(query.value) + "&field=" + encodeURIComponent(field.value.trim()));
      list.replaceChildren();
      if (!r.hits.length) return show(t("見つかりません。言葉を変えるか、分野の番号で絞ってください。", "Nothing found."));
      for (const h of r.hits) {
        const row = add(list, "button", h.title + " · " + h.id + " · " + n(h.variants) + t(" 通り", " parts"), "b");
        row.title = h.signature;
        row.onclick = () => open(h.ref).catch((e) => add(detail, "p", e.message));
      }
    } catch (e) {
      show(e.message);
    }
  }
  go.onclick = search;
  query.onkeydown = (e) => e.key === "Enter" && search();
  map.onclick = async () => {
    try {
      show((await api("/api/parts/fields?q=" + encodeURIComponent(field.value.trim()))).text);
    } catch (e) {
      show(e.message);
    }
  };
}
