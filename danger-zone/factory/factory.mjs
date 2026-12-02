#!/usr/bin/env node
// The factory: many authors (Codex sessions) write family files in parallel, each in its own folder outside
// this repository. A file enters the catalog only after this process has run every concrete part of it.
//   node danger-zone/factory/factory.mjs packets
//   node danger-zone/factory/factory.mjs run [--only core|field] [--match REGEX] [--limit N] [--jobs N]
//                                      [--model NAME] [--effort low|medium|high] [--credit-cap N] [--attempts N]
//   node danger-zone/factory/factory.mjs status | probe
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync, openSync, closeSync, copyFileSync, appendFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { catalog, catalogDir, checkFile, fields, familyFileText } from "../../lib/modules/catalog.js";
import { packetRules, recordReceipts } from "../../lib/modules/verify.js";
import { LIMITS, signature as signatureLine } from "../../lib/modules/families.js";
import { save } from "../../lib/build/store.js";
import { guide } from "./guide.mjs";
import { AREAS, DOMAIN_SLUGS } from "./areas.mjs";
import * as groups from "./groups.mjs";

const HOME = process.env.KURON_FACTORY_DIR || join(homedir(), ".kuron", "factory");
const APP_CODEX = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex";
const CODEX = process.env.KURON_CODEX || (existsSync(APP_CODEX) ? APP_CODEX : "codex");
const OFF = ["hooks", "plugins", "apps", "browser_use", "browser_use_external", "computer_use", "image_generation", "multi_agent", "goals"];
const statePath = join(HOME, "state.json");
const args = process.argv.slice(2),
  cmd = args.shift();
const flag = (name, fallback) => {
  const i = args.indexOf("--" + name);
  return i < 0 ? fallback : args[i + 1];
};
const log = (line) => {
  const text = new Date().toISOString().slice(11, 19) + " " + line;
  console.log(text);
  appendFileSync(join(HOME, "factory.log"), text + "\n");
};
const readState = () => (existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : { packets: {}, probes: [] });

function packets() {
  const list = AREAS.map(([id, spaces, scope]) => ({
    id: "core-" + id,
    kind: "core",
    namespaces: spaces.map((s) => s + "."),
    scope,
    minFamilies: 12,
    minAverageParts: 30,
    meanings: true,
    file: "core/" + id + ".json",
  }));
  const recipes = [];
  for (const d of fields().tree.domains)
    for (const s of d.subdomains) {
      const n = Math.ceil(s.fields.length / 4),
        size = Math.ceil(s.fields.length / n);
      for (let k = 0; k < n; k++) {
        const part = s.fields.slice(k * size, (k + 1) * size);
        if (!part.length) continue;
        const tag = s.id + (n > 1 ? "-" + "abcdefgh"[k] : "");
        list.push({
          id: "f-" + tag,
          kind: "field",
          namespaces: [DOMAIN_SLUGS[d.id] + "."],
          domain: d.id,
          subdomain: s.id,
          fields: part.map((f) => f.id),
          perField: 4,
          minFamilies: part.length * 4,
          minAverageParts: 40,
          meanings: true,
          file: "fields/" + d.id.padStart(2, "0") + "/" + tag + ".json",
        });
        // The second pass over the same fields: flows that combine the families of the first pass.
        recipes.push({
          id: "r-" + tag,
          kind: "recipe",
          after: "f-" + tag,
          namespaces: [DOMAIN_SLUGS[d.id] + ".flow."],
          domain: d.id,
          subdomain: s.id,
          fields: part.map((f) => f.id),
          perField: 2,
          minFamilies: part.length * 2,
          minAverageParts: 5000,
          round: k,
          meanings: true,
          file: "recipes/" + d.id.padStart(2, "0") + "/" + tag + ".json",
        });
      }
    }
  // Recipes go round the subdomains: the first group of fields of every subdomain before anyone's second, so
  // that a run that stops early still leaves every subdomain with flows of its own.
  recipes.sort((a, b) => a.round - b.round);
  return [...list, ...recipes, ...groups.groupPackets()];
}

