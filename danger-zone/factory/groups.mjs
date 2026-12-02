import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { catalog, fields } from "../../lib/modules/catalog.js";
import { LIMITS, signature } from "../../lib/modules/families.js";
import { DOMAIN_SLUGS } from "./areas.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const kuron = join(dirname(dirname(here)), "bin", "kuron.js");

function tag(id) {
  const m = /^(\d+)\.(\d+)$/.exec(id);
  return DOMAIN_SLUGS[Number(m[1])] + m[2];
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

export function groupPackets() {
  const kernels = [];
  const k = readJson(join(here, "kernels.json"));
  for (const a of k?.areas ?? []) {
    kernels.push({
      id: "k-" + a.id,
      kind: "field",
      group: "kernel",
      namespaces: ["k." + a.prefix + "."],
      title: a.title,
      scope: a.scope,
      plugins: a.plugins,
      fields: a.fields,
      perField: 1,
      minFamilies: 12,
      minAverageParts: 60,
      minFieldsPerFamily: 3,
      minDomainsPerFamily: 2,
      pluginAxes: 1,
      meanings: true,
      file: "kernels/" + a.id + ".json",
    });
  }
  const flows = [];
  const x = readJson(join(here, "xflows.json"));
  for (const p of x?.pairs ?? []) {
    flows.push({
      id: "x-" + p.a + "-" + p.b,
      kind: "recipe",
      group: "xflow",
      namespaces: ["x." + tag(p.a) + "-" + tag(p.b) + "."],
      a: p.a,
      b: p.b,
      theme: p.theme,
      fields: [...p.fieldsA, ...p.fieldsB],
      sides: [p.fieldsA, p.fieldsB],
      perField: 1,
      minFamilies: 6,
      minAverageParts: 5000,
      meanings: true,
      file: "xflows/" + p.a + "-" + p.b + ".json",
    });
  }
  return [...kernels, ...flows];
}

function subdomainTitle(id) {
  for (const d of fields().tree.domains) {
    for (const s of d.subdomains) {
      if (s.id === id) return d.title + " › " + s.title;
    }
  }
  return id;
}

export function groupBrief(packet, problems, text, { known }) {
  const template = readFileSync(join(here, "briefs", packet.group + ".md"), "utf8");
  const c = catalog();
  const prefix = packet.namespaces.map((p) => "`" + p + "`").join(" or ");
  const example = packet.namespaces[0] + "name";
  const limit = LIMITS.variants;

  const fieldLines = packet.fields.map((id) => {
    const f = fields().byId.get(id);
    let mark = "";
    if (packet.group === "xflow") {
      const idx = packet.sides.findIndex((side) => side.includes(id));
      mark = idx === 0 ? "- [A] `" : "- [B] `";
      return mark + id + "` " + f.name + " — " + f.topics.join(" / ");
    }
    return "- `" + id + "` " + f.name + " — " + f.topics.join(" / ");
  });

  const values = {
    id: packet.id,
    title: packet.title ?? "",
    scope: packet.scope ?? "",
    plugins: packet.plugins ?? "",
    theme: packet.theme ?? "",
    minFamilies: packet.minFamilies,
    minAverageParts: packet.minAverageParts,
    limit,
    prefix,
    example,
    fields: fieldLines.join("\n"),
  };

  if (packet.group === "kernel") {
    const knownList = known(packet);
    const lines = knownList.map((F) => {
      let line = "- `" + F.id + "` — " + F.en;
      if (F.axes && F.axes.length) line += " {" + F.axes.map((a) => a.name).join(", ") + "}";
      return line;
    });
    values.existing = lines.length ? lines.join("\n") : "(none)";
  } else {
    values.sideA = subdomainTitle(packet.a);
    values.sideB = subdomainTitle(packet.b);
    values.lookup = text
      ? "Kuron runs the checker on your reply."
      : "Run it with a long timeout (at least 10 minutes) and check after every two or three recipes rather than after each edit. To read one family in full: `node " + kuron + " modules family <id>`. To see one concrete part's source and answers: `node " + kuron + " modules show '<id{axis=option}@version>'`. To look for others: `node " + kuron + " modules search \\\"<words>\\\"`.";

    const sideAFields = new Set(packet.sides[0]);
    const sideBFields = new Set(packet.sides[1]);
    const sideAIds = new Set();
    for (const d of fields().tree.domains) {
      for (const s of d.subdomains) {
        if (s.id === packet.a) for (const f of s.fields ?? []) sideAIds.add(f);
        if (s.id === packet.b) for (const f of s.fields ?? []) sideBFields.add(f);
      }
    }
    // fields of subdomain packet.a: use packet.sides[0] as the authoritative list
    const aSet = new Set(packet.sides[0]);
    const bSet = new Set(packet.sides[1]);

    const seen = new Set();
    const sideA = [];
    const sideB = [];
    const kernels = [];
    const core = [];

    for (const e of c.entries.values()) {
      if (e.raw.stages) continue;
      if (c.latest.get(e.raw.id) !== e.raw.version) continue;
      const id = e.raw.id;
      if (seen.has(id)) continue;
      const rawFields = e.raw.fields ?? [];
      const links = c.links.get(id);
      const onA = rawFields.some((f) => aSet.has(f)) || (links && [...links].some((f) => aSet.has(f)));
      const onB = rawFields.some((f) => bSet.has(f)) || (links && [...links].some((f) => bSet.has(f)));
      if (!onA && !onB) continue;
      const isKernel = id.startsWith("k.");
      if (isKernel) {
        if (kernels.length < 20) kernels.push({ id, version: e.raw.version, onA, onB });
        continue;
      }
      if (onA && onB) {
        if (sideA.length < 40) sideA.push({ id, version: e.raw.version, mark: "[A][B]" });
        seen.add(id);
        continue;
      }
      if (onA) {
        if (sideA.length < 40) sideA.push({ id, version: e.raw.version, mark: "[A]" });
      } else {
        if (sideB.length < 40) sideB.push({ id, version: e.raw.version, mark: "[B]" });
      }
      seen.add(id);
    }

    // theme search for empty-field families
    const themeHits = c.search(packet.theme, { limit: 60 });
    for (const h of themeHits) {
      const F = h.family;
      if (seen.has(F.id)) continue;
      if (F.fields && F.fields.length) continue;
      if (core.length >= 15) break;
      core.push({ id: F.id, version: F.version, mark: "[core]" });
      seen.add(F.id);
    }

    const lines = [];
    for (const item of sideA) {
      const F = c.family(item.id + "@" + item.version);
      lines.push("- " + item.mark + " `" + signature(F) + "` — " + F.en);
    }
    for (const item of sideB) {
      const F = c.family(item.id + "@" + item.version);
      lines.push("- " + item.mark + " `" + signature(F) + "` — " + F.en);
    }
    for (const item of kernels) {
      const F = c.family(item.id + "@" + item.version);
      const mark = item.onA && item.onB ? "[kernel]" : "[kernel]";
      lines.push("- " + mark + " `" + signature(F) + "` — " + F.en);
    }
    for (const item of core) {
      const F = c.family(item.id + "@" + item.version);
      lines.push("- " + item.mark + " `" + signature(F) + "` — " + F.en);
    }
    values.candidates = lines.join("\n");
  }

  let out = template;
  for (const [k, v] of Object.entries(values)) {
    out = out.split("{{" + k + "}}").join(String(v ?? ""));
  }

  if (!text) {
    out += "\nFinish\n- `node " + kuron + " modules check families.json --packet packet.json` must print a line starting with ✓.\n- Then stop. Your final message is one line: how many families the file holds.\n";
  } else {
    out += "\nFinish\n- You cannot run commands. Reply with the complete file as one JSON object, {\"schema\": 1, \"packet\": \"" + packet.id + "\", \"families\": [...]}, and nothing else. Kuron runs the checker on it and, if anything is wrong, sends the problems back with your file.\n";
  }

  if (problems && problems.length) {
    out += "\n## Your earlier attempt\n\n";
    if (text) {
      out += "Your earlier file is shown below. The checker reported the problems below. Keep everything that passes and fix these (the list may be cut short):\n\n";
    } else {
      out += "`families.json` from the earlier attempt is still here. The checker reported the problems below. Keep everything that passes and fix these (the list may be cut short; run the checker for the rest):\n\n";
    }
    out += problems.slice(0, 40).map((p) => "- " + p).join("\n") + "\n";
  }

  return out;
}

import { familyGuide } from "../../lib/modules/guide.js";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync as readFileSyncText, existsSync } from "node:fs";

