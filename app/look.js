// The stage as it is drawn, for a model to look at: a picture of it, and in words where each text and each thing that can
// be pressed stands and what of it is cut off. The page draws the picture itself (every element copied with the style it
// has now, pages and pictures of the stage included), so it needs no permission to record the screen, holds nothing but the
// stage, and shows the parts scrolled out of sight too. Nothing of the stage is changed by looking.
const XHTML = "http://www.w3.org/1999/xhtml", SVGNS = "http://www.w3.org/2000/svg";
const SVG_STYLE = ["fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray", "stroke-dashoffset", "stroke-linecap", "stroke-linejoin", "opacity", "display", "visibility", "font-family", "font-size", "font-weight", "font-style", "text-anchor", "dominant-baseline", "letter-spacing", "stop-color", "stop-opacity", "transform", "transform-origin", "transform-box", "mix-blend-mode", "clip-path", "mask", "filter"];
const LEAVE = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "LINK", "META", "TITLE"]);
const clean = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");
const kids = (n) => [...((n.shadowRoot || n).childNodes || [])];
const parentOf = (n) => n.parentElement || n.getRootNode?.().host || null;

function initialStyle() {
  // (inside a box of its own: as a direct child of the page's flex column it would be made a block)
  const box = document.createElement("div"), n = document.createElement("span");
  box.style.cssText = "all:initial;display:block;position:absolute;";
  n.style.cssText = "all:initial";
  box.append(n);
  document.body.append(box);
  const cs = getComputedStyle(n), out = new Map();
  for (let i = 0; i < cs.length; i++) out.set(cs[i], cs.getPropertyValue(cs[i]));
  box.remove();
  return out;
}
const styleText = (cs, initial) => {
  let s = "all:initial;";
  for (let i = 0; i < cs.length; i++) {
    const p = cs[i];
    if (/^(animation|transition|-webkit-user|cursor|pointer-events|caret|will-change|inset-|block-size|inline-size|min-block|min-inline|max-block|max-inline|margin-(block|inline)|padding-(block|inline)|border-(block|inline)|perspective-origin)/.test(p)) continue;
    const v = cs.getPropertyValue(p);
    if (v && v !== initial.get(p)) s += p + ":" + v + ";";
  }
  return s;
};

// A scene on the GPU holds its picture only until the frame it was drawn in is over: every canvas is read right after the
// scenes' own drawing of one frame, or not at all when the page draws no frame (its window is out of sight).
let held = new Map();
const canvases = (n) => (n.nodeType !== 1 ? [] : n.tagName === "CANVAS" ? [n] : kids(n).flatMap(canvases));
async function holdCanvases(root) {
  held = new Map();
  const all = canvases(root);
  if (!all.length) return;
  await Promise.race([
    new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => { for (const c of all) try { held.set(c, c.toDataURL()) } catch {} ok() }))),
    new Promise((ok) => setTimeout(ok, 3000)),
  ]);
}