function known(packet) {
  const c = catalog();
  let query = packet.scope ?? "";
  for (const id of packet.fields ?? []) {
    const f = fields().byId.get(id);
    query += " " + f.name + " " + f.topics.join(" ");
  }
  const hits = c.search(query, { limit: 90 }).map((h) => h.family);
  const same = [...c.entries.values()].filter((e) => packet.namespaces.some((p) => e.raw.id.startsWith(p))).map((e) => c.family(e.raw.id + "@" + e.raw.version));
  const seen = new Set();
  return [...same, ...hits].filter((F) => !seen.has(F.id) && seen.add(F.id)).slice(0, 160);
}

function brief(packet, problems, text) {
  if (packet.group) return groups.groupBrief(packet, problems, text, { known });
  const lines = [];
  const prefix = packet.namespaces.map((p) => "`" + p + "`").join(" or ");
  const kuron = join(dirname(dirname(catalogDir)), "..", "bin", "kuron.js");
  if (packet.kind === "recipe") {
    const d = fields().tree.domains.find((x) => x.id === packet.domain),
      s = d.subdomains.find((x) => x.id === packet.subdomain),
      c = catalog();
    const own = [...c.entries.values()].filter((e) => !e.raw.stages && (e.raw.fields ?? []).some((f) => packet.fields.includes(f))).map((e) => c.family(e.raw.id + "@" + e.raw.version));
    const linked = [...c.links].filter(([, set]) => packet.fields.some((f) => set.has(f))).map(([id]) => c.family(id + "@" + c.latest.get(id))).filter(Boolean);
    let query = "";
    for (const id of packet.fields) query += " " + fields().byId.get(id).name + " " + fields().byId.get(id).topics.join(" ");
    const near = c.search(query, { limit: 60 }).map((h) => h.family).filter((F) => !F.stages.length && !F.fields.length);
    const seen = new Set();
    const candidates = [...own, ...linked, ...near].filter((F) => !seen.has(F.id) && seen.add(F.id)).slice(0, 70);
    lines.push(
      "# Task: recipes for " + d.title + " › " + s.title,
      "",
      "Read `GUIDE.md` in this directory first. It defines the file format, recipes, the shared aspects and the checker.",
      "",
      "Write `families.json` (packet `" + packet.id + "`): **recipes** — families built from existing families — for these fields of programming:",
      "",
      ...packet.fields.map((id) => {
        const f = fields().byId.get(id);
        return "- `" + id + "` " + f.name + " — " + f.topics.join(" / ");
      }),
      "",
      "Requirements",
      "- At least " + packet.perField + " recipes for **each** field above, each naming its field id(s) in `fields`. Every family in this file is a recipe with at least two stages.",
      "- Ids start with " + prefix + ", e.g. `" + packet.namespaces[0] + "name`.",
      "- A recipe is a flow that practitioners of the field actually build: several of the parts below in the order practice uses them, with the glue between them in the body (what is passed on, what happens when a stage yields nothing, how results are combined). Give it realistic parameters and a result a caller would want.",
      "- Take over the stage decisions that still change the final result, and add axes for the decisions of the glue itself.",
      "- Depth: across the file, recipes must average at least " + packet.minAverageParts + " concrete parts that the checker can tell apart (the limit is " + LIMITS.variants + " per recipe). That comes from taking over every stage decision that still matters at the end of the flow, with cases that expose each of them — not from padding. Use `only` or `fix` where a recipe would exceed the limit.",
      "- The checker runs every combination, so checking this file can take a few minutes. Run it with a long timeout (at least 10 minutes) and check after every two or three recipes rather than after each edit.",
      "- Stages must be chosen from the families below (exact `id@version`). To read one in full: `node " + kuron + " modules family <id>`. To see one concrete part's source and answers: `node " + kuron + " modules show '<id{axis=option}@version>'`. To look for others: `node " + kuron + " modules search \"<words>\"`.",
      "",
      "Families you can build from — `id@version(params)->result {axis:option|option; ...}`:",
      "",
      ...candidates.map((F) => "- `" + signatureLine(F) + "` — " + F.en),
      "",
      "Finish",
      "- `node " + kuron + " modules check families.json --packet packet.json` must print a line starting with ✓.",
      "- Then stop. Your final message is one line: how many recipes the file holds.",
    );
    if (problems?.length)
      lines.push("", "## Your earlier attempt", "", "`families.json` from the earlier attempt is still here. The checker reported the problems below. Keep everything that passes and fix these (the list may be cut short; run the checker for the rest):", "", ...problems.slice(0, 40).map((p) => "- " + p));
    return lines.join("\n") + "\n";
  }
  if (packet.kind === "core") {
    lines.push(
      "# Task: core part families — " + packet.id,
      "",
      "Read `GUIDE.md` in this directory first. It defines the file format, the shared aspects and the checker.",
      "",
      "Write `families.json` (packet `" + packet.id + "`): the general vocabulary for this area, which every field of programming reuses.",
      "",
      "**Scope**: " + packet.scope + ".",
      "",
      "Requirements",
      "- At least " + packet.minFamilies + " families; more is welcome while each one is a genuinely different building block from the scope.",
      "- Ids start with " + prefix + ". `fields` stays `[]` for core families.",
      "- Prefer the most widely reused building blocks, each with its real decision points exposed as axes.",
      "- Depth: across the file, families must average at least " + packet.minAverageParts + " concrete parts that the checker can tell apart.",
    );
  } else {
    const d = fields().tree.domains.find((x) => x.id === packet.domain),
      s = d.subdomains.find((x) => x.id === packet.subdomain);
    lines.push(
      "# Task: part families for " + d.title + " › " + s.title,
      "",
      "Read `GUIDE.md` in this directory first. It defines the file format, the shared aspects and the checker.",
      "",
      "Write `families.json` (packet `" + packet.id + "`) for these fields of programming:",
      "",
      ...packet.fields.map((id) => {
        const f = fields().byId.get(id);
        return "- `" + id + "` " + f.name + " — " + f.topics.join(" / ");
      }),
      "",
      "Requirements",
      "- At least " + packet.perField + " families for **each** field above, every family naming its field id(s) in `fields`. Together they should cover what the field's description lists. More than " + packet.perField + " is welcome when the field has more distinct building blocks.",
      "- Ids start with " + prefix + " then a short topic word, e.g. `" + packet.namespaces[0] + "topic.name`.",
      "- Write the building blocks an implementer in this field reuses: computations, decisions, state transitions, validations, protocol or scheduling steps, layout or signal math, data-structure operations — as pure functions over JSON values, specific to this field's real practice (its terms, its edge cases, its standard formulas).",
      "- Not UI mock-ups, not thin wrappers, not \"call the API\" stubs, not toy versions with the hard part removed. Where the real thing needs hardware, a network, a GPU or a large model, write the decision logic or numeric core around it (the retry schedule, the buffer arithmetic, the scoring rule, the state machine, the unit conversion, the scheduler's pick) with realistic parameters.",
      "- Each family should still be general enough that a neighbouring field could reuse it.",
      "- Depth: across the file, families must average at least " + packet.minAverageParts + " concrete parts that the checker can tell apart. That comes from exposing the decisions practitioners of this field actually argue about, not from padding.",
    );
  }
  const existing = known(packet);
  if (existing.length)
    lines.push(
      "",
      "Families that already exist — do not write these again. If one is directly useful to a field of yours, add a link to it instead:",
      "",
      ...existing.map((F) => "- `" + F.id + "` — " + F.en + (F.axes.length ? " {" + F.axes.map((a) => a.name).join(", ") + "}" : "")),
    );
  lines.push(
    "",
    "Finish",
    "- `node " + kuron + " modules check families.json --packet packet.json` must print a line starting with ✓.",
    "- Then stop. Your final message is one line: how many families the file holds.",
  );
  if (problems?.length)
    lines.push(
      "",
      "## Your earlier attempt",
      "",
      "`families.json` from the earlier attempt is still here. The checker reported the problems below. Keep everything that passes and fix these (the list may be cut short; run the checker for the rest):",
      "",
      ...problems.slice(0, 40).map((p) => "- " + p),
    );
  return lines.join("\n") + "\n";
}

