// Proof by execution. Every concrete part of a family is built and run inside QuickJS, never in Node:
// the worked examples must match, the laws must hold, every option must change something observable,
// and a fingerprint of each part's answers is kept so that parts that behave alike are counted once.
import { createHash } from "node:crypto";
import { getQuickJS, shouldInterruptAfterDeadline } from "quickjs-emscripten";
import { conforms, near, HOLE, choiceAt, variantId, specialize, stageChoice, LIMITS } from "./families.js";

const QJS = await getQuickJS();
// Changes whenever a proof could come out differently for the same family; kept proofs are tied to it.
export const PROOF_VERSION = 2;

// One evaluation in a fresh runtime. The source must evaluate to a string.
export function sandbox(source, { ms = 30000, memory = 512 * 1024 * 1024, progress = null } = {}) {
  const runtime = QJS.newRuntime();
  runtime.setMemoryLimit(memory);
  runtime.setMaxStackSize(1024 * 1024);
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + ms));
  const vm = runtime.newContext();
  try {
    const r = vm.evalCode(source);
    if (r.error) {
      const e = vm.dump(r.error);
      r.error.dispose();
      let at = "";
      if (progress) {
        runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 200));
        const p = vm.evalCode("String(globalThis." + progress + ")");
        if (p.error) p.error.dispose();
        else (at = " at " + vm.getString(p.value)), p.value.dispose();
      }
      const message = e && typeof e === "object" ? (e.name ? e.name + ": " : "") + e.message : String(e);
      throw Error((/interrupted/i.test(message) ? "ran longer than " + ms + " ms" : message) + at);
    }
    const value = vm.getString(r.value);
    r.value.dispose();
    return value;
  } finally {
    vm.dispose();
    runtime.dispose();
  }
}