function copyOf(node, initial, top = false) {
  if (node.nodeType === 3) return document.createTextNode(clean(node.nodeValue));
  if (node.nodeType !== 1 || LEAVE.has(node.tagName?.toUpperCase())) return null;
  const cs = getComputedStyle(node);
  if (cs.display === "none") return null;
  const svg = node.namespaceURI === SVGNS;
  if (svg && node.tagName !== "svg") {
    const out = document.createElementNS(SVGNS, node.tagName);
    for (const a of node.attributes) if (/^[A-Za-z_][\w:.-]*$/.test(a.name) && !/^(on|style$|class$|data-)/i.test(a.name)) out.setAttribute(a.name, clean(a.value));
    out.setAttribute("style", SVG_STYLE.map((p) => [p, cs.getPropertyValue(p)]).filter(([, v]) => v).map(([p, v]) => p + ":" + v).join(";"));
    for (const k of node.childNodes) { const c = copyOf(k, initial); if (c) out.append(c) }
    return out;
  }
  // what a drawing surface shows now; one that no longer holds its picture (a scene on the GPU, a camera) stays an empty box
  if (["CANVAS", "VIDEO", "IMG"].includes(node.tagName)) {
    const img = document.createElementNS(XHTML, "img");
    let src = "";
    try {
      if (node.tagName === "CANVAS") src = held.get(node) || node.toDataURL();
      else if (node.tagName === "IMG" && /^data:/.test(node.currentSrc || node.src)) src = node.currentSrc || node.src;
      else { const c = document.createElement("canvas"); c.width = node.videoWidth || node.naturalWidth || 1; c.height = node.videoHeight || node.naturalHeight || 1; c.getContext("2d").drawImage(node, 0, 0); src = c.toDataURL() }
    } catch {}
    if (src) img.setAttribute("src", src);
    img.setAttribute("style", styleText(cs, initial));
    return img;
  }
  const tag = svg ? "svg" : /^[A-Z][A-Z0-9]*$/.test(node.tagName) ? node.tagName.toLowerCase() : "div";
  const out = document.createElementNS(svg ? SVGNS : XHTML, tag);
  if (svg) for (const a of node.attributes) { if (/^(viewBox|preserveAspectRatio|width|height)$/.test(a.name)) out.setAttribute(a.name, a.value) }
  for (const a of ["colspan", "rowspan", "type", "placeholder", "start", "rows", "cols", "size", "multiple", "disabled", "open", "min", "max"]) if (!svg && node.hasAttribute(a)) out.setAttribute(a, clean(node.getAttribute(a)));
  let style = styleText(cs, initial);
  if (top) style += "margin:0;position:static;transform:none;";
  // what is scrolled stands where it stands now
  const sx = node.scrollLeft || 0, sy = node.scrollTop || 0;
  if ((sx || sy) && !top) style += "overflow:hidden;";
  out.setAttribute("style", style);
  if (node.tagName === "INPUT") { out.setAttribute("value", clean(node.type === "password" ? "•".repeat(node.value.length) : node.value)); if (node.checked) out.setAttribute("checked", "") }
  if (node.tagName === "TEXTAREA") { out.append(document.createTextNode(clean(node.value))); return out }
  if (node.tagName === "OPTION" && node.selected) out.setAttribute("selected", "");
  const pseudo = (which) => {
    const p = getComputedStyle(node, which), m = /^"((?:[^"\\]|\\.)*)"/.exec(p.content || "");
    if (!m || p.display === "none") return;
    const n = document.createElementNS(XHTML, "span");
    n.setAttribute("style", styleText(p, initial));
    n.textContent = clean(m[1].replace(/\\(.)/g, "$1"));
    out.append(n);
  };
  if (!svg) pseudo("::before");
  for (const k of kids(node)) {
    const c = copyOf(k, initial);
    if (!c) continue;
    if ((sx || sy) && !top && c.nodeType === 1) c.setAttribute("style", c.getAttribute("style") + `translate:${-sx}px ${-sy}px;`);
    out.append(c);
  }
  if (!svg) pseudo("::after");
  return out;
}

// { picture: a data URL or null, why: the reason there is none, scale }
async function draw(root, W, H, most) {
  if (!most) return { picture: null, scale: 1 };
  const scale = Math.min(1, most / Math.max(W, H));
  try {
    const copy = copyOf(root, initialStyle(), true);
    copy.setAttribute("style", copy.getAttribute("style") + `width:${W}px;height:${H}px;box-sizing:border-box;overflow:hidden;`);
    let back = "", at = root;
    while (at && !back) { const c = getComputedStyle(at).backgroundColor; if (c && !/^(transparent|rgba\(.*, 0\))$/.test(c)) back = c; at = parentOf(at) }
    const markup = `<svg xmlns="${SVGNS}" width="${W}" height="${H}"><foreignObject x="0" y="0" width="${W}" height="${H}">${new XMLSerializer().serializeToString(copy)}</foreignObject></svg>`;
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(Error("the copy of the stage could not be drawn")); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(markup) });
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(W * scale)); c.height = Math.max(1, Math.round(H * scale));
    const g = c.getContext("2d"), paint = () => { g.fillStyle = back || "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height) };
    paint();
    // WebKit calls the copy loaded before the pictures inside it are: the first painting starts them, a later one has them
    if (copy.querySelector("img")) for (let i = 0; i < 3; i++) { await new Promise((ok) => setTimeout(ok, 80)); paint() }
    let picture = c.toDataURL("image/png");
    if (picture.length > 1_400_000) picture = c.toDataURL("image/jpeg", 0.88);
    return { picture, scale };
  } catch (e) {
    return { picture: null, why: String(e.message || e).slice(0, 200), scale };
  }
}