// A tiny real request, only to read the account's limits and credit balance from the session it leaves.
function probe() {
  const dir = join(HOME, "probe");
  mkdirSync(dir, { recursive: true });
  const r = spawnSync(CODEX, ["exec", "-m", "gpt-6-luna", "-c", 'model_reasoning_effort="low"', "-c", "notify=[]", ...OFF.flatMap((f) => ["--disable", f]), "-s", "read-only", "--skip-git-repo-check", "--json", "-C", dir, "Reply with the single word OK."], { input: "", encoding: "utf8", timeout: 120000 });
  const id = /"thread_id":"([0-9a-f-]+)"/.exec(r.stdout || "")?.[1];
  if (!id) return { error: (r.stderr || r.stdout || "no reply").slice(-300) };
  let limits = null;
  const now = new Date();
  for (const day of [now, new Date(now - 86400000)]) {
    const folder = join(homedir(), ".codex", "sessions", String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, "0"), String(day.getDate()).padStart(2, "0"));
    if (!existsSync(folder)) continue;
    for (const name of readdirSync(folder).filter((n) => n.includes(id)))
      for (const line of readFileSync(join(folder, name), "utf8").split("\n")) {
        if (!line.includes('"rate_limits"')) continue;
        try {
          limits = JSON.parse(line).payload.rate_limits ?? limits;
        } catch {}
      }
  }
  spawnSync(CODEX, ["delete", "--force", id], { input: "", encoding: "utf8", timeout: 30000 });
  if (!limits) return { error: "no limits in the session record" };
  return { at: new Date().toISOString(), balance: Number(limits.credits?.balance), primary: limits.primary?.used_percent, secondary: limits.secondary?.used_percent, plan: limits.plan_type };
}

