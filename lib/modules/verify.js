// Checking new family files, and running the whole catalog into a ledger. The ledger is the only source of
// the numbers Kuron reports: a family counts once its recorded digest matches the file and every concrete
// part of it has been run.
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { relative, join, dirname, resolve as resolvePath } from "node:path";
import { availableParallelism } from "node:os";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { catalog, catalogDir, checkFile, fields } from "./catalog.js";
import { save } from "../build/store.js";

// A packet says what one author was asked to deliver. Its limits are checked here, not left to trust.
export function packetRules(packet) {
  const allowed = new Set(packet.fields ?? []),
    prefixes = packet.namespaces ?? [];
  return {
    family: [
      (raw) => {
        const label = "family " + raw?.id;
        if (prefixes.length && !prefixes.some((p) => String(raw?.id).startsWith(p)))
          throw Error(label + ": ids in this packet start with " + prefixes.join(" or "));
        if (packet.kind === "core" && (raw.fields ?? []).length) throw Error(label + ": a core family leaves fields empty; field packets link to it");
        if (packet.meanings) {
          // An implementer who is given only words must be able to build the part: every argument, the result
          // and every option of the family's own axes say what they mean. All gaps are named at once.
          const missing = [];
          for (const p of raw.params ?? []) {
            const name = String(p).split(":")[0];
            if (typeof raw.inputs?.[name] !== "string" || !raw.inputs[name].trim()) missing.push("inputs." + name);
          }
          if (typeof raw.gives !== "string" || !raw.gives.trim()) missing.push("gives");
          for (const a of raw.axes ?? [])
            for (const [name, value] of Object.entries(a.options ?? {}))
              if (!(value && typeof value === "object" && typeof value.is === "string" && value.is.trim())) missing.push("is of option " + a.name + "=" + name);
          if (missing.length)
            throw Error(
              label + ": meanings are missing — " + missing.join(", ") +
                '. Add "inputs": {param: "what the argument is (unit, range)"}, "gives": "what the result is", and write each own option as {"js": "...", "is": "what this choice does"} — all in Japanese.',
            );
        }
        if (packet.kind === "recipe" && Object.keys(raw.stages ?? {}).length < 2) throw Error(label + ": a recipe in this packet is built from at least two stages");
        if (packet.kind !== "recipe" && raw.stages) throw Error(label + ": this packet asks for plain families, not recipes");
        if (packet.kind === "field" || packet.kind === "recipe") {
          if (!(raw.fields ?? []).length) throw Error(label + ": fields must name at least one field of this packet");
          for (const f of raw.fields) if (!allowed.has(f)) throw Error(label + ": field " + f + " is outside this packet (" + [...allowed].join(", ") + ")");
        }
        if (packet.minFieldsPerFamily) {
          const n = (raw.fields ?? []).length;
          const d = new Set((raw.fields ?? []).map((f) => String(f).split(".")[0])).size;
          if (n < packet.minFieldsPerFamily || d < (packet.minDomainsPerFamily ?? 1))
            throw Error(label + ": a kernel names at least " + packet.minFieldsPerFamily + " fields from at least " + (packet.minDomainsPerFamily ?? 1) + " domains (the first number of a field id); it names " + n + " from " + d + " domains");
        }
        if (packet.sides) {
          for (const side of packet.sides) {
            if (!(raw.fields ?? []).some((f) => side.includes(f)))
              throw Error(label + ": a flow here names at least one field of each side: " + packet.sides.map((s) => s.join(", ")).join(" | "));
          }
        }
      },
    ],
    file: [
      (data, receipts) => {
        const problems = [];
        if (data.families.length < (packet.minFamilies ?? 1)) problems.push("this packet needs at least " + packet.minFamilies + " families; the file has " + data.families.length);
        // Depth: on average a family here must leave this many concrete parts that the cases can tell apart.
        const clean = receipts.filter((r) => !r.problems.length);
        if (packet.minAverageParts && clean.length === data.families.length) {
          const average = clean.reduce((n, r) => n + (r.distinct ?? 0), 0) / clean.length;
          if (average < packet.minAverageParts)
            problems.push(
              "the families here average " + Math.round(average) + " concrete parts told apart; this packet needs an average of at least " + packet.minAverageParts +
                ". Shallowest: " + [...clean].sort((a, b) => a.distinct - b.distinct).slice(0, 6).map((r) => r.id + " (" + r.distinct + ")").join(", ") +
                ". Add the real decisions these parts still leave open (see the guide on axes), with cases that expose them.",
            );
        }
        if (packet.kind === "field" || packet.kind === "recipe") {
          for (const f of allowed) {
            const own = data.families.filter((x) => (x.fields ?? []).includes(f)).length;
            const linked = (data.links ?? []).filter((l) => (l.fields ?? []).includes(f)).length;
            if (own < (packet.perField ?? 1)) problems.push("field " + f + " (" + fields().byId.get(f)?.name + ") has " + own + " families of its own; it needs at least " + packet.perField + (linked ? " (links do not count toward this)" : ""));
          }
          for (const l of data.links ?? []) for (const f of l.fields ?? []) if (!allowed.has(f)) problems.push("links: field " + f + " is outside this packet");
        }
        if (packet.pluginAxes) {
          for (const fam of data.families) {
            const id = fam.id;
            const body = fam.body;
            const bodyText = typeof body === "string" ? body : Array.isArray(body) ? body.join("\n") : "";
            let count = 0;
            for (const axis of fam.axes ?? []) {
              const opts = axis.options;
              const isPlugIn =
                (opts && typeof opts === "object" && Object.keys(opts).length > 0 &&
                  Object.values(opts).every((o) => o && typeof o === "object" && typeof o.js === "string" && o.js.includes("=>")) &&
                  bodyText.includes("${" + axis.name + "}(")) ||
                (typeof axis.use === "string" && (data.aspects ?? []).some((a) => a.id === axis.use));
              if (isPlugIn) count++;
            }
            if (count < packet.pluginAxes)
              problems.push(
                "family " + id + ": a kernel needs at least " + packet.pluginAxes + " plug-in axis: an axis whose every option is a small function with the same parameters, wrapped in parentheses ({\"js\": \"((a, b) => ...)\", \"is\": \"...\"}), called in the body as ${axis}(...), or a \"use\" of an aspect defined in this file under \"aspects\"",
              );
          }
        }
        return problems;
      },
    ],
  };
}