// Every text and every thing that can be pressed or filled in, in the order it is drawn: where it stands (in the picture's
// own units before scaling), and whether its box is cut by one that hides what does not fit, or scrolled out of one.
function read(root, most) {
  // (a stage drawn smaller to fit its window: what is measured is taken back to its own units)
  const o = root.getBoundingClientRect(), k = (root.offsetWidth && o.width / root.offsetWidth) || 1, items = [];
  let left = 0;
  const rectOf = (n) => { if (n.nodeType === 1) return n.getBoundingClientRect(); const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect() };
  const clipped = (n, r) => {
    for (let p = n.nodeType === 1 ? parentOf(n) : n.parentElement || n.getRootNode?.().host; p && p !== root; p = parentOf(p)) {
      const cs = getComputedStyle(p), b = p.getBoundingClientRect();
      const x = r.right > b.right + 1.5 || r.left < b.left - 1.5, y = r.bottom > b.bottom + 1.5 || r.top < b.top - 1.5;
      const hides = (v) => v === "hidden" || v === "clip", scrolls = (v) => v === "auto" || v === "scroll";
      if ((x && hides(cs.overflowX)) || (y && hides(cs.overflowY))) return "cut";
      if ((x && scrolls(cs.overflowX)) || (y && scrolls(cs.overflowY))) return "scrolled";
    }
    return "";
  };
  const put = (n, more) => {
    const r = rectOf(n);
    if (r.width < 0.5 || r.height < 0.5) return;
    if (items.length >= most) return left++;
    const cut = clipped(n, r);
    items.push({ x: Math.round((r.left - o.left) / k + root.scrollLeft), y: Math.round((r.top - o.top) / k + root.scrollTop), w: Math.round(r.width / k), h: Math.round(r.height / k), ...more, ...(cut ? { [cut]: true } : {}) });
  };
  const words = (s) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > 90 ? t.slice(0, 89) + "…" : t };
  const walk = (n) => {
    if (n.nodeType === 3) { if (n.nodeValue.trim()) put(n, { text: words(n.nodeValue) }); return }
    if (n.nodeType !== 1 || LEAVE.has(n.tagName?.toUpperCase())) return;
    const cs = getComputedStyle(n);
    if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity === 0) return;
    if (n.dataset?.dev) items.push({ device: n.dataset.dev });
    const intent = n.getAttribute?.("data-intent");
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(n.tagName)) return put(n, { field: n.name || n.type, text: n.type === "password" ? "" : words(n.type === "checkbox" || n.type === "radio" ? (n.checked ? "on" : "off") : n.value || n.placeholder) });
    if (n.tagName === "BUTTON" || intent) { put(n, { press: words(intent || n.textContent), text: words(n.textContent) }); if (n.tagName === "BUTTON") return }
    if (/^(IMG|CANVAS|VIDEO)$/.test(n.tagName)) return put(n, { picture: n.tagName.toLowerCase(), text: words(n.alt) });
    for (const k of kids(n)) walk(k);
  };
  walk(root);
  return { items, left };
}
export const readText = ({ items, left }) => items.map((i) => i.device ? `— device ${i.device}` : `${i.x},${i.y} ${i.w}×${i.h} ` + [i.press ? "[press]" : i.field ? `[field ${i.field}]` : i.picture ? `[${i.picture}]` : "", i.text ? JSON.stringify(i.text) : "", i.press && i.press !== i.text ? "intent " + JSON.stringify(i.press) : "", i.cut ? "(cut off)" : i.scrolled ? "(scrolled out of sight)" : ""].filter(Boolean).join(" ")).join("\n") + (left ? `\n… and ${left} more` : "");

export async function lookAt(root, { most = 1280, items = 220 } = {}) {
  await document.fonts?.ready;
  const W = Math.max(1, Math.ceil(root.scrollWidth)), H = Math.max(1, Math.ceil(root.scrollHeight));
  if (most) await holdCanvases(root);
  return { width: W, height: H, ...(await draw(root, W, H, most)), text: readText(read(root, items)) };
}
