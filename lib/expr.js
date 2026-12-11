// A tiny, safe expression language for the moves the designer declares (2026-12-11). The same family as the live
// values' language in ui/parts.js: numbers, strings, + - * / %, comparisons, && || !, a ? b : c, and a fixed set of
// functions. Names reach only what the press gives (item.x, inputs.x, values.x, now) — nothing else runs, nothing is
// reached through prototypes. A move's string that starts with "=" is an expression; everything else stays as it is.
const own = (o, k) => o != null && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);

const FN = {
  min: (...a) => Math.min(...a.map(Number)), max: (...a) => Math.max(...a.map(Number)), abs: (x) => Math.abs(x), round: (x, d = 0) => { const k = 10 ** d; return Math.round(x * k) / k },
  floor: Math.floor, ceil: Math.ceil, sin: Math.sin, cos: Math.cos, atan2: Math.atan2, hypot: (...a) => Math.hypot(...a.map(Number)),
  sind: (d) => Math.sin(d * Math.PI / 180), cosd: (d) => Math.cos(d * Math.PI / 180), pi: () => Math.PI, clamp: (x, a, b) => Math.min(b, Math.max(a, x)), sqrt: Math.sqrt, mod: (a, b) => ((a % b) + b) % b,
  len: (x) => (Array.isArray(x) ? x.length : String(x ?? "").length), str: (x) => String(x ?? ""), num: (x) => Number(x) || 0,
  lower: (x) => String(x ?? "").toLowerCase(), upper: (x) => String(x ?? "").toUpperCase(),
  // collections: count, sum, the largest or smallest of a property, whether an item with a property equal to a value exists
  count: (list, prop, val) => (Array.isArray(list) ? (prop == null ? list.length : list.filter((x) => x && x[prop] === val).length) : 0),
  sum: (list, prop) => (Array.isArray(list) ? list.reduce((s, x) => s + (Number(prop == null ? x : x && x[prop]) || 0), 0) : 0),
  most: (list, prop) => (Array.isArray(list) && list.length ? Math.max(...list.map((x) => Number(x && x[prop]) || 0)) : 0),
  least: (list, prop) => (Array.isArray(list) && list.length ? Math.min(...list.map((x) => Number(x && x[prop]) || 0)) : 0),
  has: (list, prop, val) => Array.isArray(list) && list.some((x) => x && x[prop] === val),
  // time: milliseconds now, today's date, a time of day, minutes added to a time "HH:MM"
  today: (ms) => new Date(ms ?? Date.now()).toISOString().slice(0, 10),
  hhmm: (ms) => new Date(ms ?? Date.now()).toTimeString().slice(0, 5),
  // the last "HH:MM" in a text moved by minutes; what is around it stays ("12/5 12:43" -> "12/5 12:44")
  addmin: (t, m) => String(t).replace(/(\d{1,2}):(\d{2})(?!.*\d{1,2}:\d{2})/, (_, h, mm) => { const x = ((+h * 60 + +mm + Number(m)) % 1440 + 1440) % 1440; return String(Math.floor(x / 60)).padStart(h.length, "0") + ":" + String(x % 60).padStart(2, "0") }),
  join: (list, sep = ", ") => (Array.isArray(list) ? list.join(sep) : String(list ?? "")),
  pick: (list, i) => (Array.isArray(list) && list.length ? list[FN.mod(Math.floor(Number(i) || 0), list.length)] : undefined),
};

export function parse(src) {
  const toks = String(src).match(/\d+(?:\.\d+)?|[A-Za-z_぀-ヿ㐀-鿿][\w.぀-ヿ㐀-鿿]*|"[^"]*"|'[^']*'|&&|\|\||[<>=!]=|[-+*/%()?:,<>!]/g) || [];
  let i = 0;
  const peek = () => toks[i], take = () => toks[i++];
  const prec = { "||": 1, "&&": 2, "==": 3, "!=": 3, "<": 4, ">": 4, "<=": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };
  const names = new Set();
  function atom() {
    const t = take();
    if (t == null) throw Error("the expression ends too early");
    if (t === "(") { const e = expr(0); if (take() !== ")") throw Error("a ( is not closed"); return e }
    if (t === "-") { const a = atom(); return (c) => -a(c) }
    if (t === "!") { const a = atom(); return (c) => !a(c) }
    if (/^\d/.test(t)) { const n = +t; return () => n }
    if (/^["']/.test(t)) { const s = t.slice(1, -1); return () => s }
    if (t === "true" || t === "false") { const b = t === "true"; return () => b }
    if (own(FN, t) && peek() === "(") {
      take(); const args = [];
      while (peek() !== ")" && peek() != null) { args.push(expr(0)); if (peek() === ",") take() }
      if (take() !== ")") throw Error(t + "( is not closed");
      return (c) => FN[t](...args.map((a) => a(c)));
    }
    if (t === "now") return (c) => c.now ?? Date.now();
    const path = t.split(".");
    if (!["item", "inputs", "values", "collections"].includes(path[0])) throw Error(`unknown name ${t} (use item.…, inputs.…, values.…, collections.…, now, or a function: ${Object.keys(FN).join(" ")})`);
    names.add(t);
    return (c) => path.reduce((o, k) => (own(o, k) ? o[k] : undefined), c);
  }
  function expr(min) {
    let left = atom();
    for (;;) {
      const op = peek();
      if (op === "?" && min === 0) { take(); const a = expr(0); if (take() !== ":") throw Error("? needs :"); const b = expr(0); const c0 = left; left = (c) => (c0(c) ? a(c) : b(c)); continue }
      const p = prec[op]; if (!p || p < min) break;
      take(); const r = expr(p + 1), l = left;
      left = { "||": (c) => l(c) || r(c), "&&": (c) => l(c) && r(c), "==": (c) => l(c) == r(c), "!=": (c) => l(c) != r(c), "<": (c) => l(c) < r(c), ">": (c) => l(c) > r(c), "<=": (c) => l(c) <= r(c), ">=": (c) => l(c) >= r(c), "+": (c) => l(c) + r(c), "-": (c) => l(c) - r(c), "*": (c) => l(c) * r(c), "/": (c) => l(c) / r(c), "%": (c) => l(c) % r(c) }[op];
    }
    return left;
  }
  const e = expr(0);
  if (i < toks.length) throw Error("unexpected " + toks[i]);
  e.names = [...names];
  return e;
}

const cache = new Map();
export function evaluate(src, ctx) {
  let f = cache.get(src);
  if (!f) { f = parse(src); if (cache.size > 2000) cache.clear(); cache.set(src, f) }
  return f(ctx);
}

// every string of a move that starts with "=" checked once, when the designer declares it
export function problems(v, where = "") {
  if (typeof v === "string") { if (v.startsWith("=")) try { parse(v.slice(1)) } catch (e) { return [`${where}: ${e.message}`] } return [] }
  if (Array.isArray(v)) return v.flatMap((x, i) => problems(x, `${where}[${i}]`));
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => problems(x, where ? `${where}.${k}` : k));
  return [];
}
