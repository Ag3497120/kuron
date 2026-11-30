// The stage's view types. Each one draws data the AI chose; none of them decides anything about any idea.
const SVG = "http://www.w3.org/2000/svg";
const el = (tag, cls, txt) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt != null) n.textContent = txt;
  return n;
};
const svg = (tag, attrs = {}) => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};
const str = (v) => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
const empty = (root, msg = "この型のデータがまだありません") => root.append(el("div", "v-empty", msg));
const STATE_CLASS = { 一致: "ok", passed: "ok", ok: "ok", done: "ok", 確かめ中: "checking", checking: "checking", 書いている: "writing", writing: "writing", running: "writing", 差分: "diff", diff: "diff", failed: "diff", できない: "blocked", blocked: "blocked", "needs-cloud": "blocked" };
const stateClass = (s) => STATE_CLASS[String(s || "").trim()] || "";

// A simple layered layout: each node sits one column to the right of everything that points at it.
function layers(nodes, edges) {
  const depth = new Map(nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass < nodes.length; pass++) {
    let moved = false;
    for (const e of edges) {
      const d = (depth.get(e.from) ?? 0) + 1;
      if (depth.has(e.to) && d > depth.get(e.to) && d < nodes.length) {
        depth.set(e.to, d);
        moved = true;
      }
    }
    if (!moved) break;
  }
  const cols = [];
  for (const n of nodes) (cols[depth.get(n.id)] ||= []).push(n);
  return cols.filter(Boolean);
}
// Lines between boxes, drawn after layout so they follow whatever size the boxes took.
function connect(root, pairs, { curve = false } = {}) {
  requestAnimationFrame(() => {
    const box = root.getBoundingClientRect();
    const over = svg("svg", { class: "v-links", width: box.width, height: box.height });
    const defs = svg("defs"),
      marker = svg("marker", { id: "v-arrow", viewBox: "0 0 10 10", refX: "9", refY: "5", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse" });
    marker.append(svg("path", { d: "M0,0 L10,5 L0,10 z", class: "v-arrowhead" }));
    defs.append(marker);
    over.append(defs);
    for (const [a, b, label] of pairs) {
      if (!a || !b) continue;
      const ra = a.getBoundingClientRect(),
        rb = b.getBoundingClientRect();
      const x1 = ra.right - box.left,
        y1 = ra.top + ra.height / 2 - box.top,
        x2 = rb.left - box.left,
        y2 = rb.top + rb.height / 2 - box.top;
      const back = x2 < x1;
      const d = back ? `M${ra.left - box.left + ra.width / 2},${ra.bottom - box.top} C${ra.left - box.left + ra.width / 2},${ra.bottom - box.top + 40} ${rb.left - box.left + rb.width / 2},${rb.bottom - box.top + 40} ${rb.left - box.left + rb.width / 2},${rb.bottom - box.top}` : curve ? `M${x1},${y1} C${x1 + 30},${y1} ${x2 - 30},${y2} ${x2},${y2}` : `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`;
      over.append(svg("path", { d, class: "v-link", "marker-end": "url(#v-arrow)" }));
      if (label) {
        const t = svg("text", { x: back ? (ra.left + rb.right) / 2 - box.left : (x1 + x2) / 2, y: back ? Math.max(ra.bottom, rb.bottom) - box.top + 34 : (y1 + y2) / 2 - 6, class: "v-link-label", "text-anchor": "middle" });
        t.textContent = label;
        over.append(t);
      }
    }
    root.querySelector(".v-links")?.remove();
    root.append(over);
  });
}

const R = {
  flow(root, d) {
    const nodes = d?.nodes || [],
      edges = d?.edges || [];
    if (!nodes.length) return empty(root);
    const wrap = el("div", "v-flow"),
      ref = new Map();
    for (const col of layers(nodes, edges)) {
      const c = el("div", "v-flow-col");
      for (const n of col) {
        const b = el("div", "v-node " + stateClass(n.state));
        b.append(el("div", "v-node-label", str(n.label ?? n.id)));
        if (n.part) b.append(el("div", "v-node-part", n.part));
        if (n.state) b.append(el("div", "v-node-state", n.state));
        ref.set(n.id, b);
        c.append(b);
      }
      wrap.append(c);
    }
    root.append(wrap);
    connect(wrap, edges.map((e) => [ref.get(e.from), ref.get(e.to), e.label]));
  },
  timeline(root, d) {
    const lanes = d?.lanes || [],
      events = [...(d?.events || [])].sort((a, b) => (+a.at || 0) - (+b.at || 0));
    if (!lanes.length) return empty(root);
    const g = el("div", "v-seq");
    g.style.gridTemplateColumns = `5em repeat(${lanes.length}, minmax(80px, 1fr))`;
    g.append(el("div", "v-seq-head"));
    lanes.forEach((l) => g.append(el("div", "v-seq-head", l)));
    for (const e of events) {
      const i = lanes.indexOf(e.from),
        j = lanes.indexOf(e.to);
      g.append(el("div", "v-seq-at", str(e.at)));
      if (i < 0) {
        const c = el("div", "v-seq-note", str(e.label));
        c.style.gridColumn = `2 / span ${lanes.length}`;
        g.append(c);
        continue;
      }
      if (j < 0 || j === i) {
        const c = el("div", "v-seq-mark");
        c.style.gridColumn = String(i + 2);
        c.append(el("span", "v-dot"), el("span", "", str(e.label)));
        g.append(c);
        const rest = lanes.length - 1;
        if (rest) {
          for (let k = 0; k < lanes.length; k++) if (k !== i) {
            const pad = el("div", "v-seq-pad");
            pad.style.gridColumn = String(k + 2);
            g.append(pad);
          }
        }
        continue;
      }
      const a = Math.min(i, j),
        b = Math.max(i, j);
      for (let k = 0; k < a; k++) {
        const pad = el("div", "v-seq-pad");
        pad.style.gridColumn = String(k + 2);
        g.append(pad);
      }
      const m = el("div", "v-seq-msg " + (j < i ? "left " : "") + (e.kind ? "k-" + e.kind : ""));
      m.style.gridColumn = `${a + 2} / ${b + 3}`;
      m.append(el("span", "v-seq-label", str(e.label)));
      g.append(m);
      for (let k = b + 1; k < lanes.length; k++) {
        const pad = el("div", "v-seq-pad");
        pad.style.gridColumn = String(k + 2);
        g.append(pad);
      }
    }
    root.append(g);
  },
  state(root, d) {
    const states = d?.states || [],
      tr = d?.transitions || [];
    if (!states.length) return empty(root);
    const wrap = el("div", "v-states"),
      ref = new Map();
    const row = el("div", "v-state-row");
    for (const s of states) {
      const n = el("div", "v-state" + (s.id === d.current ? " current" : ""), str(s.label ?? s.id));
      ref.set(s.id, n);
      row.append(n);
    }
    wrap.append(row);
    const list = el("table", "v-table v-trans");
    list.append(el("caption", "", "遷移"));
    for (const t of tr) {
      const r = el("tr", t.from === d.current ? "from-current" : "");
      r.append(el("td", "", str(states.find((s) => s.id === t.from)?.label ?? t.from)), el("td", "v-arrowcell", "→"), el("td", "", str(states.find((s) => s.id === t.to)?.label ?? t.to)), el("td", "v-muted", str(t.label)));
      list.append(r);
    }
    wrap.append(list);
    root.append(wrap);
  },
  structure(root, d) {
    const nodes = d?.nodes || [];
    if (!nodes.length) return empty(root);
    const kids = new Map();
    for (const n of nodes) (kids.get(n.parent ?? null) || kids.set(n.parent ?? null, []).get(n.parent ?? null)).push(n);
    const draw = (parent, depth = 0) => {
      const ul = el("ul", depth ? "" : "v-tree");
      for (const n of kids.get(parent) || []) {
        const li = el("li");
        li.append(el("span", "v-tree-node " + stateClass(n.state), str(n.label ?? n.id)));
        if (kids.has(n.id) && depth < 30) li.append(draw(n.id, depth + 1));
        ul.append(li);
      }
      return ul;
    };
    const roots = nodes.filter((n) => n.parent == null || !nodes.some((m) => m.id === n.parent));
    if (!kids.has(null)) kids.set(null, roots);
    else for (const r of roots) if (!kids.get(null).includes(r)) kids.get(null).push(r);
    root.append(draw(null));
  },
  field(root, d) {
    const values = d?.values || [];
    if (!values.length) return empty(root);
    const flat = values.flat().filter((v) => typeof v === "number" && isFinite(v));
    const lo = Math.min(...flat, 0),
      hi = Math.max(...flat, 1e-9);
    const marks = new Set((d.mark || []).map(([r, c]) => r + ":" + c));
    const g = el("div", "v-field");
    const cols = Math.max(...values.map((r) => r.length));
    g.style.gridTemplateColumns = `auto repeat(${cols}, minmax(18px, 44px))`;
    g.append(el("div"));
    for (let c = 0; c < cols; c++) g.append(el("div", "v-axis", str(d.cols?.[c] ?? c)));
    values.forEach((row, r) => {
      g.append(el("div", "v-axis", str(d.rows?.[r] ?? r)));
      for (let c = 0; c < cols; c++) {
        const v = row[c];
        const cell = el("div", "v-cell" + (v == null ? " hidden" : "") + (marks.has(r + ":" + c) ? " mark" : ""));
        if (typeof v === "number") {
          const t = (v - lo) / (hi - lo || 1);
          cell.style.setProperty("--t", t.toFixed(3));
          cell.title = `${d.rows?.[r] ?? r} × ${d.cols?.[c] ?? c} = ${v}`;
          if (cols <= 12) cell.textContent = Math.abs(v) < 10 ? v.toFixed(2) : String(Math.round(v));
          if (t > 0.55) cell.classList.add("dark");
        }
        g.append(cell);
      }
    });
    root.append(g);
  },
  wave(root, d) {
    const series = (d?.series || []).filter((s) => (s.points || []).length);
    if (!series.length) return empty(root);
    const pts = series.flatMap((s) => s.points);
    const xs = pts.map((p) => +p[0]),
      ys = pts.map((p) => +p[1]);
    const x0 = Math.min(...xs),
      x1 = Math.max(...xs),
      y0 = Math.min(...ys),
      y1 = Math.max(...ys);
    const W = 640,
      H = 240,
      P = 32;
    const sx = (x) => P + ((x - x0) / (x1 - x0 || 1)) * (W - 2 * P),
      sy = (y) => H - P - ((y - y0) / (y1 - y0 || 1)) * (H - 2 * P);
    const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "v-wave", role: "img", "aria-label": "波形" });
    s.append(svg("line", { x1: P, y1: H - P, x2: W - P, y2: H - P, class: "v-axisline" }), svg("line", { x1: P, y1: P, x2: P, y2: H - P, class: "v-axisline" }));
    for (const [v, y] of [[y1, sy(y1)], [y0, sy(y0)]]) {
      const t = svg("text", { x: P - 4, y: y + 4, "text-anchor": "end", class: "v-tick" });
      t.textContent = +v.toFixed(3);
      s.append(t);
    }
    series.forEach((ser, i) => s.append(svg("polyline", { points: ser.points.map((p) => sx(+p[0]) + "," + sy(+p[1])).join(" "), class: "v-series s" + (i % 4) })));
    root.append(s);
    const legend = el("div", "v-legend");
    series.forEach((ser, i) => {
      const k = el("span", "v-key");
      k.append(el("i", "s" + (i % 4)), el("span", "", str(ser.name ?? "系列 " + (i + 1))));
      legend.append(k);
    });
    root.append(legend);
  },
  space(root, d) {
    const W = +d?.width || 100,
      H = +d?.height || 100,
      objs = d?.objects || [];
    if (!objs.length) return empty(root);
    const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "v-space", role: "img", "aria-label": "空間" });
    s.append(svg("rect", { x: 0, y: 0, width: W, height: H, class: "v-space-bg" }));
    for (const o of objs) {
      const fill = o.color || "var(--accent)";
      if (o.r != null) s.append(svg("circle", { cx: o.x, cy: o.y, r: o.r, fill }));
      else s.append(svg("rect", { x: +o.x - (+o.w || 4) / 2, y: +o.y - (+o.h || 4) / 2, width: +o.w || 4, height: +o.h || 4, rx: 1, fill }));
      if (o.label) {
        const t = svg("text", { x: o.x, y: +o.y - (+o.r || +o.h / 2 || 2) - 2, "text-anchor": "middle", class: "v-space-label", "font-size": Math.max(W, H) / 40 });
        t.textContent = o.label;
        s.append(t);
      }
    }
    root.append(s);
  },
  table(root, d) {
    // A part may hand back a bare list of rows (lists or records); the columns then come from the rows themselves.
    if (Array.isArray(d)) d = { rows: d, columns: d[0] && !Array.isArray(d[0]) && typeof d[0] === "object" ? Object.keys(d[0]) : [] };
    const cols = d?.columns || [],
      rows = d?.rows || [];
    if (!rows.length) return empty(root);
    const box = el("div", "v-scroll"),
      t = el("table", "v-table");
    const hr = el("tr");
    cols.forEach((c) => hr.append(el("th", "", str(c))));
    t.append(hr);
    for (const r of rows.slice(0, 500)) {
      const tr = el("tr");
      (Array.isArray(r) ? r : cols.map((c) => r[c])).forEach((v) => tr.append(el("td", "", str(v))));
      t.append(tr);
    }
    box.append(t);
    root.append(box);
  },
  terminal(root, d) {
    const lines = d?.lines || [];
    if (!lines.length) return empty(root);
    const p = el("pre", "v-term");
    for (const l of lines) p.append(el("div", "t-" + (l.kind || "out"), (l.kind === "in" ? "$ " : "") + str(l.text ?? l)));
    root.append(p);
  },
  code(root, d) {
    const panes = d?.panes || [];
    if (!panes.length) return empty(root);
    const g = el("div", "v-code");
    g.style.gridTemplateColumns = `repeat(${Math.min(panes.length, 3)}, minmax(0, 1fr))`;
    for (const pane of panes) {
      const c = el("div", "v-code-pane");
      c.append(el("div", "v-code-title", str(pane.title)));
      const pre = el("pre");
      const marks = new Set(pane.mark || []);
      (pane.lines || []).forEach((line, i) => {
        const row = el("div", marks.has(i) ? "mark" : "");
        row.append(el("span", "ln", String(i + 1)), el("span", "", str(line)));
        pre.append(row);
      });
      c.append(pre);
      g.append(c);
    }
    root.append(g);
  },
  circuit(root, d) {
    const wires = d?.wires || [],
      gates = d?.gates || [];
    if (!wires.length) return empty(root);
    const steps = Math.max(1, ...gates.map((g) => +g.step || 0)) + 1;
    const W = 120 + steps * 70,
      H = 30 + wires.length * 44,
      y = (i) => 30 + i * 44,
      x = (s) => 110 + s * 70;
    const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "v-circuit", role: "img", "aria-label": "回路" });
    wires.forEach((w, i) => {
      const t = svg("text", { x: 8, y: y(i) + 4, class: "v-tick" });
      t.textContent = w;
      s.append(t, svg("line", { x1: 90, y1: y(i), x2: W - 10, y2: y(i), class: "v-wire" }));
    });
    for (const g of gates) {
      const ws = (g.wires || [g.wire]).map((w) => (typeof w === "number" ? w : wires.indexOf(w))).filter((i) => i >= 0);
      if (!ws.length) continue;
      const gx = x(+g.step || 0);
      if (ws.length > 1) s.append(svg("line", { x1: gx, y1: y(Math.min(...ws)), x2: gx, y2: y(Math.max(...ws)), class: "v-wire strong" }));
      for (const i of ws.slice(ws.length > 1 ? 1 : 0)) s.append(svg("circle", { cx: gx, cy: y(i), r: 5, class: "v-ctrl" }));
      const i0 = ws[0];
      s.append(svg("rect", { x: gx - 15, y: y(i0) - 13, width: 30, height: 26, rx: 4, class: "v-gate" }));
      const t = svg("text", { x: gx, y: y(i0) + 4, "text-anchor": "middle", class: "v-gate-label" });
      t.textContent = str(g.label).slice(0, 4);
      s.append(t);
    }
    root.append(s);
  },
};

export const VIEW_LABELS = { screen: "画面", flow: "流れ", timeline: "時系列", state: "状態", structure: "構造", field: "数値の場", wave: "波形", space: "空間", table: "表と記録", terminal: "端末", code: "コード", circuit: "回路" };

export function renderView(root, view) {
  root.textContent = "";
  if (view.error) {
    root.append(el("div", "v-error", "部品から計算できませんでした: " + view.error));
    return;
  }
  const draw = R[view.type];
  if (!draw) return empty(root, "この型はまだ描けません: " + view.type);
  // A single value (often what a part computes) is shown as it is, whatever the view type.
  if (view.data !== undefined && view.data !== null && typeof view.data !== "object") {
    const v = el("div", "v-value");
    v.append(el("div", "v-value-label", "値"), el("div", "v-value-num", String(view.data)));
    root.append(v);
    if (view.note) root.append(el("p", "v-note", view.note));
    return;
  }
  try {
    draw(root, view.data);
  } catch (e) {
    root.append(el("div", "v-error", "描けませんでした: " + e.message));
  }
  if (view.note) root.append(el("p", "v-note", view.note));
}
export { stateClass };
