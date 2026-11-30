// The catalog: families of parts kept as data files, the map of programming fields they cover, and the
// ledger of what was actually run. Nothing here stores a concrete part; it is built when it is asked for.
import { readFileSync, readdirSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { digest, object } from "../build/contract.js";
import { resolveAspect, resolveFamily, parseRef, choiceFor, variantId, specialize, signature } from "./families.js";
import { prove, proveAspect, answers, PROOF_VERSION } from "./proof.js";
import { primitives } from "./core.js";

export const catalogDir = fileURLToPath(new URL("./catalog/", import.meta.url));
const userDir = () => join(process.env.KURON_LIBRARY_DIR || join(homedir(), ".kuron", "library"), "families");
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const bundled = (name) => readJson(fileURLToPath(new URL("./" + name, import.meta.url)));

// One family per line: a file of hundreds of families stays readable in a diff and a third of the size.
export function familyFileText(data) {
  const { families, ...rest } = data;
  const head = Object.entries(rest).map(([k, v]) => JSON.stringify(k) + ":" + JSON.stringify(v));
  return "{" + [...head, '"families":[\n' + families.map((f) => JSON.stringify(f)).join(",\n") + "\n]"].join(",\n") + "}\n";
}

let fieldCache;
export function fields() {
  if (fieldCache) return fieldCache;
  const tree = bundled("fields.json"),
    byId = new Map();
  for (const d of tree.domains)
    for (const s of d.subdomains)
      for (const f of s.fields) byId.set(f.id, { ...f, subdomain: s.id, subdomainTitle: s.title, domain: d.id, domainTitle: d.title });
  return (fieldCache = { tree, byId, counts: tree.counts });
}
let aspectCache;
export function sharedAspects() {
  if (aspectCache) return aspectCache;
  aspectCache = new Map(bundled("aspects.json").aspects.map((a) => [a.id, resolveAspect(a)]));
  return aspectCache;
}
let reservedCache;
const reservedIds = () => (reservedCache ??= new Set([...primitives, ...bundled("standard.json")].map((m) => m.id)));

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".json") && !["ledger.json", "index.json"].includes(e.name) ? [join(dir, e.name)] : []))
    .sort();
}

// The words a family can be found by. Latin words as they are; other scripts as pairs of characters.
export function tokens(text) {
  const out = new Set();
  for (const run of String(text).toLowerCase().match(/[a-z0-9]+|[^\x00-\x7f]+/g) ?? []) {
    if (/^[a-z0-9]/.test(run)) {
      if (run.length > 1) out.add(run);
    } else {
      const chars = [...run].filter((c) => !/[\s、。・（）「」／]/.test(c));
      if (chars.length === 1) out.add(chars[0]);
      for (let i = 0; i + 1 < chars.length; i++) out.add(chars[i] + chars[i + 1]);
    }
  }
  return out;
}

const caches = new Map();
export function catalog({ dir = catalogDir, user = userDir() } = {}) {
  const files = [...walk(dir), ...walk(user)];
  const ledgers = [join(dir, "ledger.json"), join(user, "ledger.json")].filter((f) => existsSync(f));
  const stamp = [...files, ...ledgers].map((f) => f + ":" + statSync(f).mtimeMs + ":" + statSync(f).size).join("|");
  const key = dir + "|" + user;
  const cached = caches.get(key);
  if (cached?.stamp === stamp) return cached.value;
  const value = build(dir, files, user);
  caches.set(key, { stamp, value });
  return value;
}

