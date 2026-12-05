// Draws a shared stage inside the viewer's sandboxed frame with kuron's own face (web/face.js), read-only: a press does
// nothing here (on kuron, the AI plays it). The stage comes from the viewer by postMessage and is drawn as the app draws it.
(function () {
  const T = (k) => ((window.KuronI18nTable && window.KuronI18nTable.face && window.KuronI18nTable.face[k]) || [k])[0];
  let face = null;
  window.addEventListener("message", (e) => {
    if (e.source !== window.parent || !e.data || e.data.type !== "kuron-stage") return;
    const st = e.data.stage;
    try {
      face ||= window.KuronFace.createFace({ root: document.getElementById("root"), T, onPress: () => null });
      const view = Object.assign({}, st.values || {}, st.collections || {}, { __sounds: (st.output && st.output.sounds) || [], __bands: (st.output && st.output.bands) || [] });
      face.set({ ir: window.KuronFace.faceIR(st), state: view });
      setTimeout(() => window.parent.postMessage({ type: "kuron-drawn", screens: (st.screens || []).length, height: document.documentElement.scrollHeight }, "*"), 120);
    } catch (err) {
      document.getElementById("root").textContent = "この舞台は描けませんでした: " + err.message;
      window.parent.postMessage({ type: "kuron-drawn", screens: 0, error: String(err.message) }, "*");
    }
  });
  window.parent.postMessage({ type: "kuron-frame-ready" }, "*");
})();
