#!/usr/bin/env node
// What the checker cannot judge, measured so a person can: how deep the families are, where their axes come
// from, whether their laws say anything, and whether two authors wrote the same part twice.
//   node danger-zone/factory/audit.mjs [--json]
import { catalog, fields } from "../../lib/modules/catalog.js";

const c = catalog();
const rows = [];
for (const [key, e] of c.entries) {
  const r = e.raw,
    receipt = c.ledger.families?.[key];
  const axes = r.axes ?? [];
  const names = (r.params ?? []).map((p) => String(p).split(":")[0]);
  // A law that never looks at an argument, an option or the part itself can only restate the result's type.
  const weak = (r.laws ?? []).every((l) => !names.some((n) => new RegExp("\\b" + n + "\\b").test(l)) && !/\bopt\b|\bself\b|\bargs\b/.test(l));
  rows.push({
    key,
    file: e.file.slice(c.dir.length),
    kind: r.stages ? "recipe" : (r.fields ?? []).length ? "field" : "core",
    axes: axes.length,
    shared: axes.filter((a) => a.use).length,
    taken: axes.filter((a) => a.from).length,
    variants: receipt?.variants ?? null,
    distinct: receipt?.distinct ?? null,
    anchors: (r.anchors ?? []).length,
    cases: (r.cases ?? []).length,
    laws: (r.laws ?? []).length,
    weak,
    lines: Array.isArray(r.body) ? r.body.length : 1,
    en: String(r.en ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(),
  });
}
const by = (kind) => rows.filter((r) => r.kind === kind);
const sum = (list, k) => list.reduce((n, r) => n + (r[k] ?? 0), 0);
const median = (list, k) => {
  const v = list.map((r) => r[k] ?? 0).sort((a, b) => a - b);
  return v.length ? v[v.length >> 1] : 0;
};
const titles = new Map();
for (const r of rows) titles.set(r.en, [...(titles.get(r.en) ?? []), r.key]);
const twins = [...titles].filter(([, keys]) => keys.length > 1).map(([en, keys]) => ({ en, keys }));
const per = c.coverage();
const covered = [...per.values()].filter((x) => x.own + x.linked > 0).length;
const report = {
  families: rows.length,
  kinds: Object.fromEntries(["core", "field", "recipe"].map((k) => [k, { families: by(k).length, concreteParts: sum(by(k), "variants"), toldApart: sum(by(k), "distinct"), medianAxes: median(by(k), "axes"), medianToldApart: median(by(k), "distinct"), medianBodyLines: median(by(k), "lines") }])),
  axes: { total: sum(rows, "axes"), fromSharedAspects: sum(rows, "shared"), takenFromStages: sum(rows, "taken") },
  anchors: sum(rows, "anchors"),
  laws: sum(rows, "laws"),
  familiesWithOnlyWeakLaws: rows.filter((r) => r.weak).length,
  sameEnglishTitle: twins.length,
  fieldsCovered: covered + " / " + fields().counts.fields,
  fieldsWithAtLeast4: [...per.values()].filter((x) => x.own >= 4).length,
  shallowest: [...rows].filter((r) => r.distinct != null).sort((a, b) => a.distinct - b.distinct).slice(0, 8).map((r) => r.key + " (" + r.distinct + ")"),
  deepest: [...rows].filter((r) => r.distinct != null).sort((a, b) => b.distinct - a.distinct).slice(0, 8).map((r) => r.key + " (" + r.distinct + ")"),
};
if (process.argv.includes("--json")) console.log(JSON.stringify({ report, twins, weak: rows.filter((r) => r.weak).map((r) => r.key) }, null, 1));
else {
  console.log(JSON.stringify(report, null, 1));
  if (twins.length) console.log("same English title:\n" + twins.slice(0, 20).map((t) => "  " + t.en + ": " + t.keys.join(", ")).join("\n"));
}
