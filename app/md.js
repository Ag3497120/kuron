// The words of a conversation, drawn: a safe subset of Markdown (headings, lists, tables, quotes, code, bold, links) made of
// text nodes only, so nothing a model wrote can run or load. A block marked svg is shown as a picture (an <img>, where no
// script runs and nothing is fetched). A figure drawn with characters keeps its columns: it is never wrapped, and a
// full-width character takes two of them, whatever font there is.
const el = (tag, cls, txt) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt != null) n.textContent = txt;
  return n;
};
const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|[\u{1f300}-\u{1faff}]\ufe0f?/gu;
const DRAWN = /[\u2500-\u259f]/; // box drawing and block elements: characters that exist to draw with
const FENCE = /^(\s*)(`{3,}|~{3,})\s*([\w+-]*)[^`]*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const RULE = /^ {0,3}([-*_])(\s*\1){2,}\s*$/;
const HEAD = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const DASHES = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

// `code`, **bold**, ~~struck~~, [words](https://…) and a bare https address; the rest is as it was written
const INLINE = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*(?=\S)([\s\S]*?\S)\*\*|~~(?=\S)([\s\S]*?\S)~~|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"'`）」』、。]+[^\s<>"'`）」』、。.,:;!?)\]])/g;
function inline(to, s) {
  let at = 0;
  const plain = (t) => t.split("\n").forEach((line, k) => { if (k) to.append(el("br")); if (line) to.append(line) });
  const link = (words, url) => { const a = el("a", "", words); a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.title = url; to.append(a) };
  for (const m of s.matchAll(INLINE)) {
    plain(s.slice(at, m.index));
    if (m[2] != null) to.append(el("code", "", m[2]));
    else if (m[3] != null) inline(to.appendChild(el("b")), m[3]);
    else if (m[4] != null) inline(to.appendChild(el("s")), m[4]);
    else m[5] != null ? link(m[5], m[6]) : link(m[7], m[7]);
    at = m.index + m[0].length;
  }
  plain(s.slice(at));
  return to;
}
const cells = (line) => {
  const out = [""], t = line.trim().replace(/^\|/, "").replace(/(^|[^\\])\|$/, "$1");
  for (let i = 0, code = false; i < t.length; i++) {
    if (t[i] === "\\" && t[i + 1] === "|") { out[out.length - 1] += "|"; i++; continue }
    if (t[i] === "`") code = !code;
    if (t[i] === "|" && !code) out.push(""); else out[out.length - 1] += t[i];
  }
  return out.map((c) => c.trim());
};
// characters in their columns: the full-width ones two wide, where the block is a drawing or holds such characters
function columns(pre, code) {
  let at = 0;
  for (const m of code.matchAll(WIDE)) { pre.append(code.slice(at, m.index), el("span", "wide", m[0])); at = m.index + m[0].length }
  pre.append(code.slice(at));
  return pre;
}

