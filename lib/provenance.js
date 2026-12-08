// Where each thing on the stage came from (2026-12-08). The designer gives a source with what it makes:
//   said: <the person's own words, quoted as they wrote them>   a quote is looked up in what the person said
//   part: <a catalog family id>                                 looked up in the catalog
//   added: <why>                                                the designer's own addition, openly marked
// Kuron only checks the shape and looks quotes up; it never judges whether a source fits what it is attached to.
// What carries meaning and has no source is listed, so neither the person nor the designer takes an invention for
// something that was asked.
const norm = (s) => String(s || "").toLowerCase().normalize("NFKC").replace(/[\s「」『』"'“”‘’、。,.!！?？:：;；()（）]+/g, "");
const MEANING = /data-intent|data-live-|data-drop-intent|data-download/;

// every place a source can sit, with what is there
export function sites(data) {
  const out = [];
  for (const s of data.screens || []) {
    const walk = (parts, where) => (parts || []).forEach((p, i) => {
      if (!p || typeof p !== "object") return;
      const what = [p.kind, p.label || p.text || p.intent || p.name || p.collection || ""].filter(Boolean).join(" ").slice(0, 80);
      if (!["divider", "page", "stage", "drawing"].includes(p.kind)) out.push({ where: `screen "${s.name}" part ${where}${i + 1}`, what, from: p.from || null });
      if (Array.isArray(p.row)) walk(p.row, `${where}${i + 1}.`);
    });
    walk(s.parts, "");
  }
  for (const [name, v] of Object.entries(data.values || {})) {
    if (typeof v === "string" && /<\w/.test(v)) {
      // the elements of a page that do something: touched, sensed, dropped on, saved; and the headings
      for (const m of v.matchAll(/<(\w+)([^>]*)>([^<]{0,60})/g)) {
        const [, tag, attrs, inner] = m;
        if (!MEANING.test(attrs) && !/^h[1-3]$/i.test(tag)) continue;
        const from = /data-from\s*=\s*"([^"]*)"|data-from\s*=\s*'([^']*)'/.exec(attrs);
        const intent = /data-intent\s*=\s*"([^"]*)"/.exec(attrs);
        out.push({ where: `page "${name}" <${tag}>`, what: (intent ? intent[1] : inner.trim()).slice(0, 80), from: from ? from[1] ?? from[2] : null });
      }
    } else if (v && typeof v === "object" && Array.isArray(v.bodies)) {
      v.bodies.forEach((b, i) => out.push({ where: `stage "${name}" body ${b.id || i + 1}`, what: [b.id, b.text, (b.tags || []).join(",")].filter(Boolean).join(" ").slice(0, 80), from: b.from || null }));
    }
  }
  for (const [i, r] of (data.sources || []).entries()) out.push({ where: `brief rule ${i + 1}`, what: String(r.rule || "").slice(0, 80), from: r.from || null });
  return out;
}

// look every source up: personText is everything the person has said in this conversation; hasPart(id) says
// whether the catalog holds a family
export function check(data, personText, hasPart = () => false) {
  const said = norm(personText);
  const rows = sites(data).map((x) => {
    const f = x.from == null ? "" : String(x.from).trim();
    const m = /^(said|part|added)\s*:\s*([\s\S]*)$/i.exec(f);
    let state;
    if (!f) state = "none";
    else if (!m) state = "unreadable";
    else {
      const kind = m[1].toLowerCase(), body = m[2].trim();
      if (kind === "said") state = body && said.includes(norm(body)) ? "said" : "said-not-found";
      else if (kind === "part") state = hasPart(body.split("@")[0].split("{")[0]) ? "part" : "part-not-found";
      else state = body ? "added" : "unreadable";
    }
    return { ...x, state };
  });
  const count = {};
  for (const r of rows) count[r.state] = (count[r.state] || 0) + 1;
  return { count, rows };
}

export function report({ count, rows }) {
  const total = rows.length;
  if (!total) return "Nothing on the stage carries meaning yet.";
  const lines = [`${total} things carry meaning: ${Object.entries(count).map(([k, v]) => `${v} ${k}`).join(", ")}.`];
  const show = (state, head) => {
    const r = rows.filter((x) => x.state === state);
    if (r.length) lines.push(head, ...r.slice(0, 30).map((x) => `- ${x.where}: ${x.what}${x.from ? ` (from "${x.from}")` : ""}`));
  };
  show("said-not-found", "Quoted, but the person never said it (quote their words exactly, or mark it added: with why):");
  show("part-not-found", "Not a catalog family:");
  show("unreadable", "A source in another form (use said:, part: or added:):");
  show("none", "No source:");
  return lines.join("\n");
}