function usageOf(eventsFile) {
  const total = { input: 0, cached: 0, output: 0, reasoning: 0, turns: 0 };
  if (!existsSync(eventsFile)) return total;
  for (const line of readFileSync(eventsFile, "utf8").split("\n")) {
    if (!line.includes('"turn.completed"')) continue;
    try {
      const u = JSON.parse(line).usage;
      total.input += u.input_tokens ?? 0;
      total.cached += u.cached_input_tokens ?? 0;
      total.output += u.output_tokens ?? 0;
      total.reasoning += u.reasoning_output_tokens ?? 0;
      total.turns++;
    } catch {}
  }
  return total;
}

function author(packet, { model, effort, minutes, problems }) {
  if (flag("author", "codex") === "agy") return groups.authorText(packet, { model, minutes, problems }, { home: HOME, brief });
  const work = join(HOME, "work", packet.id);
  mkdirSync(work, { recursive: true });
  writeFileSync(join(work, "GUIDE.md"), guide({ limits: LIMITS, recipes: packet.kind === "recipe" }));
  writeFileSync(join(work, "packet.json"), JSON.stringify(packet, null, 1));
  writeFileSync(join(work, "TASK.md"), brief(packet, problems));
  const stamp = Date.now();
  const events = join(work, "events-" + stamp + ".jsonl");
  const fds = [openSync(join(work, "TASK.md"), "r"), openSync(events, "w"), openSync(join(work, "stderr-" + stamp + ".log"), "w")];
  const child = spawn(CODEX, ["exec", "-m", model, "-c", 'model_reasoning_effort="' + effort + '"', "-c", "notify=[]", ...OFF.flatMap((f) => ["--disable", f]), "-s", "workspace-write", "--skip-git-repo-check", "--ephemeral", "--json", "-C", work, "-"], { stdio: fds });
  return new Promise((resolve) => {
    const timer = setTimeout(() => child.kill("SIGTERM"), minutes * 60000);
    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      fds.forEach(closeSync);
      resolve({ work, code, signal, usage: usageOf(events), seconds: Math.round((Date.now() - stamp) / 1000) });
    });
  });
}

// The only door into the catalog. Every concrete part of the file is run here, in a process of its own so
// that several files can be proved at once; the copy into the catalog and the ledger entry happen in this
// process, one file at a time.
function proveInChild(packet, file, dest) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "prove-file", file, JSON.stringify(packet), dest], { stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("exit", (code) => {
      try {
        resolve(JSON.parse(out));
      } catch {
        resolve({ problems: ["the proof process ended without a result (exit " + code + ")"], receipts: [] });
      }
    });
  });
}
async function accept(packet, work) {
  const file = join(work, "families.json");
  if (!existsSync(file)) return { problems: ["no families.json was written"] };
  const dest = join(catalogDir, packet.file);
  const before = readFileSync(file, "utf8");
  const r = await proveInChild(packet, file, dest);
  if (r.problems.length) return { problems: r.problems };
  // Other files may have entered the catalog while this one was being proved: ids must still be free.
  const now = catalog();
  const data = JSON.parse(before);
  for (const f of data.families) {
    const other = now.entries.get(f.id + "@" + f.version);
    if (other && other.file !== dest) return { problems: ["family " + f.id + ": already exists in the catalog (" + other.file.slice(now.dir.length) + "); pick a different part or id"] };
  }
  if (readFileSync(file, "utf8") !== before) return { problems: ["the file changed while it was being checked"] };
  mkdirSync(dirname(dest), { recursive: true });
  save(dest, familyFileText({ ...data, packet: packet.id }));
  recordReceipts(catalogDir, r.receipts.map((x) => ({ ...x, file: dest })));
  return { problems: [], totals: r.totals };
}

