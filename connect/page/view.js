// The page around the stage: reads it from the server, looks again every few seconds (Claude may be changing it) and sends
// the presses.
(function () {
  const here = location.pathname, frame = document.getElementById("stage"), say = document.getElementById("say");
  let version = 0, ready = false;
  async function look() {
    const r = await fetch(here + "/state");
    if (r.status === 401) return location.reload();
    if (!r.ok) return;
    const s = await r.json();
    if (s.waiting) say.textContent = `${s.waiting} 件の操作が Claude を待っています。チャットで「続けて」と伝えてください。`;
    if (!ready || s.version === version) return;
    version = s.version;
    frame.contentWindow.postMessage({ type: "kuron-stage", stage: s.stage }, "*");
  }
  window.addEventListener("message", async (e) => {
    if (e.source !== frame.contentWindow || !e.data) return;
    if (e.data.type === "kuron-frame-ready") { ready = true; version = 0; return look(); }
    if (e.data.type !== "kuron-press") return;
    let result = null;
    try {
      const r = await fetch(here + "/press", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(e.data.ev) }), j = await r.json();
      if (!r.ok) say.textContent = "うまくいきませんでした: " + (j.error || r.status);
      else if (j.played) { say.textContent = j.reply || ""; result = { text: j.reply || "" }; }
      else result = { notice: "この操作は Claude が演じます", keepInputs: true };
      await look();
    } catch { say.textContent = "つながりませんでした。もう一度押してください。"; }
    frame.contentWindow.postMessage({ type: "kuron-pressed", id: e.data.id, result }, "*");
  });
  setInterval(() => { if (!document.hidden) look().catch(() => {}); }, 4000);
})();
