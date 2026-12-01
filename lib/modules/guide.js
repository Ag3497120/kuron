// What an author of families is told, whether it is a factory session writing hundreds or the design model
// adding one. It is generated from the live aspect list and from families that already passed, so what it
// shows is what the checker accepts.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LIMITS } from "./families.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => JSON.parse(readFileSync(root + p, "utf8"));

// check: the shell command an author with a terminal runs; null for a model that only returns JSON.
// recipes: also explain families that are built from other families.
export function familyGuide({ check = null, limits = LIMITS, recipes = false } = {}) {
  const aspects = read("lib/modules/aspects.json").aspects;
  const exemplars = [...read("lib/modules/catalog/core/00-exemplars.json").families, ...read("lib/modules/catalog/core/01-recipes.json").families];
  const pick = (id) => JSON.stringify(exemplars.find((f) => f.id === id), null, 1);
  return `# Writing part families for Kuron

You are writing **data**: one JSON file of *families*. No app, no framework, no prose report.

## What a family is, and why it must be exact

Kuron lets a large model design software by *naming parts* instead of writing code. Kuron runs the named parts
to know what the finished code must do, and a small local model's implementation is compared with that. A part
that is vague or wrong makes every later comparison wrong. So:

- A **family** is one general, reusable part (a pure function) with named **axes**: the decisions a real
  specification has to make ("which end is inclusive", "what if the list is empty", "which variant of the
  algorithm"). Choosing one option on every axis gives a **concrete part** with its own source and answers.
- Every concrete part is actually executed by the checker, on every case you give.
- Families are general: no project names, no hard-coded business constants. Sizes, limits, rates, names of
  record properties and so on arrive as parameters.

## The file

\`\`\`json
{ "schema": 1, "packet": "<packet id>", "families": [ ... ], "links": [ ... ], "aspects": [ ... ] }
\`\`\`
\`links\` and \`aspects\` are optional.

## A family

| key | meaning |
|---|---|
| \`id\` | lowercase dotted name, 2–4 segments, e.g. \`billing.proration\`. Must start with the prefix your packet names. |
| \`version\` | \`1\` |
| \`title\` | short **Japanese** name |
| \`en\` | short English name |
| \`summary\` | one **Japanese** sentence: what it computes and which decisions it leaves open |
| \`keywords\` | up to 12 search words (English and Japanese) |
| \`fields\` | the field ids this family belongs to (your packet says which are allowed) |
| \`params\` | \`"name:type"\` strings, camelCase names |
| \`inputs\` | \`{"paramName": "Japanese: what this argument is — unit, range, what it stands for"}\`, one entry per parameter |
| \`returns\` | the result type |
| \`gives\` | one or two **Japanese** sentences: what the result is, what null or an error value means, and what a reader could not guess from the words alone — the exact strings it may hold (state or label names), the order of a list, whether positions count from 0 or 1, the sign of a difference |
| \`axes\` | the decision points (see below). Most families have 4–7. |
| \`body\` | the reference implementation: one JS expression, or a list of statement lines that \`return\` |
| \`anchors\` | worked examples with the expected value |
| \`cases\` | argument lists the checker runs on every concrete part |
| \`laws\` | boolean JS expressions true for every concrete part on every case |
| \`tolerance\` | optional, 0…1e-6, relative tolerance for comparing numbers (default 1e-9) |

**Types**: \`number\` \`integer\` \`boolean\` \`text\` \`null\` \`any\` · \`list<T>\` · \`record<T>\` (any keys, values T) ·
\`{key:T,optional?:T}\` (extra keys allowed) · \`T?\` (T or null) · \`A|B\`. Arguments in anchors and cases, and every
result, are checked against these.

**Axes**. Each axis is \`{"name","title","options"}\` or \`{"name","title","use"}\`:
- \`name\`: camelCase, used in the body as a hole \`\${name}\`. \`title\`: Japanese, the question this axis answers.
- own options: \`"options": {"kebab-name": {"js": "JS fragment", "is": "Japanese: what this choice does"}, ...}\`.
  Every option carries its meaning in \`is\`: someone who sees only the words (never the code) must be able to
  implement the choice correctly, so name the exact strings, order, counting base (0 or 1) and signs it produces.
  A fragment is plain JS text pasted into the hole before compiling. It may use the parameters and any local
  name the body defined earlier. If one option must fill several holes, give named fragments:
  \`{"js": {"add": "...", "at": "..."}}\` and write \`\${name.add}\`, \`\${name.at}\` in the body.
- shared options: \`"use": "<aspect id>"\` takes a ready-made, already tested option set (table below); these
  fragments are **functions**, so the body calls them: \`\${round}(x)\`. \`"only": [...]\` keeps some of its options.
- The first option of an axis is its default.
- An axis must be a decision that changes behaviour. The checker rejects an axis if two of its options never
  give different answers on your cases, and rejects a family if fewer than half of all combinations can be told
  apart. Do **not** pad: no axis that only re-wraps the output, no option nobody would specify.
- Expose **every** real decision, not just the first three that come to mind. Walk through the life of a call:
  how each input can be missing, empty, malformed, out of range or ambiguous; which definition, convention or
  algorithm variant applies (fields differ on exactly this); how ties, duplicates and ordering are resolved; how
  the result is rounded, bounded and represented; how a failure is reported. Each one a careful specification
  would have to state is an axis. Two implementers who agree on the name of the part but disagree on one of
  these produce different software — that disagreement is what an axis records.
- Most families end up with 4–7 axes and between 100 and 5,000 concrete parts; the limit is ${limits.variants}.
  A part with truly fewer decisions is fine — do not invent them.

**Body**. Pure and deterministic: no randomness, no current time, no I/O, no template literals (backticks), no
\`this\`, no locale functions, no mutation of arguments. Time is passed in as numbers (milliseconds), randomness
as explicit numbers or seeds. Anything stateful is a pure step: \`(state, input…) -> {state, …}\`. The result must
be JSON (no \`undefined\`, \`NaN\`, \`Infinity\`) and the body must never throw — failure is a value (null, a
default, or \`{error:"code"}\`), chosen by an axis where that is a real decision. Keep it readable, 3–30 lines.

**Anchors**: \`{"opt": {axis: option}, "args": [...], "expected": value}\`. Axes left out of \`opt\` take their
first option. Work the expected value out **from the meaning of the part, by hand**, before running anything;
an anchor copied from program output proves nothing. At least ${limits.minAnchors}; every option of every axis
must appear in at least one anchor.

**Cases**: ${limits.minCases}–${limits.cases} argument lists (no expected values; the checker records the
answers). Include the edge inputs your axes are about, so that every option visibly changes something.

**Laws**: at least one invariant, written as a JS expression over \`out\` (the result), \`opt\` (axis name →
option name), the parameters by name, \`args\`, and \`self\` (the concrete part itself, callable — for symmetry
or idempotence laws such as \`self(b, a) === out\`). A law must hold for every concrete part on every case
and anchor. Prefer laws that would catch a wrong body.

## Shared aspects (use them when the decision fits; the fragments are functions)

| id | call | options |
|---|---|---|
${aspects.map((a) => `| \`${a.id}\` | \`${a.sig}\` — ${a.title} | ${Object.keys(a.options).join(" · ")} |`).join("\n")}

