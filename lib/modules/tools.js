// The catalog as tools. A design model looks parts up, tries a combination and reads what it will produce,
// without writing code; an implementing model hands in what it built and is told where it differs. Both
// sides only ever talk to Kuron. The same functions back the CLI and the MCP server.
import { appendFileSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { catalog, fields, checkFile, sharedAspects, familyFileText } from "./catalog.js";
import { library, libraryDir, valueOf, install } from "./library.js";
import { parseRef, choiceFor, variantRef, signature } from "./families.js";
import { compare } from "./proof.js";
import { recordReceipts } from "./verify.js";
import { serveMcp } from "../mcp.js";
import { digest } from "../build/contract.js";
import { save } from "../build/store.js";

const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
// The bundled catalog plus the families registered in one library folder.
const parts = (dir = libraryDir()) => catalog({ user: join(dir, "families") });

export function fieldsText(query = "") {
  const { tree, byId, counts } = fields(),
    per = parts().coverage(),
    q = query.trim();
  const n = (ids) => ids.reduce((a, id) => a + per.get(id).own + per.get(id).linked, 0);
  if (!q)
    return [
      counts.domains + " domains · " + counts.subdomains + " subdomains · " + counts.fields + " fields. Ask for one by its number.",
      ...tree.domains.map((d) => d.id + ". " + d.title + "  [" + n(d.subdomains.flatMap((s) => s.fields.map((f) => f.id))) + " families]"),
    ].join("\n");
  const domain = tree.domains.find((d) => d.id === q);
  if (domain) return [domain.id + ". " + domain.title, ...domain.subdomains.map((s) => "  " + s.id + " " + s.title + "  [" + n(s.fields.map((f) => f.id)) + " families]")].join("\n");
  const sub = tree.domains.flatMap((d) => d.subdomains).find((s) => s.id === q);
  if (sub) return [sub.id + " " + sub.title, ...sub.fields.map((f) => "  " + f.id + " " + f.name + "  [" + n([f.id]) + "]")].join("\n");
  const one = byId.get(q);
  if (one) {
    const hits = parts().search("", { field: one.id, limit: 200 });
    return [one.id + " " + one.name, "  " + one.domainTitle + " › " + one.subdomainTitle, "  topics: " + one.topics.join(" / "), ...hits.map((h) => "  " + signature(h.family) + " — " + h.family.title)].join("\n");
  }
  const words = q.toLowerCase().split(/\s+/);
  const found = [...byId.values()].filter((f) => words.every((w) => (f.name + " " + f.topics.join(" ") + " " + f.subdomainTitle).toLowerCase().includes(w)));
  return found.length ? found.slice(0, 40).map((f) => f.id + " " + f.name + "  [" + n([f.id]) + "]").join("\n") : "No field matches: " + q;
}

export function searchText(query, { field = null, limit = 20 } = {}) {
  const hits = parts().search(query, { field, limit });
  if (!hits.length) return "No family matches. Try other words, a field number (kuron modules fields), or register a new family.";
  return hits.map((h) => signature(h.family) + " — " + h.family.title + ": " + clip(h.family.summary, 90)).join("\n");
}

function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
function familyOf(ref, dir) {
  const c = parts(dir);
  const bare = /^[a-z][a-z0-9.-]*$/.test(ref) ? ref + "@" + (c.latest.get(ref) ?? 0) : ref;
  const p = parseRef(bare);
  if (!p) throw Error("Write a family as id or id@version, a concrete part as id{axis=option,...}@version");
  const F = c.family(p.id + "@" + p.version);
  if (!F) {
    // A wrong name is usually a near miss: offer the ids closest in spelling.
    const near = [...c.latest]
      .map(([id, version]) => ({ ref: id + "@" + version, d: editDistance(id, p.id) }))
      .sort((a, b) => a.d - b.d || (a.ref < b.ref ? -1 : 1))
      .slice(0, 5)
      .map((x) => x.ref);
    throw Error("No family " + p.id + "@" + p.version + (near.length ? ". Close ones: " + near.join(", ") : ""));
  }
  return { F, p, concrete: bare.includes("{") || !F.axes.length, catalog: c };
}

export function describe(ref, dir) {
  const { F, p, concrete, catalog } = familyOf(ref, dir);
  const receipt = catalog.verifiedReceipt(F.id + "@" + F.version);
  const base = {
    family: F.id + "@" + F.version,
    title: F.title,
    en: F.en,
    summary: F.summary,
    fields: [...new Set([...F.fields, ...(catalog.links.get(F.id) ?? [])])],
    params: F.params.map((x) => x.name + ":" + x.type),
    inputs: F.inputs,
    returns: F.returnsType,
    gives: F.gives,
    axes: F.axes.map((a) => ({ name: a.name, title: a.title, options: Object.fromEntries(a.options.map((o) => [o.name, o.is || "(" + clip(typeof o.frag === "string" ? o.frag : JSON.stringify(o.frag), 60) + ")"])) })),
    concreteParts: F.variants,
    toldApart: receipt?.distinct ?? null,
    laws: F.laws,
  };
  if (!concrete) return { ...base, examples: F.anchors.slice(0, 4).map((a) => ({ part: variantRef(F, a.choice), args: a.args, expected: a.expected })) };
  const m = catalog.variant(variantRef(F, choiceFor(F, p.opt)));
  return { ...base, part: m.id + "@" + m.version, source: m.body, expected: m.tests };
}
export function describeText(ref) {
  const d = describe(ref);
  const lines = [
    d.family + "  " + d.title + " / " + d.en,
    d.summary,
    "call: [" + JSON.stringify(d.part ?? d.family.replace("@", "{…}@")) + ", " + d.params.map((x) => x.split(":")[0]).join(", ") + "]   (" + d.params.join(", ") + ") -> " + d.returns,
    ...Object.entries(d.inputs).map(([k, v]) => "  " + k + ": " + v),
    ...(d.gives ? ["gives: " + d.gives] : []),
    ...d.axes.map((a) => "axis " + a.name + " — " + a.title + ": " + Object.entries(a.options).map(([k, v]) => k + " = " + v).join(" | ")),
    "concrete parts: " + d.concreteParts + (d.toldApart != null ? " (" + d.toldApart + " told apart by running them)" : " (not yet in the ledger)"),
    "laws: " + d.laws.join(" ; "),
  ];
  if (d.fields.length) lines.push("fields: " + d.fields.map((id) => id + " " + (fields().byId.get(id)?.name ?? "")).join(" · "));
  if (d.source) lines.push("source:\n" + d.source, "expected:", ...d.expected.map((t) => "  " + JSON.stringify(t.args) + " → " + JSON.stringify(t.expected)));
  else lines.push("examples:", ...d.examples.map((e) => "  " + e.part + " " + JSON.stringify(e.args) + " → " + JSON.stringify(e.expected)));
  return lines.join("\n");
}

export function statsText() {
  const s = parts().stats(),
    f = fields().counts;
  return [
    "families (general parts with decision points): " + s.families + "  · proven by the ledger: " + s.proven + (s.unproven ? "  · not yet run: " + s.unproven : ""),
    "concrete parts run (every combination of options): " + s.declared,
    "concrete parts told apart by behaviour: " + s.distinct,
    "  plain families: " + s.kinds.plain.families + " → " + s.kinds.plain.distinct + " told apart (of " + s.kinds.plain.declared + ")",
    "  recipes (flows built from other families): " + s.kinds.recipe.families + " → " + s.kinds.recipe.distinct + " told apart (of " + s.kinds.recipe.declared + ")",
    "evaluations behind those numbers: " + s.evals,
    "fields with at least one family: " + s.fieldsCovered + " / " + f.fields + "  (" + f.domains + " domains, " + f.subdomains + " subdomains)",
    "ledger written: " + (s.ledgerAt ?? "never — run kuron modules verify"),
  ].join("\n");
}

// An implementation built elsewhere is compared with what the part itself answers. Every hand-in is kept.
export function submit(ref, body, { by = "unknown", dir = libraryDir() } = {}) {
  const { F, p } = familyOf(ref, dir);
  const result = compare(F, choiceFor(F, p.opt), body);
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, "submissions.jsonl"), JSON.stringify({ at: new Date().toISOString(), by, part: result.part, matched: result.matched, compared: result.compared, differences: result.differences, bytes: Buffer.byteLength(String(body)) }) + "\n");
  return result;
}

