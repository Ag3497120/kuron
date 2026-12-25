// A tiny, safe expression language for the moves the designer declares (2026-12-11). The same family as the live
// values' language in ui/parts.js: numbers, strings, + - * / %, comparisons, && || !, a ? b : c, and a fixed set of
// functions. Names reach only what the press gives (item.x, inputs.x, values.x, now) — nothing else runs, nothing is
// reached through prototypes. A move's string that starts with "=" is an expression; everything else stays as it is.
const own = (o, k) => o != null && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);

const sumifUsage = 'sumif(list, "amountField", "matchField", value)';
function checkSumFields(list, prop, key) {
  if (!Array.isArray(list)) throw Error(sumifUsage + " needs a list");
  for (const field of [prop, key]) {
    if (typeof field !== "string" || !field) throw Error(sumifUsage + " needs two field names");
    if (list.length && !list.some((x) => own(x, field))) throw Error(sumifUsage + ": no field " + JSON.stringify(field));
  }
}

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
  // lists: the item whose property equals a value, the sum of a property over the items that match, the item with the
  // smallest or largest property (the first one on a tie), the first and the last item
  find: (list, key, val) => (Array.isArray(list) ? list.find((x) => x && x[key] === val) : undefined),
  sumif(list, prop, key, val) {
    if (val === undefined) throw Error(sumifUsage + ": missing match value");
    // Within one each all rows see the same list. Group once per pair of columns, never across changes.
    if (this?.sums && Array.isArray(list) && typeof prop === "string" && typeof key === "string") {
      const fields = JSON.stringify([prop, key]);
      const cache = this.sums.get(list) ?? new Map();
      let totals = cache.get(fields);
      if (!totals && cache.size < 16) {
        checkSumFields(list, prop, key);
        totals = new Map();
        for (const x of list) if (own(x, key) && own(x, prop))
          totals.set(x[key], (totals.get(x[key]) ?? 0) + (Number(x[prop]) || 0));
        cache.set(fields, totals);
        this.sums.set(list, cache);
      }
      if (totals) return totals.get(val) ?? 0;
    }
    checkSumFields(list, prop, key);
    return list.reduce((s, x) => s + (own(x, key) && x[key] === val && own(x, prop) ? Number(x[prop]) || 0 : 0), 0);
  },
  pluck: (list, key) => {
    if (!Array.isArray(list) || typeof key !== "string") throw Error("use pluck(list, field)");
    return list.map(x => {
      if (!own(x, key)) throw Error("pluck: no field " + JSON.stringify(key));
      return x[key];
    });
  },
  best: (list, prop) => (Array.isArray(list) && list.length ? list.reduce((a, x) => ((Number(x && x[prop]) || 0) < (Number(a && a[prop]) || 0) ? x : a)) : undefined),
  worst: (list, prop) => (Array.isArray(list) && list.length ? list.reduce((a, x) => ((Number(x && x[prop]) || 0) > (Number(a && a[prop]) || 0) ? x : a)) : undefined),
  first: (list) => (Array.isArray(list) ? list[0] : undefined), last: (list) => (Array.isArray(list) ? list[list.length - 1] : undefined),
  get: (o, k) => (own(o, k) ? o[k] : undefined),
  // a number with thousands separators and a fixed count of decimals (the same on every machine)
  fmt: (x, d = 0) => (Number(x) || 0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }),
  // time: the press's time (now) by default, in the stage's own time zone, so a stage replays the same on any machine
  today: function (ms) { return new Intl.DateTimeFormat("en-CA", { timeZone: this?.tz || undefined, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms ?? this?.now ?? Date.now())) },
  hhmm: function (ms) { return new Intl.DateTimeFormat("en-GB", { timeZone: this?.tz || undefined, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ms ?? this?.now ?? Date.now())) },
  // the last "HH:MM" in a text moved by minutes; what is around it stays ("12/5 12:43" -> "12/5 12:44")
  addmin: (t, m) => String(t).replace(/(\d{1,2}):(\d{2})(?!.*\d{1,2}:\d{2})/, (_, h, mm) => { const x = ((+h * 60 + +mm + Number(m)) % 1440 + 1440) % 1440; return String(Math.floor(x / 60)).padStart(h.length, "0") + ":" + String(x % 60).padStart(2, "0") }),
  join: (list, sep = ", ") => (Array.isArray(list) ? list.join(sep) : String(list ?? "")),
  pick: (list, i) => (Array.isArray(list) && list.length ? list[FN.mod(Math.floor(Number(i) || 0), list.length)] : undefined),
};

