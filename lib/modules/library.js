import { join } from "node:path";
import { homedir } from "node:os";
import { mkdirSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { primitives } from "./core.js";
import { simulate } from "../build/verify.js";
import { save, locked, optional } from "../build/store.js";
import { digest, object } from "../build/contract.js";
import { catalog } from "./catalog.js";

export const libraryDir = () => process.env.KURON_LIBRARY_DIR || join(homedir(), ".kuron", "library");
const file = (dir) => join(dir, "modules.json");
const idPattern = /^[a-zA-Z][a-zA-Z0-9._-]{0,95}$/;
const ref = (m) => m.id + "@" + m.version;
// Stored modules are listed; the concrete parts of catalog families are far too many to list and are
// built on demand when a design names one as family{axis=option,...}@version.
class Library extends Map {
  get(key) {
    return super.get(key) ?? this.parts?.variant(key) ?? undefined;
  }
  has(key) {
    return super.has(key) || Boolean(this.parts?.variant(key));
  }
}
export function library(dir = libraryDir()) {
  const standard = JSON.parse(readFileSync(new URL("./standard.json", import.meta.url), "utf8"));
  const all = [...primitives, ...standard, ...optional(file(dir), [])];
  const db = new Library(all.map((m) => [ref(m), m]));
  // Listing and using built-ins needs no family catalog.
  let parts;
  Object.defineProperty(db, "parts", { get: () => parts ??= catalog({ user: join(dir, "families") }) });
  return db;
}
export function signatures(db) {
  const latest = new Map();
  for (const m of db.values()) latest.set(m.id, m);
  return [...latest.values()].map((m) => ref(m) + "(" + m.params.join(",") + ")");
}

// Expressions are JSON literals, source fields, or calls to pinned modules.
export function compiler(db, { allowFields = true } = {}) {
  const used = new Map(),
    functions = new Map(),
    visiting = new Set();
  let nodes = 0;
  function expression(expr, params = new Map(), allow = allowFields, depth = 0) {
    if (++nodes > 12000 || depth > 48) throw Error("Assembly expression is too large");
    if (expr === null || ["boolean", "number", "string"].includes(typeof expr)) return JSON.stringify(expr);
    if (object(expr)) {
      const keys = Object.keys(expr),
        k = keys[0],
        v = expr[k];
      if (keys.length !== 1) throw Error("Use {literal:...} for JSON constants");
      if (k === "literal") return "JSON.parse(" + JSON.stringify(JSON.stringify(v)) + ")";
      if (k === "param" && params.has(v)) return params.get(v);
      if (allow && ["state", "input", "target"].includes(k) && typeof v === "string")
        return (k === "input" ? "inputs" : k) + "?.[" + JSON.stringify(v) + "]";
      throw Error("Invalid expression reference: " + JSON.stringify(expr));
    }
    if (!Array.isArray(expr) || typeof expr[0] !== "string") throw Error("Expected a part call [\"family{axis=option,...}@version\", argument, ...]; write a list or object argument as {\"literal\": ...}, for example {\"literal\": [2, 1]}");
    const m = db.get(expr[0]);
    if (!m) throw Error("Unknown part " + expr[0] + ": a call names a concrete part family{axis=option,...}@version with its options separated by commas, as parts_describe shows it; a list of values is written {\"literal\": [...]}");
    if (m.params.length !== expr.length - 1) throw Error("Wrong number of arguments for " + expr[0] + ": it takes " + m.params.length + " (" + m.params.join(", ") + "), not " + (expr.length - 1));
    const key = ref(m);
    if (visiting.has(key)) throw Error("Recursive module " + key);
    if (!used.has(key)) {
      visiting.add(key);
      const names = m.params.map((p, i) => (m.body ? p : "p" + i));
      const body = m.body ?? expression(m.expr, new Map(m.params.map((p, i) => [p, names[i]])), false, depth + 1);
      const name = "m" + functions.size;
      functions.set(key, "const " + name + "=(" + names.join(",") + ")=>(" + body + ");");
      used.set(key, { name, hash: digest(m) });
      visiting.delete(key);
    }
    return (
      used.get(key).name +
      "(" +
      expr
        .slice(1)
        .map((e) => expression(e, params, allow, depth + 1))
        .join(",") +
      ")"
    );
  }
  return {
    expression,
    source: () => [...functions.values()].join("\n"),
    pins: () => Object.fromEntries([...used].map(([k, v]) => [k, v.hash])),
  };
}
export async function valueOf(db, expr) {
  const c = compiler(db, { allowFields: false }),
    v = c.expression(expr);
  return (await simulate(c.source() + "\nreturn {value:(" + v + ")};", {}, { inputs: {} })).value;
}
export async function install(batch, dir = libraryDir()) {
  if (!Array.isArray(batch) || !batch.length) throw Error("Expected a batch of modules");
  mkdirSync(dir, { recursive: true });
  return locked(dir, async () => {
    const db = library(dir),
      stored = optional(file(dir), []),
      added = [];
    for (const spec of batch) {
      const { id, params, expr, tests } = spec;
      if (
        !idPattern.test(id) ||
        typeof id !== "string" ||
        !Array.isArray(params) ||
        params.some((p) => typeof p !== "string" || !idPattern.test(p)) ||
        new Set(params).size !== params.length ||
        !Array.isArray(tests) ||
        tests.length < 1 ||
        expr === undefined
      )
        throw Error("Invalid module " + String(id) + "; expected unique parameters, expression and test cases");
      if (primitives.some((p) => p.id === id) || db.parts?.latest.has(id))
        throw Error("Choose a distinct name for a derived module");
      const previous = [...db.values()].filter((m) => m.id === id).at(-1);
      const version = (spec.base ?? 0) + 1;
      if (!Number.isSafeInteger(version) || version < 1) throw Error("Invalid base version");
      const m = { id, version, params, expr, tests },
        key = ref(m);
      if (db.has(key) && isDeepStrictEqual(db.get(key), m)) {
        added.push(key);
        continue;
      }
      if ((previous?.version ?? 0) !== version - 1) throw Error("Stale base for " + id);
      db.set(key, m);
      for (const t of tests) {
        if (!Array.isArray(t.args) || t.args.length !== params.length || !Object.hasOwn(t, "expected"))
          throw Error("Invalid test for " + key);
        const actual = await valueOf(db, [key, ...t.args.map((v) => ({ literal: v }))]);
        if (!isDeepStrictEqual(actual, t.expected))
          throw Error(
            "Module test failed: " +
              key +
              " expected " +
              JSON.stringify(t.expected) +
              " got " +
              JSON.stringify(actual),
          );
      }
      stored.push(m);
      added.push(key);
    }
    save(file(dir), stored);
    return added;
  });
}