// Runs inside the sandbox. Self-contained: it may only use its argument and the helpers passed as text.
function prover(F, conforms, near) {
  const errors = [],
    note = (e) => {
      if (errors.length < 12) errors.push(e);
    };
  const radix = F.axes.map((a) => a.options.length),
    total = radix.reduce((a, b) => a * b, 1);
  const index = {};
  F.axes.forEach((a, i) => (index[a.name] = i));
  const hole = new RegExp(F.hole, "g");
  const choiceAt = (n) => {
    const c = new Array(radix.length);
    for (let i = radix.length - 1; i >= 0; i--) (c[i] = n % radix[i]), (n = (n - c[i]) / radix[i]);
    return c;
  };
  const ordinalOf = (c) => c.reduce((n, x, i) => n * radix[i] + x, 0);
  const idOf = (c) => (radix.length ? F.id + "{" + F.axes.map((a, i) => a.name + "=" + a.options[c[i]].name).join(",") + "}" : F.id);
  // A stage is compiled once per combination of its own options and shared by every concrete part that uses
  // it; the body is compiled once per combination of the family's own options.
  const stageIndex = {};
  F.stages.forEach((st, i) => {
    stageIndex[st.name] = i;
    st.index = {};
    st.axes.forEach((a, k) => (st.index[a.name] = k));
    st.cache = {};
  });
  const stageFn = (st, c) => {
    const sc = st.fix.slice();
    for (const t of st.taken) sc[t.stageAxis] = t.map[c[t.axis]];
    const key = sc.join(",");
    if (!st.cache[key]) {
      const src = st.source.replace(hole, (_, axis, part) => {
        const frag = st.axes[st.index[axis]].options[sc[st.index[axis]]];
        return part ? frag[part] : frag;
      });
      st.cache[key] = (0, eval)("(function(" + st.params.join(",") + '){"use strict";return (' + src + "\n)})");
    }
    return st.cache[key];
  };
  const own = F.axes.map((a, i) => (a.taken ? -1 : i)).filter((i) => i >= 0);
  const factories = {};
  const compile = (c) => {
    const key = own.map((i) => c[i]).join(",");
    if (!factories[key]) {
      const src = F.source.replace(hole, (_, name, part) => {
        if (name in stageIndex) return "__stage" + stageIndex[name];
        const frag = F.axes[index[name]].options[c[index[name]]].frag;
        return part ? frag[part] : frag;
      });
      factories[key] = (0, eval)("(function(" + F.stages.map((_, i) => "__stage" + i).join(",") + "){return function(" + F.params.join(",") + '){"use strict";return (' + src + "\n)}})");
    }
    return factories[key].apply(null, F.stages.map((st) => stageFn(st, c)));
  };
  // One pass over a result does two jobs: it refuses anything that is not plain JSON, and it writes the text
  // the fingerprint is made from. Numbers to 12 significant digits and keys in order: floating-point noise and
  // key order do not make two parts different.
  const NOT_JSON = {};
  const canon = (v, depth) => {
    if (v === null) return "null";
    const t = typeof v;
    if (t === "number") {
      if (v !== v || v === Infinity || v === -Infinity) throw NOT_JSON;
      if (v === 0) return "0";
      if (v % 1 === 0 && v < 1e12 && v > -1e12) return "" + v;
      return String(+v.toPrecision(12));
    }
    if (t === "string") return JSON.stringify(v);
    if (t === "boolean") return v ? "true" : "false";
    if (t !== "object" || depth > 40) throw NOT_JSON;
    if (Array.isArray(v)) {
      let s = "[";
      for (let i = 0; i < v.length; i++) s += (i ? "," : "") + (i in v ? canon(v[i], depth + 1) : "");
      return s + "]";
    }
    const p = Object.getPrototypeOf(v);
    if (p !== Object.prototype && p !== null) throw NOT_JSON;
    const keys = Object.keys(v);
    if (keys.length > 1) keys.sort();
    let s = "{";
    for (let i = 0; i < keys.length; i++) s += (i ? "," : "") + JSON.stringify(keys[i]) + ":" + canon(v[keys[i]], depth + 1);
    return s + "}";
  };
  const hash = (str) => {
    let h1 = 0xdeadbeef,
      h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(36) + "." + (h1 >>> 0).toString(36);
  };
  const laws = F.laws.map((l, i) => {
    try {
      return (0, eval)("(function(out,opt,args,self," + F.params.join(",") + '){"use strict";return (' + l + "\n)})");
    } catch (e) {
      note({ kind: "law-syntax", law: i + 1, detail: String(e.message || e) });
      return null;
    }
  });
  // Arguments are frozen once and shared by every concrete part: a part that tries to change them is caught
  // at the write, and nothing has to be copied or compared per call.
  const freeze = (v) => {
    if (v !== null && typeof v === "object") {
      Object.freeze(v);
      for (const k of Object.keys(v)) freeze(v[k]);
    }
    return v;
  };
  const inputs = F.cases.map(freeze);
  F.anchors.forEach((a) => freeze(a.args));
  const anchorsAt = {};
  F.anchors.forEach((a, i) => {
    const n = ordinalOf(a.choice);
    (anchorsAt[n] = anchorsAt[n] || []).push(i);
  });
  const prints = new Array(total);
  let evals = 0,
    lawChecks = 0,
    anchorsPassed = 0;
  const run = (fn, id, label, args) => {
    let out;
    try {
      out = fn.apply(null, args);
    } catch (e) {
      const detail = String((e && e.message) || e);
      if (!(e instanceof TypeError && /read-only|not extensible|could not delete|not configurable/i.test(detail))) {
        note({ kind: "threw", part: id, at: label, args, detail });
        return { failed: true };
      }
      // A write to a frozen argument. It may have been a write that changes nothing (sorting a sorted list):
      // run once more on a private copy and see whether the copy really changed.
      const before = JSON.stringify(args),
        copy = JSON.parse(before);
      try {
        out = fn.apply(null, copy);
      } catch (again) {
        note({ kind: "threw", part: id, at: label, args, detail: String((again && again.message) || again) });
        return { failed: true };
      }
      if (JSON.stringify(copy) !== before) {
        note({ kind: "mutates-input", part: id, at: label, args, detail: "the part changed its arguments; copy first and return new values" });
        return { failed: true };
      }
    }
    evals++;
    let text;
    try {
      text = canon(out, 0);
    } catch (e) {
      if (e !== NOT_JSON) throw e;
      note({ kind: "not-json", part: id, at: label, args, detail: "the result holds undefined, NaN, Infinity or a non-plain object: " + String(out) });
      return { failed: true };
    }
    if (!conforms(F.returns, out)) {
      note({ kind: "wrong-type", part: id, at: label, args, detail: "result is not " + F.returnsType + ": " + JSON.stringify(out) });
      return { failed: true };
    }
    return { out, args, text };
  };
  for (let n = 0; n < total && errors.length < 12; n++) {
    const c = choiceAt(n),
      id = idOf(c);
    globalThis.__at = id;
    let fn;
    try {
      fn = compile(c);
    } catch (e) {
      note({ kind: "syntax", part: id, detail: String((e && e.message) || e) });
      continue;
    }
    const opt = {};
    F.axes.forEach((a, i) => (opt[a.name] = a.options[c[i]].name));
    const check = (r, label) => {
      for (let k = 0; k < laws.length; k++) {
        if (!laws[k]) continue;
        let ok;
        try {
          ok = laws[k].apply(null, [r.out, opt, r.args, fn].concat(r.args));
        } catch (e) {
          ok = "threw " + String((e && e.message) || e);
        }
        lawChecks++;
        if (ok !== true) note({ kind: "law", part: id, at: label, law: F.laws[k], args: r.args, out: r.out, detail: ok === false ? "the law is false here" : "the law returned " + String(ok) });
      }
    };
    for (const i of anchorsAt[n] || []) {
      const a = F.anchors[i],
        r = run(fn, id, "anchor " + (i + 1), a.args);
      if (r.failed) continue;
      if (!near(r.out, a.expected, F.tolerance)) note({ kind: "anchor", part: id, at: "anchor " + (i + 1), args: a.args, expected: a.expected, actual: r.out });
      else anchorsPassed++;
      check(r, "anchor " + (i + 1));
    }
    let print = "";
    for (let k = 0; k < inputs.length; k++) {
      const r = run(fn, id, "case " + (k + 1), inputs[k]);
      if (r.failed) {
        print = null;
        break;
      }
      check(r, "case " + (k + 1));
      print += r.text + "\n";
    }
    prints[n] = print === null ? null : hash(print);
  }
  return JSON.stringify({ total, evals, lawChecks, anchorsPassed, prints, errors });
}