If your packet needs an option set that several of *your* families share, define it under \`"aspects"\` in the
same shape as these (\`id\`, \`title\`, \`sig\`, \`options\`, and \`tests\` with at least one test per option:
\`{"option","args","expected"}\` or \`{"option","js":"expression using F","expected"}\`), with an id of its own.

## Links

If a family that already exists (your task lists them) is directly useful in one of your fields, do not
rewrite it. Add \`{"family": "<its id>", "fields": ["<your field id>"]}\` under \`links\`.

${
  recipes
    ? `## Recipes: families built from other families

A recipe is a family whose body calls other families (its **stages**) and passes their decisions on as its own
axes. It records a typical *flow* of a field: several parts in the order practice uses them, with the glue
between them. It is written like any family, plus:

\`\`\`json
"stages": { "totals": { "part": "agg.group@1", "fix": { "nulls": "skip" } }, "pager": { "part": "list.page@1" } }
\`\`\`

- A stage names a plain family as \`id@version\` (not another recipe). In the body, \`\${totals}\` **is that part as a
  function**: call it with the family's parameters in their order — \`\${totals}(rows, key, value)\`.
- An axis \`{"name": "agg", "from": "totals.agg"}\` takes over that stage's axis: same options, same meaning.
  \`"only": [...]\` keeps some of the options; \`title\` is optional. Such an axis has no hole of its own in the
  body: it acts through the stage call.
- A stage axis that you neither take over nor \`fix\` runs with its first option.
- A recipe also has axes of its own (\`options\` or \`use\`) for the decisions of the glue: what to do when a
  stage yields nothing or fails, which result wins, how results are combined, what is skipped.
- Everything else is unchanged: params, returns, anchors (every option of every axis, taken-over ones included,
  appears in at least one anchor), cases, laws. Work each anchor out by hand through the whole flow.
- Take over the stage decisions that still matter at the end of the flow. Every combination is run; if a
  taken-over option cannot change the recipe's result on any case, the recipe is refused — add a case that
  shows the difference, or fix that axis instead of taking it over.
- A recipe usually has 2–4 stages, 5–9 axes and 200–${limits.variants} concrete parts. Every stage must do real
  work in the flow; a recipe that merely forwards one stage is not a recipe.

A complete recipe that passes the checker:

\`\`\`json
${pick("flow.paged-totals")}
\`\`\`

`
    : ""
}## Two complete families that pass the checker

\`\`\`json
${pick("list.page")}
\`\`\`

\`\`\`json
${pick("rate.token-bucket")}
\`\`\`

${
  check
    ? "## Checking your work\n\nWrite the file as `families.json` in the current directory and run:\n\n```sh\n" + check + "\n```\n\n" +
      "It prints every problem in words (an anchor that disagrees, a law that fails, options that cannot be told\napart, a type that does not fit). When an anchor disagrees, decide which is wrong — the body or your worked\nvalue — and fix that one. Repeat until the line starts with ✓. Work in batches: write a few families, check,\nthen continue, so problems stay small. Do not read or change anything outside the current directory.\n"
    : "## How it is checked\n\nKuron runs every concrete part before anything is registered. If an anchor disagrees, a law fails, two options\ncannot be told apart or a type does not fit, the whole batch is refused and you are told why.\n"
}`;
}
