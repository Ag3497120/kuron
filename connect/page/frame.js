// Draws the stage the page hands in and hands each press back; it can reach nothing else.
(function () {
  const T = (k) => ((window.KuronI18nTable && window.KuronI18nTable.face && window.KuronI18nTable.face[k]) || [k])[0];
  const waiting = new Map();
  let face = null, n = 0;
  const press = (ev) => new Promise((done) => { const id = ++n; waiting.set(id, done); window.parent.postMessage({ type: "kuron-press", id, ev: JSON.parse(JSON.stringify({ intent: ev.intent, screen: ev.screen, item: ev.item, inputs: ev.inputs })) }, "*"); });
  window.addEventListener("message", (e) => {
    if (e.source !== window.parent || !e.data) return;
    if (e.data.type === "kuron-pressed") { const done = waiting.get(e.data.id); waiting.delete(e.data.id); return done && done(e.data.result); }
    if (e.data.type !== "kuron-stage") return;
    const st = e.data.stage, root = document.getElementById("root");
    try {
      face ||= window.KuronFace.createFace({ root, T, onPress: press, onLive: press });
      face.set({ ir: window.KuronFace.faceIR(st), state: Object.assign({}, st.values, st.collections, { __sounds: (st.output && st.output.sounds) || [], __bands: (st.output && st.output.bands) || [] }) });
    } catch (err) { root.textContent = "この舞台は描けませんでした: " + err.message; }
  });
  window.parent.postMessage({ type: "kuron-frame-ready" }, "*");
})();