const payload = (F) => ({
  id: F.id,
  hole: HOLE.source,
  params: F.params.map((p) => p.name),
  returns: F.returns,
  returnsType: F.returnsType,
  axes: F.axes.map((a) => ({ name: a.name, taken: Boolean(a.from), options: a.options.map((o) => ({ name: o.name, frag: o.frag })) })),
  stages: F.stages.map((st) => ({
    name: st.name,
    params: st.F.params.map((p) => p.name),
    source: st.F.source,
    axes: st.F.axes.map((a) => ({ name: a.name, options: a.options.map((o) => o.frag) })),
    fix: st.fix,
    taken: st.taken,
  })),
  source: F.source,
  anchors: F.anchors,
  cases: F.cases,
  laws: F.laws,
  tolerance: F.tolerance,
});

// Run the whole family. Returns a receipt; `problems` is empty when the family is accepted.
export function prove(F, { ms = 60000 } = {}) {
  const started = Date.now();
  let raw;
  try {
    raw = JSON.parse(
      sandbox("(" + prover + ")(" + JSON.stringify(payload(F)) + "," + conforms + "," + near + ")", { ms, progress: "__at" }),
    );
  } catch (e) {
    return { id: F.id, version: F.version, variants: F.variants, problems: ["family " + F.id + ": " + e.message] };
  }
  const problems = raw.errors.map((e) => "family " + F.id + ": " + describe(e));
  const receipt = {
    id: F.id,
    version: F.version,
    variants: raw.total,
    evals: raw.evals,
    lawChecks: raw.lawChecks,
    anchors: raw.anchorsPassed,
    cases: F.cases.length,
    ms: Date.now() - started,
    problems,
  };
  if (problems.length) return receipt;
  // Two options that never give a different answer on any case are one option: ask for a case that separates them.
  const stride = F.axes.map((_, i) => F.axes.slice(i + 1).reduce((n, a) => n * a.options.length, 1));
  F.axes.forEach((a, k) => {
    const n = a.options.length,
      apart = Array.from({ length: n }, () => new Array(n).fill(false));
    let open = (n * (n - 1)) / 2;
    for (let base = 0; base < raw.total && open; base++) {
      if (Math.floor(base / stride[k]) % n !== 0) continue;
      for (let i = 0; i < n && open; i++)
        for (let j = i + 1; j < n; j++)
          if (!apart[i][j] && raw.prints[base + i * stride[k]] !== raw.prints[base + j * stride[k]]) (apart[i][j] = true), open--;
    }
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        if (!apart[i][j])
          problems.push(
            "family " + F.id + ": options " + a.name + "=" + a.options[i].name + " and " + a.name + "=" + a.options[j].name +
              " give the same answers on every case. Add a case where they differ, or drop one of them.",
          );
  });
  const distinct = new Set(raw.prints).size;
  receipt.distinct = distinct;
  if (distinct < raw.total * LIMITS.distinctRatio)
    problems.push(
      "family " + F.id + ": only " + distinct + " of " + raw.total + " concrete parts can be told apart by the cases. Make the axes independent or add cases that expose them.",
    );
  receipt.golden = createHash("sha256").update(raw.prints.join("\n")).digest("hex").slice(0, 32);
  return receipt;
}
function describe(e) {
  const j = (v) => JSON.stringify(v);
  const head = (e.part ? e.part + " " : "") + (e.at ? "(" + e.at + ") " : "");
  if (e.kind === "anchor") return head + "args " + j(e.args) + " expected " + j(e.expected) + " but the body gives " + j(e.actual);
  if (e.kind === "law") return head + "breaks the law `" + e.law + "` with args " + j(e.args) + " → " + j(e.out) + ": " + e.detail;
  if (e.kind === "syntax") return head + "does not compile: " + e.detail;
  if (e.kind === "law-syntax") return "law " + e.law + " does not compile: " + e.detail;
  return head + e.kind + (e.args ? " with args " + j(e.args) : "") + ": " + e.detail;
}