function build(dir, files, user) {
  const shared = sharedAspects(),
    entries = new Map(),
    latest = new Map(),
    links = new Map(),
    broken = [];
  for (const file of files) {
    let data;
    try {
      data = readJson(file);
    } catch (e) {
      broken.push(file + ": " + e.message);
      continue;
    }
    const local = data.aspects?.length ? new Map([...shared, ...data.aspects.map((a) => [a.id, a])]) : shared;
    for (const raw of data.families ?? []) {
      const k = raw.id + "@" + raw.version;
      if (entries.has(k)) {
        broken.push(file + ": " + k + " is already defined in " + entries.get(k).file);
        continue;
      }
      entries.set(k, { raw, file, local });
      if ((latest.get(raw.id) ?? 0) < raw.version) latest.set(raw.id, raw.version);
    }
    for (const l of data.links ?? []) {
      if (!links.has(l.family)) links.set(l.family, new Set());
      for (const f of l.fields ?? []) links.get(l.family).add(f);
    }
  }
  const read = (path) => (existsSync(path) ? readJson(path) : { families: {} });
  const own = read(join(dir, "ledger.json"));
  const ledger = { at: own.at ?? null, families: { ...own.families, ...read(join(user, "ledger.json")).families } };
  const resolved = new Map(),
    built = new Map();
  const taxonomy = fields();
  function family(key) {
    if (resolved.has(key)) return resolved.get(key);
    const e = entries.get(key);
    if (!e) return null;
    const aspects = e.local === shared ? shared : new Map([...e.local].map(([id, a]) => [id, shared.get(id) ?? resolveAspect(a)]));
    const F = resolveFamily(e.raw, { aspects, fields: taxonomy.byId, family });
    resolved.set(key, F);
    return F;
  }
  // family{axis=option}@version → a pinned module with its specialised source and worked answers.
  function variant(ref) {
    if (built.has(ref)) return built.get(ref);
    const p = parseRef(ref);
    if (!p || !entries.has(p.id + "@" + p.version)) return null;
    const F = family(p.id + "@" + p.version),
      choice = choiceFor(F, p.opt),
      id = variantId(F, choice),
      canonical = id + "@" + F.version;
    let m = built.get(canonical);
    if (!m) {
      const got = answers(F, choice);
      const tests = [
        ...F.anchors.filter((a) => a.choice.every((x, i) => x === choice[i])).map((a) => ({ args: a.args, expected: a.expected })),
        ...F.cases.map((args, i) => ({ args, expected: got[i].value ?? null })).filter((_, i) => !got[i].error),
      ];
      m = { id, version: F.version, params: F.params.map((x) => x.name), body: specialize(F, choice), tests, family: F.id, title: F.title };
      if (built.size > 4000) built.clear();
      built.set(canonical, m);
    }
    built.set(ref, m);
    return m;
  }
  let indexCache;
  function index() {
    if (indexCache) return indexCache;
    indexCache = [];
    for (const [key, e] of entries) {
      if (latest.get(e.raw.id) !== e.raw.version) continue;
      const r = e.raw,
        weights = new Map();
      const add = (text, w) => {
        for (const t of tokens(text)) if ((weights.get(t) ?? 0) < w) weights.set(t, w);
      };
      const tagged = [...new Set([...(r.fields ?? []), ...(links.get(r.id) ?? [])])];
      add(String(r.id).replace(/[.-]/g, " "), 4);
      add(r.en ?? "", 3);
      add(r.title ?? "", 3);
      add((r.keywords ?? []).join(" "), 3);
      add(r.summary ?? "", 1);
      for (const a of r.axes ?? []) add((a.title ?? "") + " " + a.name, 1);
      for (const id of tagged) {
        const f = taxonomy.byId.get(id);
        if (f) add(f.name + " " + f.topics.join(" "), 1);
      }
      indexCache.push({ key, id: r.id, fields: tagged, weights });
    }
    // A word that appears in few families says more than one that appears in most of them.
    const seenIn = new Map();
    for (const row of indexCache) for (const t of row.weights.keys()) seenIn.set(t, (seenIn.get(t) ?? 0) + 1);
    indexCache.rarity = (t) => Math.log(1 + indexCache.length / (seenIn.get(t) ?? indexCache.length));
    return indexCache;
  }
  // Rank families by the words of a request. A field id or prefix ("2", "2.4", "2.4.1") narrows it.
  function search(query, { field = null, limit = 20 } = {}) {
    const q = [...tokens(query ?? "")];
    const inField = (ids) => !field || ids.some((id) => id === field || id.startsWith(field + "."));
    const hits = [],
      rows = index();
    for (const row of rows) {
      if (!inField(row.fields)) continue;
      let score = 0;
      for (const t of q) if (row.weights.has(t)) score += row.weights.get(t) * rows.rarity(t);
      if (score > 0 || !q.length) hits.push({ key: row.key, score });
    }
    hits.sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : 1));
    return hits.slice(0, limit).map((h) => ({ ...h, family: family(h.key) }));
  }
  // What the design model reads, within a byte budget: the closest families with every option spelled out,
  // then more families by name and axis names only (usable with their default options).
  function cards(query, { field = null, budget = 9000, limit = 60, full = 10 } = {}) {
    const lines = [];
    let bytes = 0;
    for (const [i, { family: F }] of search(query, { field, limit }).entries()) {
      const line =
        i < full
          ? signature(F) + " — " + F.title + ": " + F.summary
          : F.id + "@" + F.version + "(" + F.params.map((p) => p.name).join(",") + ")" + (F.axes.length ? " {" + F.axes.map((a) => a.name).join(",") + "}" : "") + " — " + F.title;
      bytes += Buffer.byteLength(line) + 1;
      if (bytes > budget) break;
      lines.push(line);
    }
    return lines;
  }
  function coverage() {
    const per = new Map([...taxonomy.byId.keys()].map((id) => [id, { own: 0, linked: 0 }]));
    for (const [, e] of entries) {
      if (latest.get(e.raw.id) !== e.raw.version) continue;
      for (const id of e.raw.fields ?? []) if (per.has(id)) per.get(id).own++;
      for (const id of links.get(e.raw.id) ?? []) if (per.has(id) && !(e.raw.fields ?? []).includes(id)) per.get(id).linked++;
    }
    return per;
  }
  // What a ledger entry must match: the family's own text and that of every family it is built from.
  function fingerprint(key) {
    const e = entries.get(key);
    if (!e) return null;
    const parts = Object.values(e.raw.stages ?? {}).map((st) => entries.get(st?.part)?.raw ?? null);
    return digest(parts.length ? [e.raw, ...parts] : e.raw);
  }
  function stats() {
    let families = 0,
      declared = 0,
      proven = 0,
      distinct = 0,
      evals = 0,
      unproven = 0;
    // Plain families and recipes are reported apart: a recipe's count is a count of combinations of other parts.
    const kinds = { plain: { families: 0, declared: 0, distinct: 0 }, recipe: { families: 0, declared: 0, distinct: 0 } };
    for (const [key, e] of entries) {
      families++;
      const receipt = ledger.families?.[key];
      if (receipt && receipt.digest === fingerprint(key)) {
        proven++;
        declared += receipt.variants;
        distinct += receipt.distinct;
        evals += receipt.evals;
        const k = kinds[e.raw.stages ? "recipe" : "plain"];
        k.families++;
        k.declared += receipt.variants;
        k.distinct += receipt.distinct;
      } else unproven++;
    }
    const per = coverage();
    const covered = [...per.values()].filter((c) => c.own + c.linked > 0).length;
    return { families, proven, unproven, declared, distinct, evals, kinds, fields: taxonomy.counts.fields, fieldsCovered: covered, files: files.length, ledgerAt: ledger.at ?? null };
  }
  return { dir, files, entries, latest, links, ledger, broken, family, variant, search, cards, coverage, stats, index, fingerprint };
}

