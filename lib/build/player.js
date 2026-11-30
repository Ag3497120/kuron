// Also runs as a standalone file without Kuron, Ollama or an internet connection.
(() => {
  const { design, sources } = JSON.parse(document.querySelector("#contract").textContent);
  const el = (id) => document.getElementById(id);
  const select = document.querySelector("select");
  const status = el("status");
  document.title = document.querySelector("h1").textContent = design.name;
  el("mode").textContent =
    design.purpose === "submission"
      ? "提出済み: " + design.submitted.join("、") + "（残りは設計の参照表示）"
      : design.purpose === "assembly"
        ? "部品シミュレーション"
        : sources
          ? "ローカル実装"
          : "Kuron の設計リハーサル";
  design.scenes.forEach((s, i) => select.add(new Option(s.name, String(i))));
  const canonical = (x) =>
    JSON.stringify(x, (_, v) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
        : v,
    );
  let state,
    index,
    busy = false;
  const current = () => design.scenes[Number(select.value)] ?? { name: "", steps: [] };
  if (!design.scenes.length) {
    select.hidden = true;
    el("step").hidden = true;
  }
  async function perform(event) {
    if (busy) throw Error("操作中です");
    busy = true;
    try {
      if (!sources) {
        let found;
        for (const scene of design.scenes) {
          let before = scene.before ?? design.initial;
          for (const step of scene.steps) {
            if (
              event.intent === step.action &&
              canonical(state) === canonical(before) &&
              canonical(event.inputs || {}) === canonical(step.inputs) &&
              canonical(event.item ?? null) === canonical(step.target ?? null) &&
              (!step.screen || step.screen === event.screen)
            )
              found = step;
            before = step.after;
          }
        }
        if (!found) throw Error("この操作はまだ設計で演じられていません。");
        state = found.after;
      } else {
        const source = sources[event.intent];
        if (typeof source !== "string") throw Error("未定義の操作");
        const program =
          '"use strict";const apply=function(state,inputs,target,screen){\n' +
          source +
          "\n};onmessage=e=>postMessage(JSON.stringify(apply(...e.data)))";
        const url = URL.createObjectURL(new Blob([program], { type: "text/javascript" }));
        const worker = new Worker(url);
        let timer;
        try {
          const raw = await new Promise((ok, fail) => {
            timer = setTimeout(() => fail(Error("操作がタイムアウトしました")), 1500);
            worker.onmessage = (e) => ok(e.data);
            worker.onerror = (e) => fail(Error(e.message));
            worker.postMessage([state, event.inputs || {}, event.item ?? null, event.screen ?? null]);
          });
          const next = JSON.parse(raw);
          if (!next || typeof next !== "object" || Array.isArray(next)) throw Error("状態の形式が不正です");
          state = next;
        } finally {
          clearTimeout(timer);
          worker.terminate();
          URL.revokeObjectURL(url);
        }
      }
      face.set({ state });
      status.textContent = event.intent;
    } finally {
      busy = false;
    }
  }
  const face = KuronFace.createFace({
    root: el("stage"),
    T: (k) => ({ error: "エラー", thinking: "処理中", empty: "空" })[k] || k,
    onPress: perform,
  });
  function reset() {
    if (busy) return;
    index = 0;
    state = current().before ?? design.initial;
    face.reset();
    face.set({ ir: KuronFace.faceIR(design), state });
    status.textContent = current().name;
    el("step").disabled = false;
  }
  select.onchange = el("reset").onclick = reset;
  el("step").onclick = async () => {
    if (busy) return;
    const step = current().steps[index];
    try {
      await perform({ intent: step.action, inputs: step.inputs, item: step.target, screen: step.screen });
      if (canonical(state) !== canonical(step.after)) throw Error("設計の期待状態と異なります");
      index++;
      el("step").disabled = index >= current().steps.length;
      status.textContent = current().name + " · " + index + "/" + current().steps.length + " · " + step.action;
    } catch (e) {
      status.textContent = e.message;
    }
  };
  reset();
})();
