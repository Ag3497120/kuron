// kuron for Mac's own frame in Japanese or English. The language is the one saved in this browser ("kuron.lang"), or else
// the system's (Japanese when it starts with "ja", English otherwise). In English, the frame's Japanese is replaced
// using window.KuronI18nTable (app/i18n-table.js), now and whenever the page changes, but never inside the person's or
// the designer's message bodies, the stage, code or the logo. KuronI18n.t(key) gives the stage's own words.
(function () {
  const table = window.KuronI18nTable || { exact: {}, patterns: [], phrases: [], face: {} };
  let saved = null;
  try { saved = localStorage.getItem("kuron.lang") } catch { }
  const lang = saved === "en" || saved === "ja" ? saved : String(navigator.language || "ja").toLowerCase().startsWith("ja") ? "ja" : "en";
  const japanese = /[\u3040-\u30ff\u3400-\u9fff]/;
  const skip = "#view-area, .look-aside, .msg.user .msg-body, .msg.assistant .msg-body, .tool-line, .task-name, pre, code, .logo";
  // The frame's own words inside the stage: kuron's messages and the views' labels, never what the designer put there.
  const frame = ".stage-empty, .v-computed, .v-error, .v-empty, .v-value-label, .v-trans > caption";
  const mine = (el) => !el.closest(skip) || !!el.closest(frame);
  const patterns = (table.patterns || []).map(([source, to]) => [new RegExp(source, "g"), to]);
  const phrases = [...(table.phrases || [])].sort((a, b) => b[0].length - a[0].length);
  function swap(s) {
    if (!s || !japanese.test(s)) return s;
    const k = s.trim();
    if (Object.prototype.hasOwnProperty.call(table.exact || {}, k)) return s.replace(k, table.exact[k]);
    for (const [re, to] of patterns) s = s.replace(re, to);
    for (const [ja, en] of phrases) if (s.includes(ja)) s = s.split(ja).join(en);
    return s;
  }
  function text(n) {
    const v = swap(n.nodeValue);
    if (v !== n.nodeValue) n.nodeValue = v;
  }
  function attrs(el) {
    for (const a of ["placeholder", "title", "aria-label", "alt"]) {
      const v = el.getAttribute(a);
      if (!v) continue;
      const t = swap(v);
      if (t !== v) el.setAttribute(a, t);
    }
  }
  function apply(root) {
    if (lang !== "en" || !root) return;
    if (root.nodeType === 3) {
      if (root.parentElement && mine(root.parentElement)) text(root);
      return;
    }
    if (root.nodeType !== 1) return;
    if (mine(root)) attrs(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeType === 1) {
        if (mine(n)) attrs(n);
      } else if (n.parentElement && mine(n.parentElement)) text(n);
    }
  }
  function t(key) {
    const e = (table.face || {})[key];
    return e ? (lang === "en" ? e[1] : e[0]) : key;
  }
  function set(l) {
    try { localStorage.setItem("kuron.lang", l) } catch { }
    location.reload();
  }
  window.KuronI18n = { lang, t, apply, set, text: (s) => (lang === "en" ? swap(s) : s) };
  document.documentElement.lang = lang;
  function start() {
    apply(document.body);
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === "childList") m.addedNodes.forEach(apply);
        else apply(m.target);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["placeholder", "title", "aria-label", "alt"] });
    const select = document.getElementById("lang-select");
    if (select) {
      select.value = lang;
      select.addEventListener("change", () => set(select.value));
    }
    // The Mac shell's menus follow the page's language, and the shell keeps it across restarts.
    const mac = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.kuron;
    if (mac) mac.postMessage({ id: 0, type: "setLang", lang });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
