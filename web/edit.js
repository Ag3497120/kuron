// Edit mode: the person changes the stage by hand. A bar of tools floats under the stage (choose and move, words,
// draw and ask, box and ask); only while a tool is on does touching the stage edit it instead of pressing it.
// A page is changed in its HTML text, only inside the edited element (web/edit-scan.js); a screen of ordinary parts
// is changed in its list of parts. Nothing here decides what anything means: the person decides, each edit is sent to
// the host with the text it was made against, and the designer (the AI) is told what changed.
(function () {
  const SVG = "http://www.w3.org/2000/svg";
  const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n };
  const X = () => window.KuronEditScan;
  const short = (s, n) => X().short(s, n);
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const FIELDS = ["text", "label", "empty"];

  // What can be put on the stage from the design panel: plain building blocks with no behaviour of their own. What a
  // button does is the person's words, which the designer (the AI) makes real.
  const BLOCKS = [
    { id: "heading", label: "見出し", words: "heading title 見出し タイトル", html: "<h2>見出し</h2>", part: { kind: "heading", text: "見出し" } },
    { id: "text", label: "文", words: "text paragraph 文 文章 説明", html: "<p>ここに文を書く</p>", part: { kind: "text", text: "ここに文を書く" } },
    { id: "button", label: "ボタン", words: "button ボタン 押す", html: '<button data-intent="{intent}">ボタン</button>', part: { kind: "button", text: "ボタン", intent: "{intent}" }, asks: true },
    { id: "input", label: "入力欄", words: "input field text 入力 テキスト 欄", html: '<input name="{name}" placeholder="入力">', part: { kind: "input", name: "{name}", label: "入力" } },
    { id: "select", label: "選択", words: "select choice dropdown 選択 プルダウン", html: '<select name="{name}"><option>選択肢 1</option><option>選択肢 2</option></select>', part: { kind: "select", name: "{name}", options: ["選択肢 1", "選択肢 2"] } },
    { id: "check", label: "チェック", words: "checkbox check チェック", html: '<label><input type="checkbox" name="{name}"> チェック</label>', part: null },
    { id: "image", label: "絵（絵文字）", words: "image picture emoji icon 画像 絵 アイコン", html: '<div style="font-size:48px;line-height:1">🖼️</div>', part: { kind: "image", text: "🖼️" } },
    { id: "divider", label: "区切り", words: "divider line hr 区切り 線", html: "<hr>", part: { kind: "divider" } },
    { id: "card", label: "カード", words: "card box panel カード 枠 箱", html: '<div style="border:1px solid #d0d0d0;border-radius:12px;padding:12px;margin:8px 0;background:#fff;color:#222"><h3 style="margin:0 0 6px">カード</h3><p style="margin:0">説明</p></div>', part: null },
  ];

  // area: where the stage is drawn · getWorld(): {data, view} · devices(): the face's devices · apply(edit): sends one
  // edit to the host · ask(text): a message to the designer · onTool(tool) · onChange(hint) · toast(text)
  window.KuronEdit = function ({ area, getWorld, devices, apply, ask, onTool, onChange, toast, onView = () => {}, onOnly = () => {} }) {
    let tool = null, sel = null, drag = null, ink = null, editor = null, popover = null, raf = 0;
    const done = []; // the edits made, newest last: { note, edit, back }

    const view = () => (getWorld() || {}).view || {};
    const data = () => (getWorld() || {}).data || {};
    const screenDef = (name) => (data().screens || []).find((s) => s.name === name);
    const same = (a, b) => !!a && !!b && a.kind === b.kind && (a.kind === "page" ? a.name === b.name && a.start === b.start : a.screen === b.screen && a.path === b.path);
    const listAt = (parts, path) => (path.includes(".") ? (parts[+path.split(".")[0]].row ||= []) : parts);
    const idx = (path) => +path.split(".").pop();
    const parentOf = (path) => (path.includes(".") ? path.split(".")[0] : "");
    const pathAt = (path, j) => (path.includes(".") ? path.split(".")[0] + "." + j : String(j));
    const partName = (p) => "部品「" + short(p.text || p.label || p.name || p.collection || p.value || p.kind, 40) + "」（" + p.kind + "）";
    const tagOf = (html, start) => {
      try { const w = X().textOf(html, start); return short(X().startTag(html, start), 90) + (w ? "「" + short(w, 30) + "」" : "") } catch { return "(要素)" }
    };

    // what edit mode can change, from an element of the stage
    function targetOf(n) {
      if (!n || n.nodeType !== 1 || !n.dataset) return null;
      if (n.dataset.kuronAt) { const a = X().parseAt(n.dataset.kuronAt); return a ? { kind: "page", name: a.name, start: a.start } : null }
      if (n.dataset.kpart) { const i = n.dataset.kpart.lastIndexOf("|"); return { kind: "part", screen: n.dataset.kpart.slice(0, i), path: n.dataset.kpart.slice(i + 1) } }
      return null;
    }
    // from an element up to the stage area, crossing out of pages (their shadow roots)
    function chain(n) {
      const out = [];
      while (n && n !== area && n !== document) { if (n.nodeType === 1) out.push(n); n = n.parentNode && n.parentNode.nodeType === 11 && n.parentNode.host ? n.parentNode.host : n.parentNode }
      return out;
    }
    function deepAt(x, y) { let n = document.elementFromPoint(x, y); while (n && n.shadowRoot) { const m = n.shadowRoot.elementFromPoint(x, y); if (!m || m === n) break; n = m } return n }
    function hit(n) { for (const m of chain(n)) { const t = targetOf(m); if (t) return { ...t, node: m } } return null }
    // every drawn copy of a chosen element (a row of a list is drawn once per item)
    function nodesOf(s) {
      if (!s) return [];
      if (s.kind === "part") return [...area.querySelectorAll("[data-kpart]")].filter((n) => n.dataset.kpart === s.screen + "|" + s.path);
      const want = s.name + "@" + s.start, out = [];
      for (const h of area.querySelectorAll(".pg")) if (h.shadowRoot) for (const n of h.shadowRoot.querySelectorAll("[data-kuron-at]")) if (n.dataset.kuronAt === want) out.push(n);
      return out;
    }
    function marked() {
      const out = [...area.querySelectorAll("[data-kpart]")];
      for (const h of area.querySelectorAll(".pg")) if (h.shadowRoot) out.push(...h.shadowRoot.querySelectorAll("[data-kuron-at]"));
      return out;
    }
    function screenOf(n) {
      const fig = chain(n).find((m) => m.dataset && m.dataset.dev);
      const d = fig && (devices() || []).find((x) => x.key === fig.dataset.dev);
      return d ? d.screen : "";
    }

    /* ---------- what is drawn over the stage: the chosen element, the place to drop, the handles, the ink ---------- */
    const layer = el("div", "ked-layer"), boxes = el("div"), hover = el("div", "ked-hover"), line = el("div", "ked-line"), ghost = el("div", "ked-ghost");
    const handles = ["e", "s", "se"].map((d) => { const h = el("div", "ked-handle ked-" + d); h.dataset.dir = d; h.title = "引っ張って広げる"; return h });
    const inkSvg = document.createElementNS(SVG, "svg");
    inkSvg.setAttribute("class", "ked-ink");
    layer.append(inkSvg, boxes, hover, line, ghost, ...handles);
    layer.hidden = hover.hidden = line.hidden = ghost.hidden = true;
    document.body.append(layer);
    const put = (d, b, r) => { d.style.left = b.left - r.left + "px"; d.style.top = b.top - r.top + "px"; d.style.width = Math.max(0, b.width) + "px"; d.style.height = Math.max(0, b.height) + "px" };
    // a box is cut where the element is cut: by a device's screen, or a strip inside a page that scrolls
    const clips = new WeakMap();
    function seen(n) {
      let list = clips.get(n);
      if (!list) {
        list = chain(n).slice(1).filter((m) => { const cs = getComputedStyle(m); return cs.overflowX !== "visible" || cs.overflowY !== "visible" });
        clips.set(n, list);
      }
      const b = n.getBoundingClientRect();
      let L = b.left, T = b.top, R = b.right, B = b.bottom;
      for (const m of list) { const q = m.getBoundingClientRect(); L = Math.max(L, q.left); T = Math.max(T, q.top); R = Math.min(R, q.right); B = Math.min(B, q.bottom) }
      return R > L && B > T ? { left: L, top: T, width: R - L, height: B - T } : null;
    }
    function place() {
      const r = area.getBoundingClientRect();
      Object.assign(layer.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
      ctl.hidden = nav.hidden = !v3.on;
      if (v3.on) {
        if (v3.dirty && !v3.busy) lay();
        if (v3.refit && !v3.busy) { v3.refit = false; fit(260) }
        for (const d of boxes.children) d.hidden = true;
        for (const h of handles) h.hidden = true;
        hover.hidden = true;
        return;
      }
      const ns = nodesOf(sel);
      while (boxes.children.length < ns.length) boxes.append(el("div", "ked-box"));
      [...boxes.children].forEach((d, i) => {
        const v = i < ns.length ? seen(ns[i]) : null;
        d.hidden = !v;
        if (v) { put(d, v, r); d.classList.toggle("more", i > 0) }
      });
      const b = ns[0] && seen(ns[0]) && ns[0].getBoundingClientRect(), show = !!(b && tool === "move" && sel.kind === "page" && (!drag || drag.resize));
      for (const h of handles) {
        h.hidden = !show;
        if (!show) continue;
        const x = h.dataset.dir === "s" ? b.left + b.width / 2 : b.right, y = h.dataset.dir === "e" ? b.top + b.height / 2 : b.bottom;
        h.style.left = x - r.left - 6 + "px";
        h.style.top = y - r.top - 6 + "px";
      }
    }
    function loop() {
      raf = 0;
      if (!tool && !sel && !ink) { layer.hidden = true; return }
      layer.hidden = false;
      place();
      raf = requestAnimationFrame(loop);
    }
    const wake = () => { if (!raf) raf = requestAnimationFrame(loop) };

    function select(t) {
      sel = t ? (t.kind === "page" ? { kind: "page", name: t.name, start: t.start } : { kind: "part", screen: t.screen, path: t.path }) : null;
      closeEditor();
      if (v3.on) { mark3d(); drawMonitor() }
      wake();
      onChange();
    }
    function setTool(t) {
      if (v3.on && t !== "move") view3d(false);
      tool = t || null;
      closeEditor();
      if (!tool) { clearInk(); hover.hidden = true }
      area.classList.toggle("editing", !!tool);
      area.dataset.tool = tool || "";
      onTool(tool);
      wake();
      onChange();
    }

    /* ---------- sending an edit ---------- */
    async function commit(edit, note, next) {
      try { await apply({ ...edit, note }) } catch (e) { toast(e.message); return false }
      done.push({ note, edit, back: { ...edit, base: edit.next, next: edit.base } });
      if (next !== undefined) sel = next;
      if (v3.on) v3.dirty = true;
      wake();
      onChange();
      return true;
    }
    const commitParts = (s, parts, note, next) => commit({ kind: "screen", name: s.name, base: JSON.stringify(s.parts || []), next: JSON.stringify(parts) }, note, next);
    async function undo() {
      const last = done[done.length - 1];
      if (!last) return toast("元に戻すものがありません");
      try { await apply({ ...last.back, note: "元に戻した: " + last.note, undoOf: last.note }) } catch (e) { return toast(e.message) }
      done.pop();
      sel = null;
      wake();
      onChange();
    }

    /* ---------- touching the stage while a tool is on ---------- */
    for (const t of ["click", "dblclick", "mousedown", "mouseup", "auxclick", "dragstart"]) area.addEventListener(t, (e) => { if (tool) { e.preventDefault(); e.stopPropagation() } }, true);
    area.addEventListener("pointerdown", (e) => {
      if (!tool || (e.button && !(v3.on && e.button === 1))) return;
      e.preventDefault();
      e.stopPropagation();
      if (v3.on) return down3d(e, hit3(e.composedPath()[0]));
      const t = hit(e.composedPath()[0]);
      if (tool === "move") downMove(e, t);
      else if (tool === "text") downText(t);
      else downInk(e);
    }, true);
    area.addEventListener("pointermove", (e) => {
      if (v3.on) return hover3d(drag || v3.busy ? null : hit3(e.composedPath()[0]));
      if (!tool || drag || ink || (tool !== "move" && tool !== "text")) { hover.hidden = true; return }
      const t = hit(e.composedPath()[0]);
      if (!t || same(t, sel)) { hover.hidden = true; return }
      const v = seen(t.node);
      if (v) put(hover, v, area.getBoundingClientRect());
      hover.hidden = !v;
    }, true);
    area.addEventListener("pointerleave", (e) => { if (e.target === area) hover.hidden = true }, true);

    // choose and move: a press chooses; dragging puts it before or after another element of the same page or list
    function sideways(m) {
      const p = m.parentElement || (m.parentNode && m.parentNode.host) || null;
      if (!p) return false;
      const ps = getComputedStyle(p);
      if (/flex/.test(ps.display)) return /row/.test(ps.flexDirection);
      if (/grid/.test(ps.display)) return ps.gridTemplateColumns.trim().split(/\s+/).length > 1;
      return /^inline/.test(getComputedStyle(m).display);
    }
    function dropAt(x, y, from, range) {
      for (const m of chain(deepAt(x, y))) {
        const t = targetOf(m);
        if (!t) continue;
        if (from) {
          if (t.kind !== from.kind) continue;
          if (t.kind === "page" && (t.name !== from.name || (range && t.start >= range[0] && t.start < range[1]))) continue;
          if (t.kind === "part" && (t.screen !== from.screen || t.path === from.path || parentOf(t.path) !== parentOf(from.path))) continue;
        }
        const b = m.getBoundingClientRect(), across = sideways(m);
        return { ...t, node: m, rect: b, across, where: (across ? x < b.left + b.width / 2 : y < b.top + b.height / 2) ? "before" : "after" };
      }
      return null;
    }
    function showLine(t) {
      line.hidden = !t;
      if (!t) return;
      const r = area.getBoundingClientRect(), b = t.rect;
      if (t.across) put(line, { left: (t.where === "before" ? b.left : b.right) - 2, top: b.top, width: 4, height: b.height }, r);
      else put(line, { left: b.left, top: (t.where === "before" ? b.top : b.bottom) - 2, width: b.width, height: 4 }, r);
    }
    function downMove(e, t) {
      if (!t) return select(null);
      if (!same(t, sel)) select(t);
      const from = { ...sel }, x0 = e.clientX, y0 = e.clientY, b = t.node.getBoundingClientRect();
      let range = null;
      if (from.kind === "page") { const f = X().elements(view()[from.name] || "").find((x) => x.start === from.start); range = f ? [f.start, f.end] : null }
      drag = { on: false, target: null };
      const move = (ev) => {
        if (!drag.on && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 6) return;
        drag.on = true;
        hover.hidden = true;
        drag.target = dropAt(ev.clientX, ev.clientY, from, range);
        put(ghost, { left: b.left + ev.clientX - x0, top: b.top + ev.clientY - y0, width: b.width, height: b.height }, area.getBoundingClientRect());
        ghost.hidden = false;
        showLine(drag.target);
      };
      const up = () => {
        removeEventListener("pointermove", move, true);
        removeEventListener("pointerup", up, true);
        removeEventListener("pointercancel", up, true);
        const d = drag;
        drag = null;
        line.hidden = ghost.hidden = true;
        if (d && d.on && d.target) moveTo(from, d.target);
      };
      addEventListener("pointermove", move, true);
      addEventListener("pointerup", up, true);
      addEventListener("pointercancel", up, true);
    }
    async function moveTo(from, t) {
      if (from.kind === "page") {
        const html = view()[from.name];
        let r;
        try { r = X().move(html, from.start, t.start, t.where) } catch (e) { return toast(e.message) }
        return commit({ kind: "page", name: from.name, base: html, next: r.html }, `動かした: ${tagOf(html, from.start)} を ${tagOf(html, t.start)} の${t.where === "before" ? "前" : "後ろ"}へ`, { kind: "page", name: from.name, start: r.at });
      }
      const s = screenDef(from.screen);
      if (!s) return;
      const parts = clone(s.parts || []), list = listAt(parts, from.path), i = idx(from.path), target = list[idx(t.path)];
      const [p] = list.splice(i, 1);
      const j = list.indexOf(target) + (t.where === "after" ? 1 : 0);
      list.splice(j, 0, p);
      return commitParts(s, parts, `動かした: ${partName(p)} を ${partName(target)} の${t.where === "before" ? "前" : "後ろ"}へ`, { kind: "part", screen: from.screen, path: pathAt(from.path, j) });
    }

    // the handles on the right, the bottom and the corner make a page's element wider or taller
    for (const h of handles)
      h.addEventListener("pointerdown", (e) => {
        if (!sel || sel.kind !== "page" || e.button) return;
        e.preventDefault();
        e.stopPropagation();
        const ns = nodesOf(sel), s0 = { ...sel };
        if (!ns.length) return;
        const b = ns[0].getBoundingClientRect(), cs = getComputedStyle(ns[0]), px = (k) => parseFloat(cs[k]) || 0;
        // a device drawn at its real size may be scaled down to fit the stage: the pointer's pixels are not the page's
        const kx = ns[0].offsetWidth ? b.width / ns[0].offsetWidth : 1, ky = ns[0].offsetHeight ? b.height / ns[0].offsetHeight : 1;
        const padW = cs.boxSizing === "border-box" ? 0 : px("paddingLeft") + px("paddingRight") + px("borderLeftWidth") + px("borderRightWidth");
        const padH = cs.boxSizing === "border-box" ? 0 : px("paddingTop") + px("paddingBottom") + px("borderTopWidth") + px("borderBottomWidth");
        const dir = h.dataset.dir, x0 = e.clientX, y0 = e.clientY;
        let w = null, hh = null;
        drag = { resize: true };
        try { h.setPointerCapture(e.pointerId) } catch {}
        const move = (ev) => {
          if (dir !== "s") w = Math.max(16, Math.round((b.width + ev.clientX - x0) / (kx || 1) - padW));
          if (dir !== "e") hh = Math.max(12, Math.round((b.height + ev.clientY - y0) / (ky || 1) - padH));
          for (const n of ns) { if (w != null) n.style.width = w + "px"; if (hh != null) n.style.height = hh + "px" }
        };
        const up = async () => {
          h.removeEventListener("pointermove", move);
          h.removeEventListener("pointerup", up);
          h.removeEventListener("pointercancel", up);
          drag = null;
          if (w == null && hh == null) return;
          const props = {};
          if (w != null) props.width = w + "px";
          if (hh != null) props.height = hh + "px";
          await setSize(s0, props);
        };
        h.addEventListener("pointermove", move);
        h.addEventListener("pointerup", up);
        h.addEventListener("pointercancel", up);
      });
    async function setSize(s0, props) {
      const html = view()[s0.name];
      let r;
      try { r = X().setStyle(html, s0.start, props) } catch (e) { return toast(e.message) }
      const said = Object.entries(props).map(([k, v]) => ({ width: "幅", height: "高さ" }[k] || k) + " " + (v || "なし")).join("・");
      return commit({ kind: "page", name: s0.name, base: html, next: r.html }, `大きさ: ${tagOf(html, s0.start)} を ${said} に`, { ...s0, start: r.at });
    }

    // words: the element's own words open in place, with values in braces as names
    function downText(t) {
      if (!t) return select(null);
      select(t);
      if (t.kind === "page") {
        const html = view()[t.name];
        let words = null;
        try { words = X().textOf(html, t.start) } catch (e) { return toast(e.message) }
        if (words === null) return toast("この要素の中には別の要素があります。文字の部分を選んでください");
        return openEditor(t.node, words, (next) => act("words", next));
      }
      const s = screenDef(t.screen), p = s && listAt(clone(s.parts || []), t.path)[idx(t.path)];
      const field = p && FIELDS.find((k) => typeof p[k] === "string");
      if (!field) return toast("この部品には直せる文字がありません");
      openEditor(t.node, p[field], (next) => act("words", next));
    }
    function openEditor(node, words, save) {
      closeEditor();
      const b = node.getBoundingClientRect(), cs = getComputedStyle(node), ta = el("textarea", "ked-editor");
      ta.value = words;
      ta.rows = Math.min(6, Math.max(1, words.split("\n").length));
      Object.assign(ta.style, { left: b.left + "px", top: b.top + "px", width: Math.max(160, b.width) + "px", minHeight: Math.max(30, b.height) + "px", fontSize: cs.fontSize, fontFamily: cs.fontFamily, fontWeight: cs.fontWeight });
      document.body.append(ta);
      ta.focus();
      ta.select();
      let closed = false;
      const finish = async (keep) => {
        if (closed) return;
        closed = true;
        editor = null;
        ta.remove();
        if (keep && ta.value !== words) await save(ta.value);
      };
      ta.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); finish(true) }
        else if (e.key === "Escape") { e.preventDefault(); finish(false) }
      });
      ta.addEventListener("blur", () => finish(true));
      editor = { close: () => finish(false) };
    }
    function closeEditor() { if (editor) editor.close() }

    // draw or box, then ask: the elements under the ink go to the designer with the person's words
    function clearInk() {
      inkSvg.textContent = "";
      ink = null;
      if (popover) { popover.remove(); popover = null }
    }
    function downInk(e) {
      clearInk();
      const pen = tool === "pen", r = area.getBoundingClientRect(), pts = [[e.clientX, e.clientY]];
      const shape = document.createElementNS(SVG, pen ? "path" : "rect");
      inkSvg.append(shape);
      ink = { pen, pts, items: [] };
      wake();
      const draw = () => {
        if (pen) return shape.setAttribute("d", "M" + pts.map(([x, y]) => x - r.left + " " + (y - r.top)).join(" L"));
        const [a, z] = [pts[0], pts[pts.length - 1]];
        shape.setAttribute("x", Math.min(a[0], z[0]) - r.left);
        shape.setAttribute("y", Math.min(a[1], z[1]) - r.top);
        shape.setAttribute("width", Math.abs(z[0] - a[0]));
        shape.setAttribute("height", Math.abs(z[1] - a[1]));
      };
      draw();
      const move = (ev) => { pts.push([ev.clientX, ev.clientY]); draw() };
      const up = () => {
        removeEventListener("pointermove", move, true);
        removeEventListener("pointerup", up, true);
        removeEventListener("pointercancel", up, true);
        finishInk();
      };
      addEventListener("pointermove", move, true);
      addEventListener("pointerup", up, true);
      addEventListener("pointercancel", up, true);
    }
    function finishInk() {
      const { pen, pts } = ink, found = [];
      const add = (t) => { if (t && !found.some((x) => same(x, t))) found.push(t) };
      const [a, z] = [pts[0], pts[pts.length - 1]];
      const L = Math.min(a[0], z[0]), R = Math.max(a[0], z[0]), T = Math.min(a[1], z[1]), B = Math.max(a[1], z[1]);
      if (pen || R - L < 8 || B - T < 8) for (let i = 0; i < pts.length; i += 3) add(hit(deepAt(pts[i][0], pts[i][1])));
      else {
        // the outermost elements wholly inside the box
        const inside = new Set(marked().filter((n) => { const q = n.getBoundingClientRect(); return q.width > 0 && q.left >= L - 1 && q.right <= R + 1 && q.top >= T - 1 && q.bottom <= B + 1 }));
        for (const n of inside) if (!chain(n).slice(1).some((m) => inside.has(m))) add({ ...targetOf(n), node: n });
        // nothing wholly inside: the element the box was drawn on
        if (!found.length) add(hit(deepAt((L + R) / 2, (T + B) / 2)));
      }
      ink.items = found.slice(0, 8);
      openAsk(z);
    }
    function describe(t) {
      const where = t.kind === "page" ? screenOf(t.node) : t.screen;
      if (t.kind === "page") { const html = view()[t.name] || ""; let o = ""; try { o = X().outer(html, t.start) } catch {} return `画面「${where}」のページ ${t.name}: ${short(o, 300)}` }
      const s = screenDef(t.screen), p = s && listAt(clone(s.parts || []), t.path)[idx(t.path)];
      return `画面「${where}」の部品 ${t.path}: ${short(JSON.stringify(p || {}), 300)}`;
    }
    function openAsk(at) {
      const form = el("form", "ked-ask"), input = el("input"), go = el("button", "btn primary", "AI に頼む"), x = el("button", "ked-x", "✕");
      const what = ink.items.length ? ink.items.map((t) => (t.kind === "page" ? tagOf(view()[t.name] || "", t.start) : partName(listAt(clone(screenDef(t.screen)?.parts || []), t.path)[idx(t.path)] || { kind: "?" }))).join(" / ") : "印の下に要素が見つかりませんでした（場所も言葉で伝えてください）";
      input.placeholder = "ここをどうしたい？（色、大きさ、押したら何が起きるか…）";
      go.type = "submit";
      x.type = "button";
      x.title = "やめる";
      x.onclick = clearInk;
      form.append(el("div", "ked-ask-what", what), input, go, x);
      form.style.left = Math.max(8, Math.min(innerWidth - 440, at[0] - 40)) + "px";
      form.style.top = Math.max(8, Math.min(innerHeight - 120, at[1] + 14)) + "px";
      form.onsubmit = async (e) => {
        e.preventDefault();
        const words = input.value.trim();
        if (!words) return input.focus();
        const msg = words + "\n\n[舞台で印を付けたところ]\n" + (ink.items.length ? ink.items.map((t) => "- " + describe(t)).join("\n") : "- （印の下に要素なし）");
        go.disabled = true;
        try { await ask(msg); clearInk() } catch (err) { go.disabled = false; toast(err.message) }
      };
      input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") clearInk() });
      document.body.append(form);
      popover = form;
      input.focus();
    }

    /* ---------- keys while a tool is on ---------- */
    addEventListener("keydown", (e) => {
      if (!tool) return;
      const t = e.composedPath()[0];
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;   // typing somewhere
      const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
      if (v3.on && e.code === "Space") { if (!space) { space = true; area.classList.add("k3-pan") } e.preventDefault(); e.stopPropagation(); return }
      if (v3.on && !mod && (e.key === "0" || k === "f")) { fit(); e.preventDefault(); e.stopPropagation(); return }
      if (v3.on && !mod && (e.key === "+" || e.key === "=" || e.key === "-")) { zoomBy(e.key === "-" ? 0.8 : 1.25); e.preventDefault(); e.stopPropagation(); return }
      if (e.key === "Escape") { if (ink) clearInk(); else if (sel) select(null); else if (v3.on) view3d(false); else setTool(null) }
      else if (mod && k === "z") undo();
      else if (sel && !mod && (e.key === "Delete" || e.key === "Backspace")) act("remove");
      else if (sel && mod && k === "d") act("duplicate");
      else if (sel && !mod && (e.key === "ArrowUp" || e.key === "ArrowLeft")) act("earlier");
      else if (sel && !mod && (e.key === "ArrowDown" || e.key === "ArrowRight")) act("later");
      else if (!mod && !e.altKey && ["v", "t", "p", "r"].includes(k)) setTool({ v: "move", t: "text", p: "pen", r: "box" }[k]);
      else return;
      e.preventDefault();
      e.stopPropagation();
    }, true);

    /* ---------- what the design panel does to the chosen element ---------- */
    function sibling(html, start, dir) {
      const list = X().elements(html), k = list.findIndex((x) => x.start === start);
      if (k < 0) return null;
      const sibs = list.filter((x) => x.parent === list[k].parent), i = sibs.indexOf(list[k]);
      return sibs[i + dir] ? sibs[i + dir].start : null;
    }
    async function act(name, arg) {
      if (!sel) return toast("先に舞台で要素を選んでください");
      const s0 = { ...sel };
      if (name === "outer") {
        const n = nodesOf(s0)[0];
        for (const m of n ? chain(n).slice(1) : []) { const t = targetOf(m); if (t) return select(t) }
        return toast("これより外側はありません");
      }
      if (s0.kind === "page") {
        const html = view()[s0.name];
        if (typeof html !== "string") return;
        let r, note;
        try {
          if (name === "remove") { note = `消した: ${tagOf(html, s0.start)}`; r = X().remove(html, s0.start) }
          else if (name === "duplicate") { note = `複製した: ${tagOf(html, s0.start)}`; r = X().duplicate(html, s0.start) }
          else if (name === "earlier" || name === "later") {
            const to = sibling(html, s0.start, name === "earlier" ? -1 : 1);
            if (to == null) return;
            note = `動かした: ${tagOf(html, s0.start)} を${name === "earlier" ? "前" : "後ろ"}へ`;
            r = X().move(html, s0.start, to, name === "earlier" ? "before" : "after");
          }
          else if (name === "words") { note = `文字: ${short(X().startTag(html, s0.start), 60)} 「${short(X().textOf(html, s0.start), 50)}」→「${short(arg, 50)}」`; r = X().setText(html, s0.start, arg) }
          else if (name === "intent") { note = `押したら: ${tagOf(html, s0.start)} → 「${arg || "（なし）"}」`; r = X().setAttr(html, s0.start, "data-intent", arg || null) }
          else if (name === "part") { const old = X().attr(html, s0.start, "data-kuron-part") || ""; const refs = [...new Set([...old.split(/\s+/).filter(Boolean), arg])].join(" "); note = `部品を添えた: ${tagOf(html, s0.start)} の動きに ${arg}`; r = X().setAttr(html, s0.start, "data-kuron-part", refs) }
          else if (name === "size") return setSize(s0, arg);
          else if (name === "nudge" || name === "layer") {
            const st = X().styleOf(html, s0.start), px = (v) => (/^-?[\d.]+px$/.test(v || "") ? parseFloat(v) : 0), props = {};
            const n0 = nodesOf(s0)[0], flat = !n0 || getComputedStyle(n0).position === "static";
            if (flat) props.position = "relative";
            if (name === "nudge") {
              props.left = Math.round(px(st.left) + arg.dx) + "px";
              props.top = Math.round(px(st.top) + arg.dy) + "px";
              note = `動かした（立体）: ${tagOf(html, s0.start)} を 横 ${arg.dx}px・縦 ${arg.dy}px`;
            } else {
              const z = (parseInt(st["z-index"], 10) || (n0 ? parseInt(getComputedStyle(n0).zIndex, 10) || 0 : 0)) + arg;
              props["z-index"] = String(z);
              note = `重なり: ${tagOf(html, s0.start)} を${arg > 0 ? "手前" : "奥"}へ（z-index ${z}）`;
            }
            r = X().setStyle(html, s0.start, props);
          }
          else return;
        } catch (e) { return toast(e.message) }
        return commit({ kind: "page", name: s0.name, base: html, next: r.html }, note, r.at == null ? null : { kind: "page", name: s0.name, start: r.at });
      }
      const s = screenDef(s0.screen);
      if (!s) return;
      const parts = clone(s.parts || []), list = listAt(parts, s0.path), i = idx(s0.path), p = list[i];
      if (!p) return;
      let note, next = { ...s0 };
      if (name === "remove") { list.splice(i, 1); note = `消した: ${partName(p)}`; next = null }
      else if (name === "duplicate") { list.splice(i + 1, 0, clone(p)); note = `複製した: ${partName(p)}`; next = { ...s0, path: pathAt(s0.path, i + 1) } }
      else if (name === "earlier" || name === "later") {
        const j = i + (name === "earlier" ? -1 : 1);
        if (j < 0 || j >= list.length) return;
        list.splice(i, 1);
        list.splice(j, 0, p);
        note = `動かした: ${partName(p)} を${name === "earlier" ? "前" : "後ろ"}へ`;
        next = { ...s0, path: pathAt(s0.path, j) };
      }
      else if (name === "words") { const f = FIELDS.find((k) => typeof p[k] === "string") || "text"; note = `文字: ${partName(p)} 「${short(p[f] || "", 50)}」→「${short(arg, 50)}」`; p[f] = arg }
      else if (name === "intent") { note = `押したら: ${partName(p)} → 「${arg || "（なし）"}」`; if (arg) p.intent = arg; else delete p.intent }
      else if (name === "part") { note = `部品を添えた: ${partName(p)} の動きに ${arg}`; p.parts = [...new Set([...(p.parts || []), arg])] }
      else if (name === "size" || name === "nudge" || name === "layer") return toast("部品の画面の要素は、大きさや位置・重なりを変えられません（AI に頼んでください）");
      else return;
      return commitParts(s, parts, note, next);
    }

    // a building block goes after the chosen element, or where it is dropped on the stage. The words it starts with
    // follow the stage's language (or the page's, when the stage names none), so an English stage gets English ones.
    const BLOCK_EN = { "新しいボタン": "new button", "ここに文を書く": "Write something here", "選択肢 1": "Option 1", "選択肢 2": "Option 2", "見出し": "Heading", "ボタン": "Button", "入力": "Input", "チェック": "Check", "カード": "Card", "説明": "Description" };
    const english = () => { const l = String(data().lang || "").trim(); return l ? !/^(ja|日本)/i.test(l) : (window.KuronI18n && window.KuronI18n.lang) === "en" };
    const startWords = (s) => (english() ? s.replace(/新しいボタン|ここに文を書く|選択肢 [12]|見出し|ボタン|入力|チェック|カード|説明/g, (m) => BLOCK_EN[m]) : s);
    function freeName(html, base) { let i = 1; while (new RegExp(`name\\s*=\\s*["']?${base}${i}(?![0-9])`).test(html)) i++; return base + i }
    async function putBlock(id, at) {
      const B = BLOCKS.find((b) => b.id === id);
      if (!B) return;
      const t = at || (sel ? { ...sel, where: "after" } : null);
      if (!t) return toast("置きたい場所の要素を舞台で選ぶか、部品を舞台へドラッグしてください");
      if (!tool) setTool("move");
      if (t.kind === "page") {
        const html = view()[t.name];
        if (typeof html !== "string") return;
        const piece = startWords(B.html.replace(/\{name\}/g, freeName(html, "field")).replace(/\{intent\}/g, "新しいボタン"));
        let r;
        try { r = X().insert(html, t.start, t.where || "after", piece) } catch (e) { return toast(e.message) }
        const ok = await commit({ kind: "page", name: t.name, base: html, next: r.html }, `置いた: ${B.label} ${short(piece, 80)}`, { kind: "page", name: t.name, start: r.at });
        if (ok && B.asks) onChange({ ask: "intent" });
        return ok;
      }
      if (!B.part) return toast(`「${B.label}」はこの画面（ふつうの部品の画面）には置けません。AI に頼んでください`);
      const s = screenDef(t.screen);
      if (!s) return;
      const parts = clone(s.parts || []), list = listAt(parts, t.path), j = idx(t.path) + ((t.where || "after") === "after" ? 1 : 0);
      const p = JSON.parse(startWords(JSON.stringify(B.part).replace(/\{name\}/g, "field" + (parts.length + 1)).replace(/\{intent\}/g, "新しいボタン")));
      list.splice(j, 0, p);
      const ok = await commitParts(s, parts, `置いた: ${partName(p)}`, { kind: "part", screen: t.screen, path: pathAt(t.path, j) });
      if (ok && B.asks) onChange({ ask: "intent" });
      return ok;
    }
    area.addEventListener("dragover", (e) => {
      if (![...(e.dataTransfer?.types || [])].includes("text/x-kuron-block")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      if (!tool) setTool("move");
      showLine(dropAt(e.clientX, e.clientY, null, null));
    }, true);
    area.addEventListener("dragleave", (e) => { if (e.target === area) line.hidden = true }, true);
    area.addEventListener("drop", (e) => {
      const id = e.dataTransfer?.getData("text/x-kuron-block");
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      line.hidden = true;
      const t = dropAt(e.clientX, e.clientY, null, null);
      if (!t) return toast("ほかの要素の前か後ろに置いてください");
      putBlock(id, t);
    }, true);

    /* ---------- the microscope: the screens as a stack of layers in 3D ---------- */
    // One device at a time (the bar at the top switches it). Each element is lifted above the one it sits in, straight
    // up, as stairs to the side, or spread sideways (positioned elements with a z-index a little more), so the device
    // shows how its screen is built: a drag on empty space turns it, the wheel zooms, a slider spreads the layers and
    // another hides what lies deeper than a depth (a section). The small monitor at the bottom shows the levels: only
    // the level chosen there can be touched, or every level when the person chooses so. The layers rise out of the
    // screen when the microscope opens and are drawn back into it when it closes. Only the drawing changes, with inline
    // styles on what the face drew (dropped when the stage is drawn again). Dragging an element moves it in its plane,
    // Shift+drag lifts it above the others or lowers it: both are edits of its style in the page's text, like every edit.
    const v3 = { on: false, busy: false, rx: -18, ry: 28, zoom: 0.85, px: 0, py: 0, refit: false, gap: 28, depth: 0, max: 1, mode: "stack", level: null, dev: null, counts: [], nodes: [], dirty: true };
    const STEP = { stack: [0, 0, 1], stairs: [0.9, -0.5, 0.5], side: [1.4, 0, 0.15] };
    const depthOf = new WeakMap();
    const STYLE3D = ":host{contain:none!important;transform-style:preserve-3d!important}*{transform-style:preserve-3d!important}[data-kuron-at]{box-shadow:0 0 0 1px rgba(75,116,255,.3)}[data-k3on]{box-shadow:0 0 0 2px rgba(255,159,28,.9)!important}[data-k3sel]{outline:2px solid #4b74ff!important;outline-offset:1px}[data-k3hov]{outline:1px dashed #4b74ff!important;outline-offset:1px}";
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
    const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
    const figures = () => [...area.querySelectorAll("figure[data-dev]")];
    const kbtn = (label, fn, cls = "") => { const b = el("button", cls, label); b.type = "button"; b.onclick = fn; return b };
    const krow = (label, ...kids) => { const d = el("div", "k3-row"); d.append(el("span", "", label), ...kids); return d };
    // the knobs (top left)
    const ctl = el("div", "k3-ctl"), gapIn = el("input"), depthIn = el("input"), depthOut = el("span", "k3-out"), modes = el("span", "k3-modes");
    gapIn.type = depthIn.type = "range";
    Object.assign(gapIn, { min: "0", max: "90", value: String(v3.gap), title: "層の間隔" });
    Object.assign(depthIn, { min: "1", max: "1", value: "1", title: "この深さより奥を隠す（断面）" });
    gapIn.oninput = () => { v3.gap = +gapIn.value; v3.dirty = true };
    depthIn.oninput = () => { v3.depth = +depthIn.value >= v3.max ? 0 : +depthIn.value; v3.dirty = true };
    async function turn(rx, ry) {
      for (const f of figures()) f.style.transition = calm() ? "" : "transform 380ms cubic-bezier(.4,0,.2,1)";
      v3.rx = rx;
      v3.ry = ry;
      orient();
      await sleep(400);
      for (const f of figures()) f.style.transition = "";
    }
    // a change of how the layers lie, shown as a short glide
    async function glide(ms) {
      if (calm() || !v3.nodes.length) { v3.dirty = true; return }
      for (const [n] of v3.nodes) n.style.transition = `translate ${ms}ms cubic-bezier(.4,0,.2,1)`;
      lay();
      await sleep(ms + 30);
      for (const [n] of v3.nodes) n.style.transition = "";
    }
    for (const [m, label] of [["stack", "積む"], ["stairs", "階段"], ["side", "横並び"]]) {
      const b = kbtn(label, async () => { v3.mode = m; for (const x of modes.children) x.classList.toggle("on", x.dataset.mode === m); await glide(340); fit() }, m === v3.mode ? "on" : "");
      b.dataset.mode = m;
      modes.append(b);
    }
    ctl.append(
      krow("向き", kbtn("正面", () => turn(0, 0)), kbtn("斜め", () => turn(-18, 28)), kbtn("横", () => turn(-6, 76)), kbtn("上", () => turn(-72, 0))),
      krow("見せ方", modes),
      krow("間隔", gapIn),
      krow("断面", depthIn, depthOut),
      el("div", "k3-hint", "ホイール（2 本指）で上下左右に動かす · ⌘+ホイール・ピンチで拡大 · Space+ドラッグで動かす · 空いた所をドラッグで回す · 触れる段の要素をドラッグで面の中を動かす · Shift+ドラッグで手前・奥へ · 0 で全体"),
    );
    // the devices (top), one at a time, and the levels (bottom right)
    const devBar = el("div", "k3-devs"), mon = el("div", "k3-mon");
    // the view (bottom left), like a map's: the whole in view, closer, farther, facing front
    const nav = el("div", "k3-nav"), zoomOut = el("span", "k3-zoom");
    const navBtn = (label, title, fn, cls = "") => { const b = kbtn(label, fn, cls); b.title = title; return b };
    nav.append(
      navBtn("全体", "全体を見る（0）", () => fit(), "k3-fit"),
      navBtn("＋", "近づく（⌘+ホイール・ピンチ）", () => zoomBy(1.25)),
      zoomOut,
      navBtn("－", "離れる", () => zoomBy(0.8)),
      navBtn("正面", "正面から全体を見る", async () => { await turn(0, 0); fit() }),
    );
    ctl.hidden = devBar.hidden = mon.hidden = nav.hidden = true;
    layer.append(ctl, devBar, mon, nav);
    const watch = new MutationObserver(() => { if (v3.on) v3.dirty = true });
    watch.observe(area, { childList: true, subtree: true });
    function orient(flat = false) {
      for (const f of figures()) f.style.transform = flat ? "translate(0px, 0px) rotateX(0deg) rotateY(0deg) scale(1)" : `translate(${Math.round(v3.px)}px, ${Math.round(v3.py)}px) rotateX(${v3.rx}deg) rotateY(${v3.ry}deg) scale(${v3.zoom})`;
      zoomOut.textContent = Math.round(v3.zoom * 100) + "%";
    }
    // where everything drawn lies on the screen now (the device and every layer that is not hidden)
    function bounds() {
      let L = Infinity, T = Infinity, R = -Infinity, B = -Infinity;
      const add = (r) => { if (r.width <= 0 && r.height <= 0) return; L = Math.min(L, r.left); T = Math.min(T, r.top); R = Math.max(R, r.right); B = Math.max(B, r.bottom) };
      for (const f of figures()) add(f.getBoundingClientRect());
      for (const [n] of v3.nodes) if (n.isConnected && n.style.visibility !== "hidden") add(n.getBoundingClientRect());
      return L < R && T < B ? { L, T, R, B } : null;
    }
    // the room the device can take: the stage less the knobs, the device bar, the monitor and the bar of tools
    function room() {
      const a = area.getBoundingClientRect(), wide = a.width > 1000;
      return { L: a.left + (wide ? 280 : 24), T: a.top + 64, R: a.right - (wide ? 250 : 24), B: a.bottom - 92 };
    }
    // the whole in view at the angle it is seen from: zoom to fit the room, then move it to the room's middle
    function fitNow() {
      const r = room();
      for (let i = 0; i < 3; i++) {
        const b = bounds();
        if (!b) return;
        const k = Math.min((r.R - r.L) / (b.R - b.L), (r.B - r.T) / (b.B - b.T));
        if (i < 2) { v3.zoom = Math.max(0.12, Math.min(3, v3.zoom * k)); orient() }
        const c = bounds();
        if (!c) return;
        v3.px += (r.L + r.R) / 2 - (c.L + c.R) / 2;
        v3.py += (r.T + r.B) / 2 - (c.T + c.B) / 2;
        orient();
      }
    }
    async function fit(ms = 340) {
      if (!v3.on) return;
      const was = { zoom: v3.zoom, px: v3.px, py: v3.py };
      fitNow();
      if (calm() || !ms) return;
      const to = { zoom: v3.zoom, px: v3.px, py: v3.py };
      Object.assign(v3, was);
      orient();
      area.getBoundingClientRect();
      for (const f of figures()) f.style.transition = `transform ${ms}ms cubic-bezier(.4,0,.2,1)`;
      Object.assign(v3, to);
      orient();
      await sleep(ms + 20);
      for (const f of figures()) f.style.transition = "";
    }
    // zoom about a point of the screen (the pointer, or the room's middle), keeping that point where it is
    function zoomAt(x, y, k, ms = 0) {
      const f = figures()[0];
      if (!f) return;
      const z = Math.max(0.12, Math.min(3, v3.zoom * k));
      k = z / v3.zoom;
      const keep = f.style.transform;
      f.style.transform = "none";
      const r = f.getBoundingClientRect();
      f.style.transform = keep;
      const ox = r.left + r.width * 0.5 + v3.px, oy = r.top + r.height * 0.3 + v3.py;
      v3.px += (x - ox) * (1 - k);
      v3.py += (y - oy) * (1 - k);
      v3.zoom = z;
      if (ms && !calm()) { for (const g of figures()) g.style.transition = `transform ${ms}ms cubic-bezier(.4,0,.2,1)`; setTimeout(() => { for (const g of figures()) g.style.transition = "" }, ms + 20) }
      orient();
    }
    const zoomBy = (k) => { const r = room(); zoomAt((r.L + r.R) / 2, (r.T + r.B) / 2, k, 180) };
    // flat: every layer down in the screen, facing front (where the layers rise from and go back to)
    function lay(flat = false) {
      v3.dirty = false;
      let max = 1;
      const counts = [], nodes = [], [sx, sy, sz] = STEP[v3.mode] || STEP.stack, G = flat ? 0 : v3.gap;
      const walk = (n, d) => {
        for (const c of n.children) {
          if (/^(STYLE|TEMPLATE|SCRIPT|LINK)$/.test(c.tagName)) continue;
          const depth = d + 1, cs = getComputedStyle(c), zi = parseInt(cs.zIndex, 10);
          if (depth > max) max = depth;
          counts[depth] = (counts[depth] || 0) + 1;
          nodes.push([c, depth]);
          depthOf.set(c, depth);
          const up = cs.position !== "static" && zi > 0 ? Math.min(zi, 20) * 0.5 : 0;
          c.style.translate = `${Math.round(G * sx)}px ${Math.round(G * sy)}px ${Math.round(G * sz * (1 + up))}px`;
          c.style.visibility = v3.depth && depth > v3.depth ? "hidden" : "";
          if (v3.level && depth === v3.level && !flat) c.dataset.k3on = "";
          else delete c.dataset.k3on;
          if (c.shadowRoot) {
            if (!c.shadowRoot.querySelector("style[data-k3]")) { const st = document.createElement("style"); st.dataset.k3 = ""; st.textContent = STYLE3D; c.shadowRoot.append(st) }
            walk(c.shadowRoot, depth);
          } else walk(c, depth);
        }
      };
      for (const f of figures()) { const sc = f.querySelector(".sc"); if (sc) walk(sc, 0) }
      v3.max = max;
      v3.counts = counts;
      v3.nodes = nodes;
      if (v3.level > max) v3.level = max;
      depthIn.max = String(max);
      if (!v3.depth) depthIn.value = String(max);
      depthOut.textContent = v3.depth ? `${v3.depth} / ${max}` : `全部（${max}）`;
      orient(flat);
      mark3d();
      drawDevs();
      drawMonitor();
    }
    function each3d(fn) {
      const q = "[data-k3sel],[data-k3hov],[data-k3on]";
      for (const n of area.querySelectorAll(q)) fn(n);
      for (const h of area.querySelectorAll(".pg")) if (h.shadowRoot) for (const n of h.shadowRoot.querySelectorAll(q)) fn(n);
    }
    function mark3d() {
      each3d((n) => delete n.dataset.k3sel);
      if (v3.on) for (const n of nodesOf(sel)) n.dataset.k3sel = "";
    }
    let hov = null;
    function hover3d(t) {
      const n = t && !same(t, sel) ? t.node : null;
      if (n === hov) return;
      if (hov) delete hov.dataset.k3hov;
      hov = n;
      if (n) n.dataset.k3hov = "";
    }
    // what can be touched in the microscope: the element of the chosen level under the pointer (any, with every level)
    function hit3(n) {
      if (!v3.level) return hit(n);
      for (const m of chain(n)) if (depthOf.get(m) === v3.level) { const t = targetOf(m); return t ? { ...t, node: m } : null }
      return null;
    }
    function drawDevs() {
      const ds = devices() || [];
      devBar.textContent = "";
      for (const d of ds)
        for (const s of d.screens && d.screens.length ? d.screens : [d.screen]) {
          const b = kbtn(s, () => focus(d.key, s), "k3-dev" + (d.key === v3.dev && s === d.screen ? " on" : ""));
          b.title = (d.label || d.form) + (d.platform ? "（" + d.platform + "）" : "") + " · " + s;
          devBar.append(b);
        }
      devBar.hidden = !v3.on || !ds.length;
    }
    function focus(key, screen) {
      const d = (devices() || []).find((x) => x.key === key);
      if (key !== v3.dev || (d && d.screen !== screen)) select(null);
      v3.dev = key;
      onOnly(key, screen || null);
      v3.dirty = true;
      v3.refit = true;
    }
    function drawMonitor() {
      mon.textContent = "";
      const most = Math.max(1, ...v3.counts.filter(Boolean)), here = sel ? depthOf.get(nodesOf(sel)[0]) : 0;
      mon.append(el("div", "k3-mon-title", v3.level ? `触れる段: ${v3.level}` : "触れる段: 全部"));
      const stack = el("div", "k3-stack");
      for (let d = v3.max; d >= 1; d--) {
        const n = v3.counts[d] || 0, row = kbtn("", () => { v3.level = d; v3.dirty = true }, "k3-lv" + (v3.level === d ? " on" : "") + (here === d ? " here" : "")), slab = el("i");
        slab.style.width = 16 + Math.round((Math.sqrt(n) / Math.sqrt(most)) * 104) + "px";
        row.append(el("b", "", String(d)), slab, el("small", "", n + " 個"));
        row.title = `段 ${d}（${n} 個）${here === d ? " · 選んだ要素はこの段" : ""} · 押すとこの段だけを触れる`;
        stack.append(row);
      }
      mon.append(stack, kbtn("全部を触れる（段を固定しない）", () => { v3.level = 0; v3.dirty = true }, "k3-all" + (v3.level ? "" : " on")));
      mon.hidden = !v3.on;
    }
    // a drag: move(ev, dx, dy) after a few pixels, end(moved) once when it ends
    function follow(e, move, end) {
      const x0 = e.clientX, y0 = e.clientY;
      let moved = false;
      drag = { three: true };
      const mv = (ev) => { if (!moved && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 5) return; moved = true; move(ev, ev.clientX - x0, ev.clientY - y0) };
      const up = () => {
        removeEventListener("pointermove", mv, true);
        removeEventListener("pointerup", up, true);
        removeEventListener("pointercancel", up, true);
        drag = null;
        end(moved);
      };
      addEventListener("pointermove", mv, true);
      addEventListener("pointerup", up, true);
      addEventListener("pointercancel", up, true);
    }
    let space = false;
    function down3d(e, t) {
      if (v3.busy) return;
      // a drag here turns, moves or lifts the layers: it must not start selecting the page's text
      e.preventDefault();
      getSelection()?.removeAllRanges();
      hover3d(null);
      if (space || e.button === 1) {
        const px0 = v3.px, py0 = v3.py;
        area.classList.add("k3-panning");
        return follow(e, (ev, dx, dy) => { v3.px = px0 + dx; v3.py = py0 + dy; orient() }, () => area.classList.remove("k3-panning"));
      }
      if (!t || e.altKey) {
        const rx0 = v3.rx, ry0 = v3.ry;
        return follow(e, (ev, dx, dy) => { v3.ry = ry0 + dx * 0.4; v3.rx = Math.max(-88, Math.min(88, rx0 - dy * 0.4)); orient() }, (moved) => { if (!moved && !t) select(null) });
      }
      if (!same(t, sel)) select(t);
      if (t.kind !== "page") return;
      const s0 = { ...sel }, ns = nodesOf(s0), lift = e.shiftKey, base = ns.map((n) => String(n.style.translate || "0px 0px 0px").split(/\s+/).map((v) => parseFloat(v) || 0));
      const fitK = +((chain(t.node).find((m) => m.dataset && m.dataset.fit) || {}).dataset || {}).fit || 1;
      let dx = 0, dy = 0, dz = 0;
      follow(e, (ev, mx, my) => {
        if (lift) {
          dz = Math.round(-my / 24);
          ns.forEach((n, i) => { const [x = 0, y = 0, z = 0] = base[i]; n.style.translate = `${x}px ${y}px ${Math.round(z + dz * v3.gap * 0.5)}px` });
        } else {
          const cx = Math.max(0.3, Math.cos((v3.ry * Math.PI) / 180)), cy = Math.max(0.3, Math.cos((v3.rx * Math.PI) / 180));
          dx = Math.round(mx / v3.zoom / fitK / cx);
          dy = Math.round(my / v3.zoom / fitK / cy);
          ns.forEach((n, i) => { const [x = 0, y = 0, z = 0] = base[i]; n.style.translate = `${x + dx}px ${y + dy}px ${z}px` });
        }
      }, async (moved) => {
        if (!moved) return;
        sel = s0;
        if (lift && dz) await act("layer", dz);
        else if (!lift && (dx || dy)) await act("nudge", { dx, dy });
        else v3.dirty = true;
      });
    }
    area.addEventListener("wheel", (e) => {
      if (!v3.on) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) return zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)));
      v3.px -= e.deltaX;
      v3.py -= e.deltaY;
      orient();
    }, { passive: false, capture: true });
    addEventListener("keyup", (e) => { if (e.code === "Space") { space = false; area.classList.remove("k3-pan") } }, true);
    addEventListener("blur", () => { space = false; area.classList.remove("k3-pan") });
    let moving = null; // the layers rising or going back
    async function view3d(on) {
      on = !!on;
      if (moving) await moving;
      if (on === v3.on) return;
      moving = on ? open3d() : shut3d();
      try { await moving } finally { moving = null }
      wake();
      onChange();
    }
    async function open3d() {
      v3.on = v3.busy = true;
      // while the layers are out, dragging turns and moves them: no text on the page is selected by it
      document.documentElement.classList.add("k3-noselect");
      getSelection()?.removeAllRanges();
      area.classList.add("ked-3d");
      if (tool !== "move") setTool("move");
      // one device: the one already looked at, or the chosen element's, or the first
      const ds = devices() || [];
      let key = v3.dev && ds.some((d) => d.key === v3.dev) ? v3.dev : null;
      if (!key && sel) { const n = nodesOf(sel)[0], fig = n && chain(n).find((m) => m.dataset && m.dataset.dev); key = fig ? fig.dataset.dev : null }
      v3.dev = key || (ds[0] && ds[0].key) || null;
      onView(true);
      onOnly(v3.dev, null);
      await frame();
      lay(true);
      if (v3.level === null) v3.level = (sel && depthOf.get(nodesOf(sel)[0])) || Math.min(2, v3.max);
      v3.px = v3.py = 0;
      lay();
      fitNow();
      lay(true);
      for (const x of [ctl, devBar, mon, nav]) x.classList.remove("k3-fade");
      if (!calm()) {
        area.getBoundingClientRect();
        await frame();
        // the layers rise out of the screen, the deeper ones a little later
        for (const [n, d] of v3.nodes) n.style.transition = `translate 560ms cubic-bezier(.22,1,.36,1) ${Math.round(d * 16)}ms`;
        for (const f of figures()) f.style.transition = "transform 640ms cubic-bezier(.22,1,.36,1)";
        lay();
        await sleep(640 + v3.max * 16 + 40);
        for (const [n] of v3.nodes) n.style.transition = "";
        for (const f of figures()) f.style.transition = "";
      } else lay();
      v3.busy = false;
    }
    async function shut3d() {
      v3.busy = true;
      hover3d(null);
      for (const x of [ctl, devBar, mon, nav]) x.classList.add("k3-fade");
      if (!calm() && v3.nodes.length) {
        // drawn back into the screen: the outermost layers first, faster and faster, as the device turns to face front
        for (const [n, d] of v3.nodes) {
          n.style.transition = `translate 460ms cubic-bezier(.55,.06,.68,.19) ${Math.round((v3.max - d) * 22)}ms`;
          n.style.translate = "0px 0px 0px";
        }
        for (const f of figures()) { f.style.transition = "transform 620ms cubic-bezier(.65,0,.35,1)"; f.style.transform = "rotateX(0deg) rotateY(0deg) scale(1)" }
        await sleep(Math.max(620, 460 + v3.max * 22) + 40);
        // the screen takes them in: a small give, and back
        for (const f of figures()) { f.style.transition = "transform 120ms cubic-bezier(.3,0,.8,.15)"; f.style.transform = "scale(.982)" }
        await sleep(125);
        for (const f of figures()) { f.style.transition = "transform 260ms cubic-bezier(.2,1.5,.4,1)"; f.style.transform = "scale(1)" }
        await sleep(270);
      }
      v3.on = v3.busy = false;
      document.documentElement.classList.remove("k3-noselect");
      area.classList.remove("ked-3d");
      each3d((n) => { delete n.dataset.k3sel; delete n.dataset.k3hov; delete n.dataset.k3on });
      for (const n of area.querySelectorAll("*")) if (n.style) { n.style.translate = ""; n.style.visibility = ""; n.style.transition = "" }
      for (const f of figures()) { f.style.transform = ""; f.style.transition = "" }
      const kept = v3.dev;
      onView(false);
      // the other devices come back softly beside the one that took its layers back
      if (!calm()) {
        const others = figures().filter((f) => f.dataset.dev !== kept);
        for (const f of others) f.style.opacity = "0";
        area.getBoundingClientRect();
        await frame();
        for (const f of others) { f.style.transition = "opacity 280ms ease"; f.style.opacity = "1" }
        await sleep(300);
        for (const f of others) { f.style.transition = ""; f.style.opacity = "" }
      }
    }
    // the chosen element among the ones it sits in and the ones in it, for the design panel
    function layers() {
      if (!sel) return [];
      if (sel.kind === "page") {
        const html = view()[sel.name];
        if (typeof html !== "string") return [];
        const list = X().elements(html), k = list.findIndex((x) => x.start === sel.start);
        if (k < 0) return [];
        const label = (e) => { let w = null; try { w = X().textOf(html, e.start) } catch {} return short(X().startTag(html, e.start), 70) + (w ? " 「" + short(w, 24) + "」" : "") };
        const up = [];
        for (let p = list[k].parent; p >= 0; p = list[p].parent) up.unshift(p);
        const out = up.map((i, d) => ({ label: label(list[i]), depth: d, target: { kind: "page", name: sel.name, start: list[i].start } }));
        out.push({ label: label(list[k]), depth: up.length, target: { ...sel }, current: true });
        list.forEach((x) => { if (x.parent === k && !/^(style|template|script)$/.test(x.name)) out.push({ label: label(x), depth: up.length + 1, target: { kind: "page", name: sel.name, start: x.start } }) });
        list.forEach((x, i) => { if (x.parent === k && x.name === "template") list.forEach((y) => { if (y.parent === i) out.push({ label: "（一覧の行）" + label(y), depth: up.length + 1, target: { kind: "page", name: sel.name, start: y.start } }) }) });
        return out.slice(0, 40);
      }
      const s = screenDef(sel.screen);
      if (!s) return [];
      return (s.parts || []).map((p, i) => ({ label: partName(p), depth: 0, target: { kind: "part", screen: s.name, path: String(i) }, current: sel.path === String(i) || sel.path.startsWith(i + ".") }));
    }

    // what the design panel shows about the chosen element
    function info() {
      if (!sel) return null;
      const ns = nodesOf(sel), b = ns[0] && ns[0].getBoundingClientRect();
      // its size as laid out (what the microscope tilts and the handles show is not its size)
      const w = ns[0] && ns[0].offsetWidth != null ? ns[0].offsetWidth : b && b.width, h = ns[0] && ns[0].offsetHeight != null ? ns[0].offsetHeight : b && b.height;
      if (sel.kind === "page") {
        const html = view()[sel.name];
        if (typeof html !== "string") return null;
        try {
          const e = X().elements(html).find((x) => x.start === sel.start);
          if (!e) return null;
          return { kind: "page", name: sel.name, tag: e.name, startTag: X().startTag(html, sel.start), words: X().textOf(html, sel.start), intent: X().attr(html, sel.start, "data-intent"), parts: (X().attr(html, sel.start, "data-kuron-part") || "").split(/\s+/).filter(Boolean), style: X().styleOf(html, sel.start), width: w > 0 ? Math.round(w) : null, height: h > 0 ? Math.round(h) : null, count: ns.length };
        } catch { return null }
      }
      const s = screenDef(sel.screen), p = s && listAt(clone(s.parts || []), sel.path)[idx(sel.path)];
      if (!p) return null;
      return { kind: "part", screen: sel.screen, path: sel.path, part: p, words: FIELDS.map((k) => p[k]).find((v) => typeof v === "string") ?? null, intent: p.intent ?? null, parts: p.parts || [], count: ns.length };
    }

    return {
      BLOCKS,
      get tool() { return tool },
      setTool,
      select,
      info,
      act,
      undo,
      putBlock,
      edits: () => done.map((d) => d.note),
      forget() { done.length = 0; onChange() },
      record(note, edit, back) { done.push({ note, edit, back }); onChange() },
      close() { view3d(false); setTool(null); sel = null; clearInk(); wake(); onChange() },
      view3d,
      get is3d() { return v3.on },
      layers,
    };
  };
})();