// Run inside QuickJS. Check the value before JSON can silently turn NaN into null or drop undefined fields.
// Keep the same contract for both the reference part and an implementation handed in for comparison.
function runCases(fn, lists) {
  function check(v, depth = 0) {
    if (v === null || typeof v === "boolean" || typeof v === "string" || Number.isFinite(v)) return;
    if (typeof v !== "object" || depth > 40) throw Error("result is not a plain JSON value");
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) check(v[i], depth + 1);
    } else {
      const proto = Object.getPrototypeOf(v);
      if (proto !== null && proto !== Object.prototype) throw Error("result is not a plain JSON object");
      for (const key of Object.keys(v)) check(v[key], depth + 1);
    }
  }
  return lists.map((args) => {
    try {
      const before = JSON.stringify(args);
      const value = fn.apply(null, args);
      if (JSON.stringify(args) !== before) throw Error("changed the input; return a new value instead");
      check(value);
      return { value };
    } catch (e) {
      return { error: String((e && e.message) || e) || "threw an exception" };
    }
  });
}

// The answers of one concrete part, for the given argument lists (or its own cases).
export function answers(F, choice, argLists = F.cases, { ms = 2000 } = {}) {
  const src = specialize(F, choice);
  const program =
    "JSON.stringify((function(){const f=(function(" + F.params.map((p) => p.name).join(",") +
    '){"use strict";return (' + src + "\n)});return (" + runCases + ")(f," + JSON.stringify(argLists) + ")})())";
  return JSON.parse(sandbox(program, { ms, memory: 64 * 1024 * 1024 }));
}

// The functions a recipe's body calls: its stages, already built with the decisions this concrete part takes.
// They sit in an outer scope, so an implementation that writes its own version simply shadows them.
export function stageScope(F, choice) {
  return F.stages.map((st) => "const " + st.name + "=(function(" + st.F.params.map((p) => p.name).join(",") + '){"use strict";return (' + specialize(st.F, stageChoice(st, choice)) + "\n)});").join("");
}

