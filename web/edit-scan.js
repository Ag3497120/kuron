// Where each element of a page the designer wrote begins and ends in its HTML text, and the cut-and-paste edits the
// person makes by hand in edit mode. Plain text work: nothing here knows what any element means, and everything
// outside the edited element stays exactly as it was written. Plain script for the browser; node can import this
// file and read globalThis.KuronEditScan.
(function () {
  const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
  const RAW = new Set(["script", "style", "textarea", "title", "xmp"]);
  const decode = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
  const textOut = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const attrOut = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;");

  // Every element in the order its start tag appears: name, start (its "<"), nameEnd (after the tag name), openEnd
  // (after the start tag), closeStart (where its end tag begins; openEnd when it has none), end (after its end tag),
  // parent (index, or -1). Comments and the text of style/script are skipped; an element left open ends where its
  // parent ends.
  function elements(html) {
    const s = String(html ?? ""), low = s.toLowerCase(), out = [], open = [];
    let i = 0;
    while (i < s.length) {
      const lt = s.indexOf("<", i);
      if (lt < 0) break;
      if (s.startsWith("<!--", lt)) { const e = s.indexOf("-->", lt + 4); i = e < 0 ? s.length : e + 3; continue }
      if (s[lt + 1] === "!" || s[lt + 1] === "?") { const e = s.indexOf(">", lt); i = e < 0 ? s.length : e + 1; continue }
      const closing = s[lt + 1] === "/", from = lt + (closing ? 2 : 1);
      const m = /^[A-Za-z][^\s\/>]*/.exec(s.slice(from, from + 100));
      if (!m) { i = lt + 1; continue }
      const name = m[0].toLowerCase(), nameEnd = from + m[0].length;
      // the tag ends at the first ">" outside a quoted attribute value
      let j = nameEnd, q = "";
      for (; j < s.length; j++) {
        const ch = s[j];
        if (q) { if (ch === q) q = "" }
        else if (ch === '"' || ch === "'") { let k = j - 1; while (k > nameEnd && /\s/.test(s[k])) k--; if (s[k] === "=") q = ch }
        else if (ch === ">") break;
      }
      const tagEnd = Math.min(s.length, j + 1);
      if (closing) {
        let k = open.length - 1;
        while (k >= 0 && out[open[k]].name !== name) k--;
        if (k >= 0) {
          for (let x = open.length - 1; x > k; x--) Object.assign(out[open[x]], { closeStart: lt, end: lt });
          Object.assign(out[open[k]], { closeStart: lt, end: tagEnd });
          open.length = k;
        }
        i = tagEnd;
        continue;
      }
      const e = { name, start: lt, nameEnd, openEnd: tagEnd, closeStart: tagEnd, end: tagEnd, parent: open.length ? open[open.length - 1] : -1 };
      out.push(e);
      i = tagEnd;
      if (VOID.has(name) || s[j - 1] === "/") continue;
      if (RAW.has(name)) {
        const k = low.indexOf("</" + name, tagEnd), gt = k < 0 ? -1 : s.indexOf(">", k);
        e.closeStart = k < 0 ? s.length : k;
        e.end = gt < 0 ? s.length : gt + 1;
        i = e.end;
        continue;
      }
      open.push(out.length - 1);
    }
    for (const x of open) Object.assign(out[x], { closeStart: s.length, end: s.length });
    return out;
  }

  // The same HTML with data-kuron-at="name@start" on every start tag: what the stage draws in edit mode, so that a
  // touched element can be found again in the text.
  function mark(html, name) {
    const s = String(html ?? ""), pieces = [];
    let last = 0;
    for (const e of elements(s)) {
      pieces.push(s.slice(last, e.nameEnd), ` data-kuron-at="${attrOut(name)}@${e.start}"`);
      last = e.nameEnd;
    }
    pieces.push(s.slice(last));
    return pieces.join("");
  }
  const parseAt = (v) => { const i = String(v || "").lastIndexOf("@"); return i < 0 ? null : { name: v.slice(0, i), start: +v.slice(i + 1) } };

  function find(html, start) {
    const list = elements(html), k = list.findIndex((e) => e.start === start);
    if (k < 0) throw Error("その要素はもうありません（舞台が先に変わりました）");
    return { list, k, e: list[k] };
  }
  const children = (list, k) => list.filter((x) => x.parent === k);
  const within = (outer, e) => e.start >= outer.start && e.end <= outer.end;
  // the repeated row (a template written once per item) an element is written in, or -1
  function row(list, k) { let p = list[k].parent; while (p >= 0 && list[p].name !== "template") p = list[p].parent; return p }
  const placeOf = (t, where) => (where === "before" ? t.start : where === "after" ? t.end : t.closeStart);

  // Each edit returns the new HTML and where the edited element now starts.
  function remove(html, start) {
    const s = String(html), { e } = find(s, start);
    return { html: s.slice(0, e.start) + s.slice(e.end), at: null };
  }
  function duplicate(html, start) {
    const s = String(html), { e } = find(s, start);
    return { html: s.slice(0, e.end) + s.slice(e.start, e.end) + s.slice(e.end), at: e.end };
  }
  // where: "before" / "after" the target, or "inside" it as its last child
  function move(html, start, target, where) {
    const s = String(html), { list, k, e } = find(s, start), tk = list.findIndex((x) => x.start === target);
    if (tk < 0) throw Error("置く場所がもうありません（舞台が先に変わりました）");
    const t = list[tk];
    if (tk === k || within(e, t)) throw Error("要素をそれ自身の中へは動かせません");
    if (where === "inside" && (VOID.has(t.name) || t.openEnd === t.end)) throw Error("その要素の中には置けません");
    const to = where === "inside" ? (t.name === "template" ? tk : row(list, tk)) : row(list, tk);
    if (row(list, k) !== to) throw Error("一覧の行の中と外のあいだでは動かせません（AI に頼んでください）");
    const piece = s.slice(e.start, e.end), rest = s.slice(0, e.start) + s.slice(e.end);
    let pos = placeOf(t, where);
    if (pos >= e.end) pos -= piece.length;
    return { html: rest.slice(0, pos) + piece + rest.slice(pos), at: pos };
  }
  function insert(html, target, where, piece) {
    const s = String(html ?? "");
    if (target == null) return { html: s + piece, at: s.length };
    const t = elements(s).find((x) => x.start === target);
    if (!t) throw Error("置く場所がもうありません（舞台が先に変わりました）");
    if (where === "inside" && (VOID.has(t.name) || t.openEnd === t.end)) throw Error("その要素の中には置けません");
    const pos = placeOf(t, where);
    return { html: s.slice(0, pos) + piece + s.slice(pos), at: pos };
  }

  // The words of an element that holds only words (no element inside), as written: values in braces stay as names.
  function textOf(html, start) {
    const s = String(html), { list, k, e } = find(s, start);
    if (VOID.has(e.name) || e.openEnd === e.end || (RAW.has(e.name) && e.name !== "textarea" && e.name !== "title") || children(list, k).length) return null;
    return decode(s.slice(e.openEnd, e.closeStart)).trim();
  }
  function setText(html, start, words) {
    const s = String(html), { e } = find(s, start);
    if (textOf(s, start) === null) throw Error("この要素の中には別の要素があります。文字の部分を選んでください");
    const inner = s.slice(e.openEnd, e.closeStart), full = inner.trim() !== "";
    const lead = full ? /^\s*/.exec(inner)[0] : inner, tail = full ? /\s*$/.exec(inner)[0] : "";
    return { html: s.slice(0, e.openEnd) + lead + textOut(words) + tail + s.slice(e.closeStart), at: e.start };
  }

  // The attributes of a start tag, each with its place in the text and its value.
  function attrList(s, e) {
    const out = [], stop = s[e.openEnd - 1] === ">" ? (s[e.openEnd - 2] === "/" ? e.openEnd - 2 : e.openEnd - 1) : e.openEnd;
    let i = e.nameEnd;
    while (i < stop) {
      if (/\s/.test(s[i])) { i++; continue }
      const n0 = i;
      while (i < stop && !/[\s=]/.test(s[i])) i++;
      const name = s.slice(n0, i);
      let k = i, value = "";
      while (k < stop && /\s/.test(s[k])) k++;
      if (s[k] === "=") {
        k++;
        while (k < stop && /\s/.test(s[k])) k++;
        if (s[k] === '"' || s[k] === "'") { const c = s.indexOf(s[k], k + 1), ve = c < 0 || c > stop ? stop : c; value = s.slice(k + 1, ve); i = Math.min(stop, ve + 1) }
        else { const v0 = k; while (k < stop && !/\s/.test(s[k])) k++; value = s.slice(v0, k); i = k }
      }
      if (name) out.push({ name: name.toLowerCase(), start: n0, end: i, value: decode(value) });
      else i++;
    }
    return out;
  }
  const attrs = (html, start) => { const s = String(html); return attrList(s, find(s, start).e) };
  const attr = (html, start, name) => { const a = attrs(html, start).find((x) => x.name === name.toLowerCase()); return a ? a.value : null };
  // value null removes the attribute
  function setAttr(html, start, name, value) {
    const s = String(html), { e } = find(s, start), a = attrList(s, e).find((x) => x.name === name.toLowerCase());
    const text = value == null ? "" : ` ${name}="${attrOut(value)}"`;
    if (a) {
      let a0 = a.start;
      while (a0 > e.nameEnd && /\s/.test(s[a0 - 1])) a0--;
      return { html: s.slice(0, a0) + text + s.slice(a.end), at: e.start };
    }
    if (value == null) return { html: s, at: e.start };
    return { html: s.slice(0, e.nameEnd) + text + s.slice(e.nameEnd), at: e.start };
  }
  function styleOf(html, start) {
    const o = {};
    for (const d of String(attr(html, start, "style") || "").split(";")) { const i = d.indexOf(":"); if (i > 0) o[d.slice(0, i).trim().toLowerCase()] = d.slice(i + 1).trim() }
    return o;
  }
  // props: {property: value}; an empty value or null removes that property
  function setStyle(html, start, props) {
    const o = styleOf(html, start);
    for (const [k, v] of Object.entries(props || {})) { if (v == null || v === "") delete o[k]; else o[k] = String(v) }
    const text = Object.entries(o).map(([k, v]) => k + ":" + v).join(";");
    return setAttr(html, start, "style", text || null);
  }

  const outer = (html, start) => { const s = String(html), { e } = find(s, start); return s.slice(e.start, e.end) };
  const startTag = (html, start) => { const s = String(html), { e } = find(s, start); return s.slice(e.start, e.openEnd) };
  const short = (s, n = 240) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s };

  globalThis.KuronEditScan = { elements, mark, parseAt, remove, duplicate, move, insert, textOf, setText, attrs, attr, setAttr, styleOf, setStyle, outer, startTag, short, VOID };
})();