// For authors: say everything that is wrong, in words that tell how to fix it.
export function checkFiles(paths, { packet = null, log = console.log } = {}) {
  const others = catalog();
  const ticket = packet ? JSON.parse(readFileSync(packet, "utf8")) : null;
  const rules = ticket ? packetRules(ticket) : null;
  const replaces = ticket?.file ? join(catalogDir, ticket.file) : null;
  let ok = true;
  for (const path of paths) {
    // One check per folder at a time: a check started again (after an edit, or because the caller stopped
    // waiting) replaces the one still running, instead of piling up beside it.
    const proofs = join(dirname(resolvePath(path)), ".proofs");
    mkdirSync(proofs, { recursive: true });
    const lock = join(proofs, "check.pid");
    if (existsSync(lock)) {
      const old = Number(readFileSync(lock, "utf8"));
      if (old && old !== process.pid) {
        try {
          process.kill(old, "SIGKILL");
        } catch {}
      }
    }
    writeFileSync(lock, String(process.pid));
    const r = checkFile(path, { rules, others, replaces, ms: 300000, cacheDir: proofs });
    if (r.problems.length) {
      ok = false;
      log("✗ " + path + " — " + r.problems.length + " problem(s)");
      for (const p of r.problems.slice(0, 60)) log("  - " + p);
      if (r.problems.length > 60) log("  … and " + (r.problems.length - 60) + " more");
    } else {
      log("✓ " + path + " — " + r.totals.families + " families, " + r.totals.variants + " concrete parts run, " + r.totals.distinct + " told apart, " + r.totals.evals + " evaluations");
    }
    if (r.receipts.length && process.env.KURON_CHECK_DETAIL)
      for (const x of r.receipts) log("    " + x.id + "@" + x.version + "  parts " + x.variants + "  apart " + (x.distinct ?? "-") + "  " + x.ms + " ms");
  }
  return ok;
}

