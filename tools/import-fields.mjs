#!/usr/bin/env node
// Import the programming-fields taxonomy (Markdown) as data. The catalog's coverage is measured against this tree.
// usage: node tools/import-fields.mjs [docs/fields/programming_fields_taxonomy.md] [lib/modules/fields.json]
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const [src = "docs/fields/programming_fields_taxonomy.md", out = "lib/modules/fields.json"] = process.argv.slice(2);
const text = readFileSync(src, "utf8");

// Split "a、b（c、d）、e" at the top level only, so a nested list stays inside its topic.
function topics(desc) {
  const parts = [];
  let depth = 0,
    cur = "";
  for (const ch of desc) {
    if (ch === "（" || ch === "(") depth++;
    else if (ch === "）" || ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "、" && depth === 0) {
      parts.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts.filter(Boolean);
}

const domains = [],
  declared = new Map();
let domain = null,
  sub = null;
for (const [i, line] of text.split("\n").entries()) {
  let m;
  if ((m = /^\| (\d+) \| (.+?) \| (\d+) \| (\d+) \|$/.exec(line))) declared.set(m[1], { title: m[2], subdomains: +m[3], fields: +m[4] });
  else if ((m = /^## (\d+)\. (.+)$/.exec(line))) domains.push((domain = { id: m[1], title: m[2].trim(), subdomains: [] })), (sub = null);
  else if ((m = /^### (\d+)\.(\d+) (.+)$/.exec(line))) {
    if (!domain || m[1] !== domain.id) throw Error(`line ${i + 1}: subdomain outside its domain`);
    domain.subdomains.push((sub = { id: m[1] + "." + m[2], title: m[3].trim(), fields: [] }));
  } else if (domain && line.startsWith("- ")) {
    m = /^- \*\*(.+)\*\*（(.*)）$/.exec(line);
    if (!m || !sub) throw Error(`line ${i + 1}: unexpected field line: ${line}`);
    sub.fields.push({ id: sub.id + "." + (sub.fields.length + 1), name: m[1].trim(), topics: topics(m[2]) });
  }
}

// The file states its own totals; refuse to write data that disagrees with them.
const problems = [];
if (domains.length !== declared.size) problems.push(`domains ${domains.length} != table ${declared.size}`);
for (const d of domains) {
  const t = declared.get(d.id),
    n = d.subdomains.reduce((a, s) => a + s.fields.length, 0);
  if (!t) problems.push(`domain ${d.id} missing in table`);
  else {
    if (t.title !== d.title) problems.push(`domain ${d.id} title differs`);
    if (t.subdomains !== d.subdomains.length) problems.push(`domain ${d.id}: subdomains ${d.subdomains.length} != ${t.subdomains}`);
    if (t.fields !== n) problems.push(`domain ${d.id}: fields ${n} != ${t.fields}`);
  }
  d.subdomains.forEach((s, k) => {
    if (s.id !== d.id + "." + (k + 1)) problems.push(`subdomain numbering at ${s.id}`);
    if (!s.fields.length) problems.push(`empty subdomain ${s.id}`);
  });
}
if (problems.length) throw Error("taxonomy mismatch:\n" + problems.join("\n"));

const subs = domains.flatMap((d) => d.subdomains),
  fields = subs.flatMap((s) => s.fields);
const data = {
  source: { file: src.split("/").pop(), sha256: createHash("sha256").update(text).digest("hex") },
  counts: {
    domains: domains.length,
    subdomains: subs.length,
    fields: fields.length,
    topics: fields.reduce((a, f) => a + f.topics.length, 0),
  },
  domains,
};
writeFileSync(out, JSON.stringify(data, null, 1) + "\n");
console.log(JSON.stringify(data.counts), "→", out);
