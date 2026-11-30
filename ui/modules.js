export async function moduleShelf(parent, { program, api, lang }) {
  const t = (ja, en) => (lang === "ja" ? ja : en);
  const box = document.createElement("details");
  parent.append(box);
  const add = (tag, text) => {
    const n = document.createElement(tag);
    n.textContent = text;
    box.append(n);
    return n;
  };
  add("summary", t("部品ライブラリ", "Module library"));
  const loaded = await api("/api/modules");
  if (!box.isConnected) return;
  const list = add("pre", loaded.signatures.join("\n"));
  list.className = "code";
  list.style.maxHeight = "14rem";
  list.style.overflow = "auto";
  const base = add("input", "");
  base.placeholder = t("更新元の ID@版（新規は空欄）", "Base ID@version (empty for a new module)");
  base.setAttribute("aria-label", base.placeholder);
  const change = add("textarea", "");
  change.placeholder = t("追加・更新する部品と期待する入出力", "Requested module and expected inputs/outputs");
  change.setAttribute("aria-label", change.placeholder);
  const submit = add("button", t("設計モデルで部品を作成・検証", "Design and test modules"));
  submit.className = "b";
  const message = add("p", "");
  submit.onclick = async () => {
    try {
      await api("/api/modules", { program, goal: change.value, base: base.value.trim() || null });
      message.textContent = t("設計モデルに依頼しました", "Sent to the design model");
    } catch (e) {
      message.textContent = e.message;
    }
  };
}
export function buildSubmissions(parent, { api, lang }) {
  const t = (ja, en) => (lang === "ja" ? ja : en);
  const box = document.createElement("details"),
    title = document.createElement("summary"),
    output = document.createElement("pre");
  box.dataset.buildLive = "";
  title.textContent = t("提出と照合", "Submissions");
  output.className = "code";
  box.append(title, output);
  parent.append(box);
  const preview = document.createElement("iframe");
  preview.title = t("提出時点の画面", "Submitted preview");
  preview.setAttribute("sandbox", "allow-scripts");
  preview.style.cssText = "width:100%;height:22rem;border:0";
  preview.hidden = true;
  box.append(preview);
  let last = 0;
  async function refresh() {
    const ticket = ++last;
    try {
      const run = await api("/api/build/submissions");
      if (ticket !== last || !box.isConnected) return;
      const events = run?.events || [];
      const latest = events.at(-1);
      title.textContent =
        t("提出と照合", "Submissions") +
        (latest
          ? " · " +
            latest.unit +
            " · " +
            { submitted: t("提出", "submitted"), matched: t("一致", "matched"), mismatch: t("差分", "mismatch") }[
              latest.phase
            ]
          : "");
      if (!box.open) return;
      const candidate = events.filter((e) => e.phase === "submitted").at(-1);
      preview.hidden = !candidate;
      if (candidate) {
        const src = "/api/build/submission?run=" + encodeURIComponent(run.run) + "&at=" + candidate.sequence;
        if (preview.getAttribute("src") !== src) preview.src = src;
      }

      output.textContent = events
        .map((e) => {
          const line = e.sequence + "  " + e.unit + "  " + e.origin + "  " + e.phase;
          return e.phase === "submitted"
            ? line + "\n" + JSON.stringify({ expected: e.expected, candidate: e.candidate }, null, 2)
            : e.difference
              ? line + "\n" + JSON.stringify(e.difference, null, 2)
              : line;
        })
        .join("\n\n");
    } catch (e) {
      output.textContent = e.message;
    }
  }
  box.ontoggle = refresh;
  box.addEventListener("kuron-build-unit", refresh);
  void refresh();
}