export function authorText(packet, { model, minutes, problems }, { home, brief }) {
  const work = join(home, "work", packet.id);
  mkdirSync(work, { recursive: true });
  writeFileSync(join(work, "GUIDE.md"), familyGuide({ limits: LIMITS, recipes: packet.kind === "recipe", check: null }));
  writeFileSync(join(work, "packet.json"), JSON.stringify(packet, null, 1));
  writeFileSync(join(work, "TASK.md"), brief(packet, problems, true));
  let prompt = "You have no tools: you cannot read files or run commands, and you do not need to. Everything you need is in this message: first the guide (the task calls it GUIDE.md), then your task (TASK.md). Your whole reply is the complete families.json: one JSON object, with nothing before or after it.\n\n" + readFileSyncText(join(work, "GUIDE.md"), "utf8") + "\n\n" + readFileSyncText(join(work, "TASK.md"), "utf8");
  if (problems && problems.length && existsSync(join(work, "families.json"))) {
    prompt += "\n\nYour earlier file:\n\n```json\n" + readFileSyncText(join(work, "families.json"), "utf8") + "\n```\n";
  }
  const appAgy = join(process.getBuiltinModule("node:os").homedir(), ".gemini", "bin", "agy");
  const agy = process.env.KURON_AGY || (process.getBuiltinModule("node:fs").existsSync(appAgy) ? appAgy : "agy");
  const start = Date.now();
  return new Promise((resolve) => {
    const child = spawn(agy, ["--model", model, "--mode", "plan", "--output-format", "json", "--print-timeout", minutes * 60 + "s", "-p=" + prompt], { cwd: work, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    const timer = setTimeout(() => child.kill("SIGTERM"), minutes * 60000 + 30000);
    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      const stamp = start;
      writeFileSync(join(work, "reply-" + stamp + ".json"), stdout);
      writeFileSync(join(work, "stderr-" + stamp + ".log"), stderr);
      let reply = null;
      try { reply = JSON.parse(stdout); } catch { reply = null; }
      let fileWritten = false;
      if (reply && typeof reply.response === "string") {
        const lines = reply.response.split("\n").filter((l) => !l.startsWith("```"));
        const text = lines.join("\n");
        const first = text.indexOf("{"), last = text.lastIndexOf("}");
        if (first !== -1 && last !== -1 && last > first) {
          try {
            const value = JSON.parse(text.slice(first, last + 1));
            if (value && Array.isArray(value.families)) {
              writeFileSync(join(work, "families.json"), JSON.stringify(value, null, 1));
              fileWritten = true;
            }
          } catch { /* leave families.json as it was */ }
        }
      }
      const u = (reply && reply.usage) || {};
      resolve({
        work,
        code,
        signal,
        usage: {
          input: u.input_tokens ?? 0,
          cached: u.cache_read_tokens ?? 0,
          output: u.output_tokens ?? 0,
          reasoning: u.thinking_tokens ?? 0,
          turns: fileWritten ? (reply.num_turns ?? 1) : 0,
        },
        seconds: Math.round((Date.now() - start) / 1000),
      });
    });
  });
}