async function run() {
  mkdirSync(HOME, { recursive: true });
  const state = readState();
  const all = packets();
  save(join(HOME, "packets.json"), all);
  const only = flag("only", null),
    match = flag("match", null),
    limit = +flag("limit", 1e9),
    jobs = +flag("jobs", 4),
    model = flag("model", "gpt-6.2-sol"),
    effort = flag("effort", "medium"),
    cap = +flag("credit-cap", 0),
    attempts = +flag("attempts", 2),
    minutes = +flag("timeout-min", 40),
    every = +flag("probe-every", 12),
    perSession = +flag("per-session", 15);
  const queue = all
    .filter((p) => (only ? p.kind === only : p.kind !== "recipe") && (!match || new RegExp(match).test(p.id)))
    .filter((p) => !p.after || state.packets[p.after]?.status === "accepted")
    .filter((p) => state.packets[p.id]?.status !== "accepted" && (state.packets[p.id]?.attempts ?? 0) < attempts + (state.packets[p.id]?.extra ?? 0))
    .slice(0, limit);
  const first = probe();
  state.probes.push(first);
  save(statePath, state);
  log("start: " + queue.length + " packets, " + jobs + " at a time, " + model + " " + effort + (first.error ? " | probe failed: " + first.error : " | credits " + first.balance + ", 5h window " + first.primary + "%, week " + first.secondary + "%"));
  let stop = null,
    finished = 0,
    infra = 0,
    probing = false;
  const spent = () => (first.balance != null && state.probes.at(-1)?.balance != null ? first.balance - state.probes.at(-1).balance : 0);
  // The cap is a budget, not a tripwire: a session is started only if the credits already spent, the sessions
  // still running and this one fit under it. The balance is read only now and then, so what was spent since
  // the last reading is estimated at the going rate per session (never below --per-session).
  let sessions = 0,
    inFlight = 0,
    sessionsAtProbe = 0,
    spentAtProbe = 0,
    rate = perSession;
  const budgetAllows = () => {
    if (!cap) return true;
    const projected = spentAtProbe + (sessions - sessionsAtProbe + inFlight + 1) * rate;
    if (projected <= cap) return true;
    stop ??= "budget of " + cap + " credits: spent about " + (spentAtProbe + (sessions - sessionsAtProbe) * rate).toFixed(0) + ", " + inFlight + " session(s) still running at about " + rate.toFixed(1) + " each";
    return false;
  };
  async function worker() {
    for (;;) {
      if (stop) return;
      const packet = queue.shift();
      if (!packet) return;
      const record = (state.packets[packet.id] ??= { attempts: 0, usage: [] });
      // A file left in the work folder (an interrupted session, or a file seeded for revision) is checked before
      // a new session is paid for: it may already pass, and if not, its problems become the next brief.
      const left = join(HOME, "work", packet.id, "families.json");
      if (existsSync(left) && !record.problems) {
        const verdict = await accept(packet, join(HOME, "work", packet.id));
        if (!verdict.problems.length) {
          record.status = "accepted";
          record.totals = verdict.totals;
          save(statePath, state);
          log("✓ " + packet.id + "  (file already there) " + verdict.totals.families + " families, " + verdict.totals.variants + " parts, " + verdict.totals.distinct + " apart");
          finished++;
          continue;
        }
        record.problems = verdict.problems.slice(0, 60);
      }
      let refused = false;
      for (;;) {
        if (stop || !budgetAllows()) {
          refused = true;
          break;
        }
        record.attempts++;
        record.status = "running";
        record.model = model + " " + effort;
        save(statePath, state);
        inFlight++;
        const result = await author(packet, { model, effort, minutes, problems: record.problems });
        inFlight--;
        sessions++;
        record.usage.push({ ...result.usage, seconds: result.seconds, model: model + " " + effort });
        const verdict = result.usage.turns === 0 && !existsSync(join(result.work, "families.json")) ? { problems: ["the session produced nothing (exit " + result.code + ")"], infra: true } : await accept(packet, result.work);
        if (!verdict.problems.length) {
          record.status = "accepted";
          record.totals = verdict.totals;
          delete record.problems;
          infra = 0;
          log("✓ " + packet.id + "  " + verdict.totals.families + " families, " + verdict.totals.variants + " parts, " + verdict.totals.distinct + " apart  (" + result.seconds + "s, out " + result.usage.output + " tok)");
        } else {
          record.status = "failed";
          record.problems = verdict.problems.slice(0, 60);
          if (verdict.infra) infra++;
          log("✗ " + packet.id + " attempt " + record.attempts + ": " + verdict.problems.length + " problem(s) — " + verdict.problems[0].slice(0, 160));
        }
        save(statePath, state);
        if (infra >= 4) stop = "four sessions in a row produced nothing; the account may be limited";
        if (record.status === "accepted" || record.attempts >= attempts || stop) break;
      }
      if (refused) {
        // Not started for lack of budget: leave the packet as it was, so a later run picks it up.
        if (record.status === "running") record.status = "pending";
        save(statePath, state);
        return;
      }
      finished++;
      if (finished % every === 0 && !probing) {
        probing = true;
        const p = probe();
        probing = false;
        if (!p.error) {
          state.probes.push(p);
          save(statePath, state);
          const now = spent();
          // Averaged over the whole run, so that the cost of sessions still running does not swing it. Sessions run
          // inside the plan's own window cost nothing, which is why it never goes below --per-session.
          if (sessions >= 12) rate = Math.max(perSession, now / sessions);
          spentAtProbe = now;
          sessionsAtProbe = sessions;
          // The measured average and the rate the budget plans with are different numbers; print both.
          log("credits " + p.balance + " (spent " + now.toFixed(1) + " in this run, " + sessions + " sessions, measured " + (sessions ? now / sessions : 0).toFixed(1) + " per session, budget plans with " + rate.toFixed(1) + "), 5h window " + p.primary + "%, week " + p.secondary + "%");
          if (cap && now >= cap) stop ??= "credit cap of " + cap + " reached";
        }
      }
    }
  }
  await Promise.all(Array.from({ length: jobs }, worker));
  const last = probe();
  if (!last.error) state.probes.push(last);
  save(statePath, state);
  log("end" + (stop ? " (stopped: " + stop + ")" : "") + (last.error ? "" : " | credits " + last.balance + ", spent " + spent().toFixed(1) + ", 5h window " + last.primary + "%, week " + last.secondary + "%"));
  status();
  if (stop) process.exitCode = 3;
}