// Every input on which an implementation written elsewhere answers differently from the part. Inputs the part itself
// cannot answer are not counted. For a recipe, the stages are in scope under their names.
export function differences(F, choice, body, lists, { ms = 3000 } = {}) {
  const expected = answers(F, choice, lists, { ms: Math.max(2000, ms) });
  // Accept either an expression or the statements of a function body, as a model may hand in both forms.
  const candidate = Array.isArray(body) ? body.join("\n") : String(body);
  const head = "(function(){" + stageScope(F, choice) + "return (function(" + F.params.map((p) => p.name).join(",") + '){"use strict";';
  const tail = "\n})})()";
  const program =
    "JSON.stringify((function(){let f;try{f=(0,eval)(" + JSON.stringify(head + "return (" + candidate + "\n)" + tail) +
    ")}catch(e1){try{f=(0,eval)(" + JSON.stringify(head + candidate + tail) +
    ")}catch(e){return {syntax:String((e&&e.message)||e)}}}return {runs:(" + runCases + ")(f," + JSON.stringify(lists) + ")}})())";
  let got;
  try {
    got = JSON.parse(sandbox(program, { ms, memory: 64 * 1024 * 1024 }));
  } catch (e) {
    return { failed: e.message };
  }
  if (got.syntax) return { failed: "does not compile: " + got.syntax };
  const list = [], skipped = [];
  let compared = 0;
  lists.forEach((args, i) => {
    const e = expected[i],
      a = got.runs[i];
    if (e.error) { skipped.push({ index: i, args, error: "reference part: " + e.error }); return }
    compared++;
    if (a.error) list.push({ args, expected: e.value, error: a.error });
    else if (!near(a.value, e.value, F.tolerance)) list.push({ args, expected: e.value, actual: a.value });
  });
  return { compared, list, skipped };
}

// An implementation written elsewhere (a local model, a person) against one concrete part: same inputs, compared answers.
// For a recipe, the stages are in scope under their names, so the implementation only has to write the flow.
export function compare(F, choice, body, { extra = [], ms = 3000 } = {}) {
  const part = variantId(F, choice) + "@" + F.version;
  const lists = [...F.anchors.filter((a) => a.choice.every((x, i) => x === choice[i])).map((a) => a.args), ...F.cases, ...extra];
  const r = differences(F, choice, body, lists, { ms });
  if (r.failed) return { part, matched: false, compared: 0, differences: [{ error: r.failed }] };
  // Extra probes may fall outside a part's domain. Every worked example and recorded case must run.
  const missing = r.skipped.filter((x) => x.index < lists.length - extra.length);
  const issues = [...missing, ...r.list];
  if (!r.compared && !issues.length) issues.push({ error: "no comparable inputs" });
  return { part, matched: !issues.length, compared: r.compared, differences: issues.slice(0, 5) };
}

// Aspects are shared option sets. Each option carries its own tests.
export function proveAspect(A) {
  const problems = [];
  for (const o of A.options) {
    const frag = typeof o.frag === "string" ? o.frag : "({" + Object.entries(o.frag).map(([k, v]) => k + ":(" + v + ")").join(",") + "})";
    const tests = A.tests.filter((t) => t.option === o.name);
    const program =
      "JSON.stringify((function(){const F=(" + frag + ");return [" +
      tests.map((t) => "(function(){try{return {value:(" + (t.js ?? "F.apply(null," + JSON.stringify(t.args) + ")") + ")}}catch(e){return {error:String((e&&e.message)||e)}}})()").join(",") +
      "]})())";
    let got;
    try {
      got = JSON.parse(sandbox(program, { ms: 2000, memory: 64 * 1024 * 1024 }));
    } catch (e) {
      problems.push("aspect " + A.id + "=" + o.name + ": " + e.message);
      continue;
    }
    tests.forEach((t, i) => {
      if (got[i].error || !near(got[i].value ?? null, t.expected, 1e-9))
        problems.push("aspect " + A.id + "=" + o.name + ": " + (t.js ?? JSON.stringify(t.args)) + " expected " + JSON.stringify(t.expected) + " got " + JSON.stringify(got[i].error ?? got[i].value));
    });
  }
  return problems;
}
export { choiceAt };