export function parse(src, collections) {
  // Account for every character. Skipping an unrecognised character can turn .5 into 5 or = into nothing.
  const toks = String(src).match(/(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_぀-ヿ㐀-鿿][\w぀-ヿ㐀-鿿]*(?:\.[\w぀-ヿ㐀-鿿]+)*|"[^"]*"|'[^']*'|&&|\|\||[<>=!]=|[^\s]/gu) || [];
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
    if (/^(?:\d|\.\d)/.test(t)) { const n = +t; if (!Number.isFinite(n)) throw Error("number out of range"); return () => n }
    if (/^["']/.test(t)) {
      if (t.length < 2) throw Error("unclosed string");
      const s = t.slice(1, -1);
      return Object.assign(() => s, { literal: s });
    }
    if (t === "true" || t === "false") { const b = t === "true"; return () => b }
    if ((own(FN, t) || t === "where") && peek() === "(") {
      take(); const args = [];
      if (peek() !== ")") {
        args.push(expr(0));
        while (peek() === ",") { take(); args.push(expr(0)) }
      }
      if (take() !== ")") throw Error(t + "( needs a comma or closing )");
      if (t === "where") {
        if (args.length !== 2) throw Error("use where(list, row condition)");
        return (c) => {
          const list = args[0](c);
          if (!Array.isArray(list)) throw Error("where needs a list");
          return list.filter((row) => args[1]({ ...c, row }));
        };
      }
      if (t === "pluck" && args.length !== 2) throw Error("use pluck(list, field)");
      if (t === "sumif") {
        if (args.length !== 4) throw Error("use " + sumifUsage);
        // Check literal column names against existing rows at declaration time. Computed names
        // and collections created by the move are checked when their actual values are known.
        const name = args[0].collection;
        if (name && own(collections, name) && args[1].literal != null && args[2].literal != null)
          checkSumFields(collections[name], args[1].literal, args[2].literal);
      }
      return (c) => FN[t].apply(c, args.map((a) => a(c)));
    }
    if (t === "now") return (c) => c.now ?? Date.now();
    const path = t.split(".");
    if (!["item", "inputs", "values", "collections", "row", "local"].includes(path[0])) throw Error(`unknown name ${t} (use item.…, inputs.…, values.…, collections.…, row.… (each/where), local.… (let), now, where or a function: ${Object.keys(FN).join(" ")})`);
    names.add(t);
    const read = (c) => path.reduce((o, k) => (own(o, k) ? o[k] : undefined), c);
    if (path.length === 2 && path[0] === "collections") read.collection = path[1];
    return read;
  }
  function expr(min) {
    let left = atom();
    for (;;) {
      const op = peek();
      if (op === "?" && min === 0) { take(); const a = expr(0); if (take() !== ":") throw Error("? needs :"); const b = expr(0); const c0 = left; left = (c) => (c0(c) ? a(c) : b(c)); continue }
      const p = own(prec, op) && prec[op]; if (!p || p < min) break;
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
export function problems(v, where = "", collections) {
  if (typeof v === "string") { if (v.startsWith("=")) try { parse(v.slice(1), collections) } catch (e) { return [`${where}: ${e.message}`] } return [] }
  if (Array.isArray(v)) return v.flatMap((x, i) => problems(x, `${where}[${i}]`, collections));
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => problems(x, where ? `${where}.${k}` : k, collections));
  return [];
}
