// A family is one general part with named decision points (axes). Choosing one option per axis gives a
// concrete part: a pinned Kuron module with its own source and expected values. Families are data; nothing
// here knows any field of programming. Tens of millions of concrete parts are never stored: each one is
// addressed as family{axis=option,...}@version and written out only when someone asks for it.
import { object } from "../build/contract.js";

export const LIMITS = {
  variants: 20000,
  axes: 10,
  options: 24,
  cases: 48,
  anchors: 64,
  laws: 12,
  params: 12,
  stages: 6,
  sourceBytes: 8000,
  minCases: 4,
  minAnchors: 3,
  distinctRatio: 0.5,
};
const FAMILY_ID = /^[a-z][a-z0-9]*(\.[a-z0-9]+(-[a-z0-9]+)*){1,3}$/;
const ASPECT_ID = FAMILY_ID;
const NAME = /^[a-z][a-zA-Z0-9]*$/;
const OPTION = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const FIELD = /^\d+\.\d+\.\d+$/;
export const HOLE = /\$\{([a-z][a-zA-Z0-9]*)(?:\.([a-z][a-zA-Z0-9]*))?\}/g;
// A part must give the same answer on every machine and every run, and must not reach outside its arguments.
const FORBIDDEN = [
  [/`/, "template literals (the ${...} holes belong to axes)"],
  [/\b(?:eval|Function|globalThis|import|require|process|fetch|XMLHttpRequest|WebAssembly)\b/, "host access"],
  [/\b(?:setTimeout|setInterval|queueMicrotask|performance|async|await|yield|Promise)\b/, "timers and async"],
  [/Math\.random|Date\.now|new\s+Date\s*\(\s*\)|\bcrypto\b/, "randomness or the current time (pass them as arguments)"],
  [/\.get(?!UTC)(?:Hours|Date|Day|Month|FullYear|Minutes|Seconds|Milliseconds|TimezoneOffset)\b/, "local-time getters (use getUTC…)"],
  [/toLocale|localeCompare|\bIntl\b/, "locale-dependent functions"],
  [/__proto__|\bProxy\b|\bReflect\b|\bWeakRef\b|\bSymbol\b/, "object internals"],
];
const reserved = new Set(["out", "opt", "args", "self", "undefined", "null", "true", "false", "NaN", "Infinity"]);

/* ---------- value types ---------- */
// number integer boolean text null any · list<T> · record<T> · {key:T,optional?:T} · T? · A|B
export function parseType(source) {
  const s = String(source).replace(/\s+/g, "");
  let i = 0;
  const fail = () => {
    throw Error('Unreadable type "' + source + '" near position ' + i);
  };
  const word = () => {
    const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
    if (!m) fail();
    i += m[0].length;
    return m[0];
  };
  function union() {
    const of = [postfix()];
    while (s[i] === "|") i++, of.push(postfix());
    return of.length === 1 ? of[0] : { k: "union", of };
  }
  function postfix() {
    let t = primary();
    while (s[i] === "?") i++, (t = { k: "union", of: [t, { k: "null" }] });
    return t;
  }
  function primary() {
    if (s[i] === "(") {
      i++;
      const t = union();
      if (s[i++] !== ")") fail();
      return t;
    }
    if (s[i] === "{") {
      i++;
      const keys = {};
      while (s[i] !== "}") {
        const key = word(),
          optional = s[i] === "?" ? (i++, true) : false;
        if (s[i++] !== ":") fail();
        keys[key] = { t: union(), optional };
        if (s[i] === ",") i++;
        else if (s[i] !== "}") fail();
      }
      i++;
      return { k: "shape", keys };
    }
    const w = word();
    if (["number", "integer", "boolean", "text", "null", "any"].includes(w)) return { k: w };
    if (w === "list" || w === "record") {
      if (s[i] !== "<") return { k: w, of: { k: "any" } };
      i++;
      const of = union();
      if (s[i++] !== ">") fail();
      return { k: w, of };
    }
    fail();
  }
  const t = union();
  if (i !== s.length) fail();
  return t;
}
// Self-contained on purpose: the same source text is handed to the sandbox.
export function conforms(t, v) {
  switch (t.k) {
    case "any":
      return v !== undefined;
    case "null":
      return v === null;
    case "number":
      return typeof v === "number" && isFinite(v);
    case "integer":
      return typeof v === "number" && isFinite(v) && Math.floor(v) === v;
    case "boolean":
      return typeof v === "boolean";
    case "text":
      return typeof v === "string";
    case "list":
      return Array.isArray(v) && v.every((x) => conforms(t.of, x));
    case "record":
      return v !== null && typeof v === "object" && !Array.isArray(v) && Object.keys(v).every((k) => conforms(t.of, v[k]));
    case "shape":
      return (
        v !== null &&
        typeof v === "object" &&
        !Array.isArray(v) &&
        Object.keys(t.keys).every((k) => (k in v ? conforms(t.keys[k].t, v[k]) : t.keys[k].optional))
      );
    case "union":
      return t.of.some((x) => conforms(x, v));
  }
  return false;
}
// Equal as JSON, with numbers compared to a relative tolerance so that a different but correct order of
// floating-point operations still matches. Also handed to the sandbox as source text.
export function near(a, b, tol) {
  if (typeof a === "number" && typeof b === "number") {
    if (a === b) return true;
    return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
  }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => near(x, b[i], tol));
  const ka = Object.keys(a),
    kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && near(a[k], b[k], tol));
}

/* ---------- shape of a family ---------- */
const text = (v, max) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
function fragment(value, where) {
  const js = object(value) && Object.hasOwn(value, "js") ? value.js : value;
  const is = object(value) && typeof value.is === "string" ? value.is : "";
  const ok = (x) => typeof x === "string" && x.trim().length > 0;
  if (!(ok(js) || (object(js) && Object.keys(js).length && Object.entries(js).every(([k, x]) => NAME.test(k) && ok(x)))))
    throw Error(where + ': an option is a JS fragment, {"js":fragment,"is":"meaning"}, or {"js":{name:fragment}}');
  return { is, frag: js };
}
export function resolveAspect(a) {
  if (!object(a) || !ASPECT_ID.test(a.id || "")) throw Error("aspect: bad id " + JSON.stringify(a?.id));
  const where = "aspect " + a.id;
  if (!text(a.title, 60) || !text(a.sig, 120)) throw Error(where + ": needs a title (at most 60 characters) and a sig (at most 120 characters)");
  if (!object(a.options) || Object.keys(a.options).length < 2) throw Error(where + ": needs at least two options");
  const options = Object.entries(a.options).map(([name, v]) => {
    if (!OPTION.test(name)) throw Error(where + ": bad option name " + name);
    return { name, ...fragment(v, where + "." + name) };
  });
  if (options.length > LIMITS.options) throw Error(where + ": too many options");
  for (const t of a.tests ?? [])
    if (!object(t) || !options.some((o) => o.name === t.option) || !Object.hasOwn(t, "expected") || !(Array.isArray(t.args) || text(t.js, 400)))
      throw Error(where + ': a test is {"option":name,"args":[...],"expected":value} or {"option":name,"js":"expression using F","expected":value}');
  for (const o of options) {
    if (!(a.tests ?? []).some((t) => t.option === o.name)) throw Error(where + ": option " + o.name + " has no test");
    scan(typeof o.frag === "string" ? o.frag : Object.values(o.frag).join("\n"), where + "." + o.name);
  }
  return { id: a.id, title: a.title, sig: a.sig, options, tests: a.tests };
}
function scan(source, where) {
  for (const [pattern, why] of FORBIDDEN) {
    const m = pattern.exec(source);
    if (m) throw Error(where + ': "' + m[0] + '" is not allowed: ' + why);
  }
}
const sourceOf = (body) => (Array.isArray(body) ? "(()=>{\n" + body.join("\n") + "\n})()" : body);

// Check everything that can be checked without running the part, and return the resolved form.
// `family(key)` looks up another resolved family, for recipes: families that are built from other families.
export function resolveFamily(f, { aspects = new Map(), fields = null, family = () => null } = {}) {
  if (!object(f) || !FAMILY_ID.test(f.id || "") || f.id.length > 64)
    throw Error("family: bad id " + JSON.stringify(f?.id) + " (lowercase dotted name such as billing.proration)");
  const where = "family " + f.id;
  const need = (ok, message) => {
    if (!ok) throw Error(where + ": " + message);
  };
  need(Number.isSafeInteger(f.version) && f.version >= 1, "version must be a positive integer");
  need(text(f.title, 60), "title: a short Japanese name (up to 60 characters)");
  need(text(f.en, 80), "en: a short English name (up to 80 characters)");
  need(text(f.summary, 240), "summary: one sentence saying what the part computes");
  need(Array.isArray(f.fields) && f.fields.every((x) => typeof x === "string" && FIELD.test(x)), "fields: taxonomy ids like 2.4.1");
  if (fields) for (const id of f.fields) need(fields.has(id), "unknown field " + id);
  need(new Set(f.fields).size === f.fields.length, "fields: repeated id");
  need(f.keywords === undefined || (Array.isArray(f.keywords) && f.keywords.length <= 12 && f.keywords.every((k) => text(k, 40))), "keywords: up to 12 short words");
  need(Array.isArray(f.params) && f.params.length <= LIMITS.params, "params: a list of name:type");
  const params = f.params.map((p) => {
    const m = /^([a-z][a-zA-Z0-9]*):(.+)$/.exec(typeof p === "string" ? p : "");
    need(m && !reserved.has(m[1]), 'param "' + p + '": write name:type, e.g. "items:list<number>"');
    return { name: m[1], type: m[2], t: parseType(m[2]) };
  });
  need(new Set(params.map((p) => p.name)).size === params.length, "params: repeated name");
  // What each argument means and what comes back, in words: this is what an implementer is given.
  need(f.inputs === undefined || (object(f.inputs) && Object.entries(f.inputs).every(([k, v]) => params.some((p) => p.name === k) && text(v, 160))), "inputs: {param name: short meaning (unit, range, what it stands for)}");
  need(f.gives === undefined || text(f.gives, 240), "gives: one short sentence saying what the result is");
  need(typeof f.returns === "string", "returns: the type of the result");
  const returns = parseType(f.returns);
  need(Array.isArray(f.axes ?? []) && (f.axes ?? []).length <= LIMITS.axes, "axes: a list of at most " + LIMITS.axes);
  const names = new Set(params.map((p) => p.name));
  // A recipe names the families it is built from. Each stage becomes a function the body can call, and the
  // recipe may take over any of a stage's decisions as its own axis.
  need(f.stages === undefined || (object(f.stages) && Object.keys(f.stages).length >= 1 && Object.keys(f.stages).length <= LIMITS.stages), "stages: {name:{part:\"family@version\"}} with 1 to " + LIMITS.stages + " stages");
  const stages = Object.entries(f.stages ?? {}).map(([name, st]) => {
    need(NAME.test(name) && !names.has(name) && !reserved.has(name), "stage name " + JSON.stringify(name) + " must be a new camelCase name");
    names.add(name);
    need(object(st) && typeof st.part === "string" && /^[a-z][a-z0-9.-]*@\d+$/.test(st.part), "stage " + name + ': part is "family.id@version" (no options in the name; use fix or an axis)');
    const SF = family(st.part);
    need(SF, "stage " + name + ": no family " + st.part);
    need(!SF.stages.length, "stage " + name + ": " + st.part + " is itself a recipe; build recipes from plain families");
    need(st.fix === undefined || object(st.fix), "stage " + name + ": fix is {axis:option}");
    return { name, key: st.part, F: SF, fix: choiceFor(SF, st.fix ?? {}), fixed: new Set(Object.keys(st.fix ?? {})), taken: new Map() };
  });
  const stageByName = new Map(stages.map((st) => [st.name, st]));
  const axes = (f.axes ?? []).map((a, at) => {
    need(object(a) && NAME.test(a.name || "") && !names.has(a.name) && !reserved.has(a.name), "axis name " + JSON.stringify(a?.name) + " must be a new camelCase name");
    names.add(a.name);
    let options;
    if (a.from !== undefined) {
      const m = /^([a-z][a-zA-Z0-9]*)\.([a-z][a-zA-Z0-9]*)$/.exec(typeof a.from === "string" ? a.from : "");
      const st = m && stageByName.get(m[1]);
      need(st, "axis " + a.name + ': from is "stage.axis" naming one of this recipe\'s stages');
      const j = st.F.axes.findIndex((x) => x.name === m[2]);
      need(j >= 0, "axis " + a.name + ": " + st.key + " has no axis " + m[2] + " (axes: " + st.F.axes.map((x) => x.name).join(", ") + ")");
      need(!st.taken.has(j) && !st.fixed.has(m[2]), "axis " + a.name + ": " + a.from + " is already fixed or taken by another axis");
      need(a.use === undefined && a.options === undefined, "axis " + a.name + ": an axis taken from a stage has no options of its own");
      let keep = st.F.axes[j].options.map((_, k) => k);
      if (a.only !== undefined) {
        need(Array.isArray(a.only) && a.only.length >= 2 && new Set(a.only).size === a.only.length, "axis " + a.name + ": only lists at least two option names");
        keep = a.only.map((n) => {
          const k = st.F.axes[j].options.findIndex((o) => o.name === n);
          need(k >= 0, "axis " + a.name + ": " + a.from + " has no option " + n);
          return k;
        });
      }
      st.taken.set(j, { axis: at, map: keep });
      options = keep.map((k) => ({ name: st.F.axes[j].options[k].name, is: st.F.axes[j].options[k].is, frag: null }));
      need(a.title === undefined || text(a.title, 60), "axis " + a.name + ": title is a short question");
      return { name: a.name, title: a.title ?? st.F.axes[j].title, use: null, from: a.from, options };
    }
    need(text(a.title, 60), "axis " + a.name + ": title says which decision this is (at most 60 characters)");
    if (a.use !== undefined) {
      const aspect = aspects.get(a.use);
      need(aspect, "axis " + a.name + ": unknown aspect " + a.use);
      need(a.options === undefined, "axis " + a.name + ": give either use or options");
      options = aspect.options;
      if (a.only !== undefined) {
        need(Array.isArray(a.only) && a.only.length >= 2 && new Set(a.only).size === a.only.length, "axis " + a.name + ": only lists at least two option names");
        options = a.only.map((n) => {
          const o = aspect.options.find((x) => x.name === n);
          need(o, "axis " + a.name + ": aspect " + a.use + " has no option " + n);
          return o;
        });
      }
    } else {
      need(object(a.options), "axis " + a.name + ": options is {name:fragment,...}");
      options = Object.entries(a.options).map(([name, v]) => {
        need(OPTION.test(name), "axis " + a.name + ": option name " + name + " must be kebab-case");
        return { name, ...fragment(v, where + " axis " + a.name + "." + name) };
      });
    }
    need(options.length >= 2 && options.length <= LIMITS.options, "axis " + a.name + ": 2 to " + LIMITS.options + " options");
    return { name: a.name, title: a.title, use: a.use ?? null, options };
  });
  const variants = axes.reduce((n, a) => n * a.options.length, 1);
  need(variants <= LIMITS.variants, "the axes multiply to " + variants + " concrete parts; the limit is " + LIMITS.variants);
  need(typeof f.body === "string" ? f.body.trim() : Array.isArray(f.body) && f.body.length && f.body.every((l) => typeof l === "string"), "body: a JS expression, or a list of statement lines ending in return");
  const source = sourceOf(f.body);
  need(Buffer.byteLength(source) <= LIMITS.sourceBytes, "body is larger than " + LIMITS.sourceBytes + " bytes");
  const byName = new Map(axes.map((a) => [a.name, a]));
  const seen = new Set();
  for (const m of source.matchAll(HOLE)) {
    if (stageByName.has(m[1])) {
      need(!m[2], "body hole " + m[0] + ": a stage is called as ${" + m[1] + "}(...)");
      seen.add(m[1]);
      continue;
    }
    const axis = byName.get(m[1]);
    need(axis, "body uses ${" + m[1] + "} but there is no such axis" + (stages.length ? " or stage" : ""));
    need(!axis.from, "body hole " + m[0] + ": this axis is taken from a stage; it acts through ${" + String(axis.from).split(".")[0] + "}(...)");
    for (const o of axis.options)
      need(m[2] ? object(o.frag) && typeof o.frag[m[2]] === "string" : typeof o.frag === "string", "body hole " + m[0] + " does not fit option " + axis.name + "=" + o.name);
    seen.add(m[1]);
  }
  for (const a of axes) need(a.from || seen.has(a.name), "axis " + a.name + " is never used in body");
  for (const st of stages) need(seen.has(st.name), "stage " + st.name + " is never called in body");
  need(!/\$\{/.test(source.replace(HOLE, "")), "body has an unreadable ${...} hole");
  scan(source, where + " body");
  for (const a of axes) for (const o of a.options) if (o.frag !== null) scan(typeof o.frag === "string" ? o.frag : Object.values(o.frag).join("\n"), where + " axis " + a.name + "." + o.name);
  const choiceOf = (opt, label) => {
    need(opt === undefined || object(opt), label + ": opt is {axis:option}");
    for (const k of Object.keys(opt ?? {})) need(byName.has(k), label + ": no axis " + k);
    return axes.map((a) => {
      const name = opt?.[a.name];
      if (name === undefined) return 0;
      const i = a.options.findIndex((o) => o.name === name);
      need(i >= 0, label + ": axis " + a.name + " has no option " + name);
      return i;
    });
  };
  const fits = (args, label) => {
    need(Array.isArray(args) && args.length === params.length, label + ": expected " + params.length + " arguments");
    params.forEach((p, i) => need(conforms(p.t, args[i]), label + ": argument " + p.name + " is not " + p.type + ": " + JSON.stringify(args[i])));
  };
  need(Array.isArray(f.anchors) && f.anchors.length >= LIMITS.minAnchors && f.anchors.length <= LIMITS.anchors, "anchors: " + LIMITS.minAnchors + " to " + LIMITS.anchors + " worked examples with expected values");
  const anchors = f.anchors.map((a, i) => {
    const label = "anchor " + (i + 1);
    need(object(a) && Object.hasOwn(a, "expected"), label + ': {"opt":{axis:option},"args":[...],"expected":value}');
    fits(a.args, label);
    need(conforms(returns, a.expected), label + ": expected value is not " + f.returns);
    return { choice: choiceOf(a.opt, label), args: a.args, expected: a.expected };
  });
  // Every option must be pinned at least once by a value the author worked out independently.
  axes.forEach((a, k) =>
    a.options.forEach((o, i) => need(anchors.some((x) => x.choice[k] === i), "no anchor uses " + a.name + "=" + o.name + "; every option needs one worked example")),
  );
  need(Array.isArray(f.cases) && f.cases.length >= LIMITS.minCases && f.cases.length <= LIMITS.cases, "cases: " + LIMITS.minCases + " to " + LIMITS.cases + " argument lists, including edge inputs");
  f.cases.forEach((c, i) => fits(c, "case " + (i + 1)));
  need(new Set(f.cases.map((c) => JSON.stringify(c))).size === f.cases.length, "cases: repeated argument list");
  need(Array.isArray(f.laws) && f.laws.length >= 1 && f.laws.length <= LIMITS.laws && f.laws.every((l) => text(l, 600)), "laws: 1 to " + LIMITS.laws + " boolean expressions that hold for every concrete part");
  for (const l of f.laws) {
    need(/\bout\b/.test(l), "law must talk about out: " + l);
    scan(l, where + " law");
  }
  need(f.tolerance === undefined || (typeof f.tolerance === "number" && f.tolerance >= 0 && f.tolerance <= 1e-6), "tolerance: 0 to 1e-6");
  return {
    id: f.id,
    version: f.version,
    title: f.title,
    en: f.en,
    summary: f.summary,
    keywords: f.keywords ?? [],
    fields: f.fields,
    params,
    returnsType: f.returns,
    returns,
    inputs: f.inputs ?? {},
    gives: f.gives ?? "",
    axes,
    stages: stages.map((st) => ({ name: st.name, key: st.key, F: st.F, fix: st.fix, taken: [...st.taken].map(([j, t]) => ({ stageAxis: j, axis: t.axis, map: t.map })) })),
    variants,
    source,
    anchors,
    cases: f.cases,
    laws: f.laws,
    tolerance: f.tolerance ?? 1e-9,
  };
}

/* ---------- addressing concrete parts ---------- */
export const refPattern = /^([a-z][a-z0-9]*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*){1,3})(?:\{([^{}]*)\})?@(\d+)$/;
export function parseRef(ref) {
  const m = refPattern.exec(String(ref));
  if (!m) return null;
  const opt = {};
  for (const pair of m[2] ? m[2].split(",") : []) {
    const [k, v, extra] = pair.split("=");
    if (!k || !v || extra !== undefined || Object.hasOwn(opt, k)) return null;
    opt[k.trim()] = v.trim();
  }
  return { id: m[1], opt, version: +m[3] };
}
export function choiceFor(F, opt = {}) {
  for (const k of Object.keys(opt)) if (!F.axes.some((a) => a.name === k)) throw Error(F.id + " has no axis " + k + " (axes: " + F.axes.map((a) => a.name).join(", ") + ")");
  return F.axes.map((a) => {
    if (opt[a.name] === undefined) return 0;
    const i = a.options.findIndex((o) => o.name === opt[a.name]);
    if (i < 0) throw Error(F.id + ": axis " + a.name + " has no option " + opt[a.name] + " (options: " + a.options.map((o) => o.name).join(", ") + ")");
    return i;
  });
}
export function choiceAt(F, ordinal) {
  if (!Number.isSafeInteger(ordinal) || ordinal < 0 || ordinal >= F.variants) throw Error(F.id + ": no concrete part number " + ordinal);
  const c = new Array(F.axes.length);
  for (let i = F.axes.length - 1; i >= 0; i--) {
    const n = F.axes[i].options.length;
    c[i] = ordinal % n;
    ordinal = (ordinal - c[i]) / n;
  }
  return c;
}
export const ordinalOf = (F, choice) => F.axes.reduce((n, a, i) => n * a.options.length + choice[i], 0);
export const variantId = (F, choice) => (F.axes.length ? F.id + "{" + F.axes.map((a, i) => a.name + "=" + a.options[choice[i]].name).join(",") + "}" : F.id);
export const variantRef = (F, choice) => variantId(F, choice) + "@" + F.version;
// The options a stage runs with, once the recipe's own choice is known.
export function stageChoice(st, choice) {
  const c = st.fix.slice();
  for (const t of st.taken) c[t.stageAxis] = t.map[choice[t.axis]];
  return c;
}
// The source this concrete part is expected to become. A stage appears as the function its own part becomes.
export function specialize(F, choice) {
  const at = new Map(F.axes.map((a, i) => [a.name, a.options[choice[i]].frag]));
  for (const st of F.stages)
    at.set(st.name, "(function(" + st.F.params.map((p) => p.name).join(",") + '){"use strict";return (' + specialize(st.F, stageChoice(st, choice)) + "\n)})");
  return F.source.replace(HOLE, (_, axis, key) => (key ? at.get(axis)[key] : at.get(axis)));
}
export function signature(F) {
  const axes = F.axes.map((a) => a.name + ":" + a.options.map((o) => o.name).join("|")).join("; ");
  return F.id + "@" + F.version + "(" + F.params.map((p) => p.name + ":" + p.type).join(", ") + ")->" + F.returnsType + (axes ? " {" + axes + "}" : "");
}