// tools: copy(text) → a button; larger(node) → a button that shows it larger
export function md(source, { copy = () => null, larger = () => null } = {}) {
  const frag = document.createDocumentFragment(), lines = String(source).replace(/\r\n?/g, "\n").split("\n");
  const framed = (cls, node, ...more) => { const w = el("div", cls); w.append(node, ...more.filter(Boolean)); return w };
  function block(code, lang) {
    if (lang.toLowerCase() === "svg" && /<svg[\s>]/i.test(code) && /<\/svg>\s*$/i.test(code)) {
      const img = el("img", "md-svg");
      img.alt = /<title[^>]*>([^<]*)<\/title>/i.exec(code)?.[1] || "";
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(/\sxmlns=/.test(code) ? code : code.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"'));
      img.onerror = () => w.replaceWith(framed("md-code-wrap", columns(el("pre", "md-code"), code), copy(code))); // no picture after all: its words
      const w = framed("md-figure", img, larger(img));
      return w;
    }
    return framed("md-code-wrap", columns(el("pre", "md-code"), code), copy(code));
  }
  function table(rows) {
    const [head, line, ...body] = rows, side = cells(line).map((c) => (/^:-+:$/.test(c) ? "center" : /^-+:$/.test(c) ? "right" : "")), names = cells(head);
    const t = el("table"), row = (tag, list) => { const tr = el("tr"); names.forEach((_, i) => { const c = inline(el(tag, side[i] ? "to-" + side[i] : ""), list[i] ?? ""); tr.append(c) }); return tr };
    const th = el("thead"), tb = el("tbody");
    th.append(row("th", names));
    for (const r of body) tb.append(row("td", cells(r)));
    t.append(th, tb);
    return framed("md-table", t, larger(t));
  }
  // a list and the lists in it, by how far each item stands in
  function list(rows) {
    const root = { depth: -1, node: null, last: null }, stack = [root];
    for (const r of rows) {
      const m = ITEM.exec(r);
      if (!m) { const li = stack.at(-1).last; li.append(el("br")); inline(li, r.trim()); continue }
      const depth = m[1].replace(/\t/g, "    ").length, numbered = /\d/.test(m[2]);
      while (stack.length > 1 && depth < stack.at(-1).depth) stack.pop();
      if (stack.length === 1 || depth > stack.at(-1).depth + 1) {
        const node = el(numbered ? "ol" : "ul");
        if (numbered && parseInt(m[2], 10) !== 1) node.start = parseInt(m[2], 10);
        (stack.at(-1).last || frag).append(node);
        stack.push({ depth, node, last: null });
      }
      const li = el("li"), task = /^\[([ xX])\]\s+/.exec(m[3]);
      if (task) li.append(el("span", "md-tick", task[1] === " " ? "☐ " : "☑ "));
      inline(li, task ? m[3].slice(task[0].length) : m[3]);
      stack.at(-1).node.append(li);
      stack.at(-1).last = li;
    }
  }
  const starts = (i) => FENCE.test(lines[i]) || HEAD.test(lines[i]) || RULE.test(lines[i]) || ITEM.test(lines[i]) || /^ {0,3}>/.test(lines[i]) || (lines[i].includes("|") && i + 1 < lines.length && DASHES.test(lines[i + 1]) && lines[i + 1].includes("-") && lines[i + 1].includes("|"));
  for (let i = 0; i < lines.length; ) {
    const l = lines[i], f = FENCE.exec(l);
    if (!l.trim()) { i++; continue }
    if (f) {
      const body = [];
      for (i++; i < lines.length && !(lines[i].trim().startsWith(f[2]) && !lines[i].trim().slice(f[2].length).replace(new RegExp("^" + f[2][0] + "*"), "").trim()); i++) body.push(lines[i].startsWith(f[1]) ? lines[i].slice(f[1].length) : lines[i]);
      i++; // (a block that has not ended yet, while the reply comes, is shown as far as it is)
      frag.append(block(body.join("\n"), f[3]));
      continue;
    }
    const h = HEAD.exec(l);
    if (h) { frag.append(inline(el("div", "md-h md-h" + h[1].length), h[2])); i++; continue }
    if (RULE.test(l)) { frag.append(el("hr")); i++; continue }
    if (l.includes("|") && i + 1 < lines.length && lines[i + 1].includes("|") && DASHES.test(lines[i + 1])) {
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) rows.push(lines[i++]);
      frag.append(table(rows));
      continue;
    }
    if (/^ {0,3}>/.test(l)) {
      const q = [];
      while (i < lines.length && /^ {0,3}>/.test(lines[i])) q.push(lines[i++].replace(/^ {0,3}> ?/, ""));
      const b = el("blockquote");
      b.append(md(q.join("\n"), { copy, larger }));
      frag.append(b);
      continue;
    }
    if (ITEM.test(l)) {
      const rows = [];
      while (i < lines.length && (ITEM.test(lines[i]) || (lines[i].trim() && /^\s+/.test(lines[i]) && !FENCE.test(lines[i])) || (!lines[i].trim() && ITEM.test(lines[i + 1] || "")))) { if (lines[i].trim()) rows.push(lines[i]); i++ }
      list(rows);
      continue;
    }
    const para = [];
    do para.push(lines[i++]); while (i < lines.length && lines[i].trim() && !starts(i));
    if (para.some((x) => DRAWN.test(x))) frag.append(block(para.join("\n"), ""));
    else frag.append(inline(el("p"), para.join("\n")));
  }
  return frag;
}