function status() {
  const state = readState(),
    all = packets();
  const by = { accepted: 0, failed: 0, running: 0, pending: 0 };
  let out = 0,
    input = 0,
    seconds = 0;
  for (const p of all) {
    const r = state.packets[p.id];
    by[r?.status ?? "pending"]++;
    for (const u of r?.usage ?? []) (out += u.output), (input += u.input), (seconds += u.seconds);
  }
  console.log(JSON.stringify({ packets: all.length, ...by, outputTokens: out, inputTokens: input, authorSeconds: seconds, lastProbe: state.probes.at(-1) ?? null, catalog: catalog().stats() }, null, 1));
}

mkdirSync(HOME, { recursive: true });
if (cmd === "prove-file") {
  const [file, packet, dest] = args;
  const r = checkFile(file, { rules: packetRules(JSON.parse(packet)), others: catalog(), ms: 600000, replaces: dest });
  process.stdout.write(JSON.stringify({ problems: r.problems, receipts: r.receipts, totals: r.totals }));
} else if (cmd === "packets") {
  const list = packets();
  save(join(HOME, "packets.json"), list);
  console.log(list.length + " packets (" + ["core", "field", "recipe"].map((k) => list.filter((p) => p.kind === k).length + " " + k).join(", ") + ") → " + join(HOME, "packets.json"));
} else if (cmd === "brief") {
  const p = packets().find((x) => x.id === args[0]);
  console.log(guide({ limits: LIMITS, recipes: p.kind === "recipe" }) + "\n\n=====\n\n" + brief(p));
} else if (cmd === "run") await run();
else if (cmd === "status") status();
else if (cmd === "probe") console.log(JSON.stringify(probe()));
else console.log("factory.mjs packets | run [--only core|field] [--match REGEX] [--limit N] [--jobs N] [--model NAME] [--effort E] [--credit-cap N] | status | probe");