const entry = (dir, r) => ({
  file: relative(dir, r.file),
  digest: r.digest,
  variants: r.variants,
  distinct: r.distinct,
  evals: r.evals,
  laws: r.lawChecks,
  anchors: r.anchors,
  cases: r.cases,
  golden: r.golden,
  ...(r.stages ? { stages: r.stages } : {}),
});

// Run every family of every catalog file in parallel processes and write the ledger next to the files.
export async function verifyAll({ jobs = Math.max(1, Math.min(8, availableParallelism() - 2)), dir = catalogDir, log = (s) => process.stderr.write(s + "\n") } = {}) {
  const c = catalog({ dir });
  const files = c.files.filter((f) => f.startsWith(dir));
  const started = Date.now();
  const queue = [...files],
    receipts = [],
    failures = [];
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.min(jobs, files.length) || 1 }, () => {
      const child = fork(fileURLToPath(import.meta.url), ["--verify-worker"], { stdio: ["ignore", "inherit", "inherit", "ipc"] });
      return new Promise((resolve, reject) => {
        const next = () => {
          const file = queue.shift();
          if (!file) return child.send({ end: true });
          child.send({ file });
        };
        child.on("message", (m) => {
          done++;
          receipts.push(...m.receipts.filter((r) => !r.problems.length));
          for (const p of m.problems) failures.push(relative(dir, m.file) + ": " + p);
          if (done % 25 === 0 || done === files.length) log("verified " + done + "/" + files.length + " files");
          next();
        });
        child.on("exit", (code) => (code ? reject(Error("verify worker exited with " + code)) : resolve()));
        next();
      });
    }),
  );
  const families = {};
  for (const r of receipts.sort((a, b) => (a.id + "@" + a.version < b.id + "@" + b.version ? -1 : 1))) families[r.id + "@" + r.version] = entry(dir, r);
  const sum = (k) => receipts.reduce((n, r) => n + (r[k] ?? 0), 0);
  const totals = {
    files: files.length,
    families: receipts.length,
    variants: sum("variants"),
    distinct: sum("distinct"),
    evals: sum("evals"),
    laws: sum("lawChecks"),
    anchors: sum("anchors"),
    failed: failures.length,
    seconds: Math.round((Date.now() - started) / 1000),
  };
  mkdirSync(dir, { recursive: true });
  save(join(dir, "ledger.json"), { schema: 1, at: new Date().toISOString(), totals, families });
  if (failures.length) save(join(dir, "..", "catalog-failures.json"), failures);
  return { ...totals, broken: c.broken, failures: failures.slice(0, 40) };
}

// Record freshly accepted families in a ledger without re-running the rest (used when one file is added).
import { openSync, closeSync, unlinkSync, statSync } from "node:fs";

export function recordReceipts(dir, receipts) {
  const path = join(dir, "ledger.json");
  const lockPath = path + ".lock";
  const deadline = Date.now() + 120000;
  let fd = null;
  for (;;) {
    try {
      fd = openSync(lockPath, "wx");
      break;
    } catch (err) {
      if (err && err.code === "EEXIST") {
        try {
          const st = statSync(lockPath);
          if (Date.now() - st.mtimeMs > 120000) {
            unlinkSync(lockPath);
            continue;
          }
        } catch (_) {}
        if (Date.now() >= deadline) throw new Error("Timed out waiting for lock file " + lockPath);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
        continue;
      }
      throw err;
    }
  }
  try {
    const ledger = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : { schema: 1, families: {} };
    for (const r of receipts) ledger.families[r.id + "@" + r.version] = entry(dir, r);
    ledger.at = new Date().toISOString();
    const all = Object.values(ledger.families);
    ledger.totals = { families: all.length, variants: all.reduce((n, r) => n + r.variants, 0), distinct: all.reduce((n, r) => n + r.distinct, 0), evals: all.reduce((n, r) => n + r.evals, 0) };
    mkdirSync(dirname(path), { recursive: true });
    save(path, ledger);
    return ledger.totals;
  } finally {
    closeSync(fd);
    try { unlinkSync(lockPath); } catch (_) {}
  }
}

if (process.argv[2] === "--verify-worker") {
  process.on("message", (m) => {
    if (m.end) return process.exit(0);
    const r = checkFile(m.file, { ms: 900000, others: catalog() });
    process.send({ file: m.file, problems: r.problems, receipts: r.receipts });
  });
}