// New parts from any author. Nothing is registered unless the whole batch runs clean.
export async function register({ modules = null, families = null, aspects = null }, { dir = libraryDir() } = {}) {
  const added = [];
  if (families?.length) {
    const data = { schema: 1, ...(aspects?.length ? { aspects } : {}), families };
    const tmp = join(tmpdir(), "kuron-family-" + randomUUID() + ".json");
    writeFileSync(tmp, JSON.stringify(data));
    try {
      const c = parts(dir);
      for (const f of families) {
        const prior = c.latest.get(f?.id) ?? 0;
        if (f?.version !== prior + 1) throw Error("family " + f?.id + ": the next version is " + (prior + 1) + " (older versions stay available)");
      }
      const r = checkFile(tmp, { others: c });
      if (r.problems.length) throw Error(r.problems.slice(0, 12).join("\n"));
      const target = join(dir, "families");
      mkdirSync(target, { recursive: true });
      const file = join(target, digest(data).slice(0, 16) + ".json");
      save(file, familyFileText(data));
      recordReceipts(target, r.receipts.map((x) => ({ ...x, file })));
      added.push(...r.receipts.map((x) => x.id + "@" + x.version + " (" + x.variants + " concrete parts, " + x.distinct + " told apart)"));
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  if (modules?.length) added.push(...(await install(modules, dir)));
  if (!added.length) throw Error("Nothing to register: pass families (with axes and worked examples) or modules (expressions over existing parts)");
  return added;
}

const text = (o) => ({ content: [{ type: "text", text: typeof o === "string" ? o : JSON.stringify(o) }] });
export const TOOLS = [
  {
    name: "parts_fields",
    description: "The map of programming fields (37 domains, 165 subdomains, 1305 fields) and how many part families cover each. Give nothing for the domains, a number like 2, 2.4 or 2.4.1 to go down, or words to find a field.",
    input: { type: "object", properties: { query: { type: "string" } } },
    run: (a) => text(fieldsText(a.query ?? "")),
  },
  {
    name: "parts_search",
    description: "Find part families by words (any language), optionally inside a field number. Put the request's own words and the field's names for the mechanism together in one query: either alone misses the right family about one time in three. Each line is id@version(params)->result {axis:option|option; ...} — title. A concrete part is written id{axis=option,...}@version; axes left out take their first option.",
    input: { type: "object", properties: { query: { type: "string" }, field: { type: "string", description: "a field number or prefix, e.g. 2.4" }, limit: { type: "number" } }, required: ["query"] },
    run: (a) => text(searchText(a.query, { field: a.field ?? null, limit: Math.min(60, a.limit ?? 20) })),
  },
  {
    name: "parts_describe",
    description: "A family (id or id@version): parameters, every axis with what each option means, laws, worked examples. Or one concrete part (id{axis=option,...}@version): the source it is expected to become and its expected answers.",
    input: { type: "object", properties: { ref: { type: "string" } }, required: ["ref"] },
    run: (a) => text(describeText(a.ref)),
  },
  {
    name: "parts_try",
    description: 'Run a combination of parts and get its value, without writing code. An expression is a JSON constant, {"literal":any JSON}, or ["part ref", argument, ...] where arguments are expressions.',
    input: { type: "object", properties: { expr: { description: "the expression (JSON)" } }, required: ["expr"] },
    run: async (a) => text({ value: await valueOf(library(), typeof a.expr === "string" && /^\s*[[{"]/.test(a.expr) ? JSON.parse(a.expr) : a.expr) }),
  },
  {
    name: "parts_submit",
    description: "Hand in an implementation of one concrete part: a JS expression or function body using the part's parameter names. For a recipe, its stages are already in scope as functions under their stage names (with this part's decisions applied), so only the flow needs writing. Kuron runs it on the part's inputs and answers matched, or the inputs where it differs with the expected and actual values.",
    input: { type: "object", properties: { ref: { type: "string" }, body: { type: "string" }, by: { type: "string", description: "who is handing it in (model name)" } }, required: ["ref", "body"] },
    run: (a) => text(submit(a.ref, a.body, { by: a.by ?? "mcp" })),
  },
  {
    name: "parts_register",
    description: "Register new parts. families: full family definitions (axes, body, anchors, cases, laws; the next version of an existing id keeps the old one usable). modules: expressions over existing parts {id,params,expr,tests}. The whole batch is run first; nothing is registered if anything fails.",
    input: { type: "object", properties: { families: { type: "array", items: { type: "object" } }, aspects: { type: "array", items: { type: "object" } }, modules: { type: "array", items: { type: "object" } } } },
    run: async (a) => text({ registered: await register(a) }),
  },
  {
    name: "parts_extend",
    description:
      "Add one option to an axis of a verified family, when no part does exactly what is needed but the nearest family lacks only that choice. Give family (id or id@version, the latest), axis, option (a new kebab-case name), meaning (one sentence) and 2 to 4 examples {opt:{axis:option,...}, args:[...], expected:value}: pick inputs where the new option answers differently from the existing ones, and vary the other axes. The local model writes only the new option (or the branch for it); Kuron runs every concrete part, checks that no existing option changed, and registers the next version of the family (older versions stay usable). You get a short result, not code; when it fails, the problems, so you can refine the meaning or the examples, or give fragment yourself.",
    input: {
      type: "object",
      properties: {
        family: { type: "string" },
        axis: { type: "string" },
        option: { type: "string" },
        meaning: { type: "string" },
        examples: { type: "array", items: { type: "object" } },
        fragment: { type: "string", description: "optional: the option's JS fragment, when you already know it" },
      },
      required: ["family", "axis", "option", "meaning", "examples"],
    },
    run: async (a) => text(await (await import("./extend.js")).extendFamily(a)),
  },
  {
    name: "parts_aspects",
    description: "The shared option sets (rounding, empty-list answer, out-of-range index, …) that families reuse as axes, with what each option means.",
    input: { type: "object", properties: {} },
    run: () => text([...sharedAspects().values()].map((A) => A.id + " " + A.sig + " — " + A.title + ": " + A.options.map((o) => o.name).join(" | ")).join("\n")),
  },
  { name: "parts_stats", description: "How many families and concrete parts the ledger proves, and how many fields are covered.", input: { type: "object", properties: {} }, run: () => text(statsText()) },
];
// The delegate tools ride on the same server, so one MCP entry gives a cloud model both the parts and the local worker.
const { DELEGATE_TOOLS, recover } = await import("../delegate.js");
TOOLS.push(...DELEGATE_TOOLS);
export async function callTool(name, args) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { content: [{ type: "text", text: "unknown tool " + name }], isError: true };
  try {
    return await tool.run(args ?? {});
  } catch (e) {
    return { content: [{ type: "text", text: String(e.message || e) }], isError: true };
  }
}
export const serveTools = () => {
  recover();
  const result = serveMcp({ name: "kuron-parts", tools: TOOLS, call: callTool });
  setTimeout(() => { try { searchText("warm up", { limit: 1 }); } catch {} }, 100);
  return result;
};
export const signatureOf = signature;
