import { buildSubmissions } from "/ui/modules.js";
// Persist edits to Kuron; the server wakes the local worker using its saved revision.
const drafts = new Map();
export async function mountBuild(p, { program, plan, prompt, api, lang }) {
  const ja = lang === "ja",
    t = (jp, en) => (ja ? jp : en);
  const panel = document.createElement("section");
  p.append(panel);
  const add = (tag, txt) => {
    const n = document.createElement(tag);
    n.textContent = txt;
    panel.append(n);
    return n;
  };
  const s = await api("/api/build");
  if (!panel.isConnected || panel.closest("[hidden]")) return;
  add("h3", t("ローカル実装", "Local implementation"));
  const label = add("label", t("Kuronに保存する逆算プロンプト", "Reverse prompt saved in Kuron"));
  const ta = document.createElement("textarea");
  ta.className = "src";
  ta.rows = 6;
  label.append(ta);
  const draft = drafts.get(program);
  ta.value = draft?.value ?? (s.watch?.followPlan !== false ? prompt : s.prompt) ?? plan;
  const copy = add("button", t("プロンプトをコピー", "Copy prompt"));
  copy.className = "b";
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(ta.value);
    } catch {
      ta.focus();
      ta.select();
    }
  };
  const scopeLabel = add("label", t("編集した指示の適用先", "Apply edited prompt to"));
  const scope = document.createElement("select");
  scopeLabel.append(scope);
  for (const [id, title] of [
    ["all", t("画面と操作", "Screens and actions")],
    ["screen", t("画面のみ（操作には逆算の原文を使用）", "Screens only (original prompt for actions)")],
    ["action", t("操作のみ（画面には逆算の原文を使用）", "Actions only (original prompt for screens)")],
  ])
    scope.add(new Option(title, id));
  scope.value = s.watch?.scope || "all";
  const modelLabel = add("label", t("Ollamaモデル", "Ollama model"));
  const model = document.createElement("input");
  model.value = s.watch?.model || "inkling-2-mini";
  modelLabel.append(model);
  const compare = document.createElement("input");
  compare.type = "checkbox";
  compare.checked = !!s.watch?.compareLocal;
  if (s.plannerMemory) {
    const note = add("details", ""),
      head = document.createElement("summary"),
      body = document.createElement("pre");
    head.textContent = t("クラウド設計の記録", "Planner memory");
    body.className = "code";
    body.textContent = [
      s.plannerMemory.intent,
      ...s.plannerMemory.decisions,
      ...s.plannerMemory.open.map((x) => t("未決: ", "Open: ") + x),
    ].join("\n");
    note.append(head, body);
  }
  if (s.assembly) {
    const simulation = add("a", t("部品の組み合わせを試す", "Try the assembled design"));
    simulation.href = "/api/build/assembly?revision=" + encodeURIComponent(s.revision);
    simulation.target = "_blank";
    simulation.rel = "noopener";
    add("p", t("使用部品", "Pinned modules") + " · " + Object.keys(s.assembly.pins).join(", "));
    const lab = add(
      "label",
      t("ローカルモデルの独立実装も照合する", "Compare an independent local implementation"),
    );
    lab.prepend(compare);
  }
  const button = add("button", t("Kuronに保存してローカルモデルで実装", "Save in Kuron and implement locally"));
  button.className = "b";
  const refresh = add("button", t("今の試作を照合基準にして実装", "Build against the current rehearsal"));
  refresh.className = "b";
  const state = add("p", "");
  const usage = add("small", "");
  const output = add("a", t("検証済みの実装を開く", "Open verified app"));
  output.target = "_blank";
  output.rel = "noopener";
  output.hidden = true;
  const diff = add("pre", "");
  diff.className = "code";
  diff.hidden = true;
  buildSubmissions(panel, { api, lang });
  let enabled = !!s.watch;
  function show(r) {
    usage.textContent =
      t("逆算の依頼 ", "Planner requests ") +
      r.plannerRequests +
      " · " +
      t("ローカル実装の呼び出し ", "Local build calls ") +
      r.localCalls;

    state.textContent = r.running
      ? t("ローカルで実装・照合中", "Building and comparing locally")
      : r.error ||
        (r.report
          ? "DOM " +
            r.report.domPassed +
            "/" +
            r.report.totalScreens +
            " · " +
            t("操作 ", "Steps ") +
            r.report.passed +
            "/" +
            r.report.total
          : "");
    if (r.report?.unrecorded?.length) {
      state.textContent += " · " + t("操作例未収録: ", "Unrecorded actions: ") + r.report.unrecorded.join(", ");
      output.textContent = t("実装候補を開く", "Open candidate");
    } else output.textContent = t("検証済みの実装を開く", "Open verified app");
    output.hidden = !r.app;
    if (r.app) output.href = "/api/build/app?revision=" + encodeURIComponent(r.revision);
    const differences = r.report?.failures?.length ? r.report.failures : r.report?.repairs;
    diff.hidden = !differences?.length;
    if (!diff.hidden) diff.textContent = JSON.stringify(differences, null, 2);
  }
  show(s);
  async function submit(refresh = false) {
    const val = ta.value;
    const r = await api("/api/build", {
      program,
      prompt: val === prompt ? null : val,
      model: model.value.trim(),
      scope: scope.value,
      compareLocal: compare.checked,
      refresh,
    });
    enabled = true;
    show(r);
    if (drafts.get(program)?.value === val) drafts.delete(program);
  }
  const fail = (e) => {
    if (panel.isConnected) state.textContent = e.message;
  };
  button.onclick = () => submit().catch(fail);
  refresh.onclick = () => submit(true).catch(fail);
  ta.oninput = scope.onchange = () => {
    clearTimeout(drafts.get(program)?.timer);
    const entry = { value: ta.value };
    drafts.set(program, entry);
    if (enabled) entry.timer = setTimeout(() => submit().catch(fail), 800);
  };
  async function poll() {
    if (!panel.isConnected || panel.closest("[hidden]")) return;
    try {
      show(await api("/api/build"));
    } catch (e) {
      fail(e);
    }
    if (panel.isConnected) setTimeout(poll, 1400);
  }
  setTimeout(poll, 1400);
}