// Validate and run every family in one file. Used before anything enters the catalog.
// `replaces`: the catalog file this one is meant to take the place of (its families may share ids with it).
// `cacheDir`: where an author's repeated checks keep the proofs of families that have not changed since the
// last check. It only saves the author's time; nothing enters the catalog on the strength of a cached proof.
export function checkFile(path, { rules = null, others = null, ms = 60000, replaces = null, cacheDir = null } = {}) {
  const problems = [],
    receipts = [];
  let data;
  try {
    data = readJson(path);
  } catch (e) {
    return { file: path, problems: ["not readable as JSON: " + e.message], receipts };
  }
  if (!object(data) || data.schema !== 1 || !Array.isArray(data.families) || !data.families.length)
    return { file: path, problems: ['expected {"schema":1,"families":[...]} with at least one family'], receipts };
  const shared = sharedAspects(),
    aspects = new Map(shared),
    taxonomy = fields();
  for (const a of data.aspects ?? []) {
    try {
      const A = resolveAspect(a);
      if (shared.has(A.id)) throw Error("aspect " + A.id + " is a shared aspect; use it, or choose another id");
      if (aspects.has(A.id)) throw Error("aspect " + A.id + " is defined twice");
      const bad = proveAspect(A);
      if (bad.length) problems.push(...bad);
      else aspects.set(A.id, A);
    } catch (e) {
      problems.push(e.message);
    }
  }
  let aspectPrint = null;
  const seen = new Set(),
    here = new Map(),
    inFile = new Map(data.families.filter((f) => object(f)).map((f) => [f.id + "@" + f.version, f])),
    resolving = new Map();
  // A stage may be a family of this same file or one already in the catalog.
  const lookup = (key) => {
    if (resolving.has(key)) return resolving.get(key);
    const raw = inFile.get(key);
    if (!raw) return others?.family(key) ?? null;
    resolving.set(key, null);
    let F = null;
    try {
      F = resolveFamily(raw, { aspects, fields: taxonomy.byId, family: lookup });
    } catch {}
    resolving.set(key, F);
    return F;
  };
  const rawOf = (key) => inFile.get(key) ?? others?.entries.get(key)?.raw ?? null;
  for (const raw of data.families) {
    const label = "family " + (raw?.id ?? "?");
    try {
      const key = raw?.id + "@" + raw?.version;
      if (seen.has(key)) throw Error(label + ": defined twice in this file");
      seen.add(key);
      if (reservedIds().has(raw?.id)) throw Error(label + ": this id is a built-in module; choose another id");
      const other = others?.entries.get(key);
      if (other && other.file !== resolve(path) && other.file !== replaces) throw Error(label + ": already exists in the catalog (" + relative(others.dir, other.file) + "); do not redefine it, link it or pick a different part");
      for (const check of rules?.family ?? []) check(raw);
      const F = resolveFamily(raw, { aspects, fields: taxonomy.byId, family: lookup });
      const parts = Object.values(raw.stages ?? {}).map((st) => rawOf(st?.part));
      const print = digest(parts.length ? [raw, ...parts] : raw);
      const kept = cacheDir ? join(cacheDir, digest([PROOF_VERSION, print, (aspectPrint ??= digest([...aspects.values()].map((a) => [a.id, a.options])))]) + ".json") : null;
      let receipt = kept && existsSync(kept) ? readJson(kept) : null;
      if (!receipt) {
        receipt = prove(F, { ms });
        if (kept) {
          mkdirSync(cacheDir, { recursive: true });
          writeFileSync(kept, JSON.stringify(receipt));
        }
      }
      receipt.digest = print;
      receipt.stages = F.stages.length;
      receipt.file = path;
      receipts.push(receipt);
      here.set(raw.id, raw);
      problems.push(...receipt.problems);
    } catch (e) {
      problems.push(e.message);
    }
  }
  for (const l of data.links ?? []) {
    if (!object(l) || typeof l.family !== "string" || !Array.isArray(l.fields) || !l.fields.length) problems.push('links: each is {"family":id,"fields":[field ids]}');
    else {
      if (!here.has(l.family) && !others?.latest.has(l.family)) problems.push("links: unknown family " + l.family);
      for (const f of l.fields) if (!taxonomy.byId.has(f)) problems.push("links: unknown field " + f);
    }
  }
  for (const check of rules?.file ?? []) problems.push(...check(data, receipts));
  const ok = receipts.filter((r) => !r.problems.length);
  return {
    file: path,
    problems,
    receipts,
    totals: {
      families: data.families.length,
      accepted: problems.length ? 0 : ok.length,
      variants: ok.reduce((n, r) => n + r.variants, 0),
      distinct: ok.reduce((n, r) => n + (r.distinct ?? 0), 0),
      evals: ok.reduce((n, r) => n + r.evals, 0),
    },
  };
}
