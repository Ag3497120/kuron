// What a stage declares, told in counts and names and never judged: what the person approves when they press "implement"
// (the basis the jobs are written from), what differs between two stands of a stage, and what on it nobody asked for.
import { createHash } from "node:crypto";
import { intentsOf } from "../hands.js";
import { check } from "../provenance.js";

const isPage = (v) => typeof v === "string" && /<\w/.test(v);
// the ways somebody declared; one that the fast mode learned from a press is nobody's rule
const rulesOf = (d) => Object.fromEntries(Object.entries(d.moves || {}).map(([k, m]) => [k, { ...m, ways: (m.ways || []).filter((w) => w.source !== "learned") }]).filter(([, m]) => m.ways.length));
const pagesOf = (d) => Object.fromEntries(Object.entries(d.values || {}).filter(([, v]) => isPage(v)));
const byName = (list) => Object.fromEntries((list || []).map((x, i) => [String(x?.name ?? i), x]));

// The stage as declared, without what presses put on it: pressing about does not change it, a change of the design does.
export const declaredHash = (d) => createHash("sha256").update(JSON.stringify([d.name, d.brief, d.screens, pagesOf(d), rulesOf(d), d.timers, d.checks, d.probes])).digest("hex").slice(0, 16);
export const counts = (d) => ({ screens: (d.screens || []).length, presses: intentsOf(d).length, rules: Object.keys(rulesOf(d)).length, tables: (d.probes || []).length });

// what differs from one stand of a stage (from) to another (to): [{ what, name, how, from?, to? }]
export function between(from, to) {
  const out = [], same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const names = (what, a, b, more = () => ({})) => {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!Object.hasOwn(b, k)) out.push({ what, name: k, how: "gone" });
      else if (!Object.hasOwn(a, k)) out.push({ what, name: k, how: "new" });
      else if (!same(a[k], b[k])) out.push({ what, name: k, how: "changed", ...more(a[k], b[k]) });
    }
  };
  names("screen", byName(from.screens), byName(to.screens));
  names("page", pagesOf(from), pagesOf(to));
  names("rule", rulesOf(from), rulesOf(to));
  names("table", byName(from.probes), byName(to.probes));
  names("rows", from.collections || {}, to.collections || {}, (a, b) => ({ from: a?.length ?? 0, to: b?.length ?? 0 }));
  const plain = (d) => Object.fromEntries(Object.entries(d.values || {}).filter(([, v]) => !isPage(v)));
  names("value", plain(from), plain(to), (a, b) => (["string", "number", "boolean"].includes(typeof a) && ["string", "number", "boolean"].includes(typeof b) ? { from: String(a).slice(0, 60), to: String(b).slice(0, 60) } : {}));
  if (!same(from.brief, to.brief)) out.push({ what: "brief", name: "", how: "changed" });
  if (!same(from.timers || [], to.timers || [])) out.push({ what: "timers", name: "", how: "changed" });
  return out;
}

// What the person may want to see before the stage becomes the basis: what the designer added by itself, what says no
// source, and the presses that no kept table plays. said: all the person said in the conversation.
export function unasked(d, said, hasPart) {
  const { rows } = check(d, said, hasPart), pick = (...states) => rows.filter((r) => states.includes(r.state)).map((r) => ({ what: r.what, where: r.where, why: String(r.from || "").replace(/^added\s*:\s*/i, "").slice(0, 200) }));
  const played = new Set((d.probes || []).flatMap((t) => (t.presses || []).map((p) => String(p.intent).trim())));
  return { added: pick("added"), unsourced: pick("none", "unreadable", "said-not-found", "part-not-found"), untried: intentsOf(d).filter((i) => !played.has(i)) };
}
