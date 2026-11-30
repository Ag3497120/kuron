import { readFileSync } from "node:fs";
import { library, signatures, install, valueOf } from "./library.js";
import { evolve } from "./planner.js";

const usage = `kuron modules list [filter] | show id@version | register batch.json | evolve "change request" [--base id@version] [--model name]

the catalog (families of parts; a concrete part is family{axis=option,...}@version)
  kuron modules fields [id | words]            the map of programming fields, with how many families cover each
  kuron modules search <words> [--field 2.4] [--limit 20]
  kuron modules family <id[@version]>          parameters, axes and options, worked examples
  kuron modules show '<family{axis=option}@version>'   one concrete part: its source and expected values
  kuron modules try '<JSON expression>'        run a combination of parts, e.g. '["list.page{base=one}@1",{"literal":[1,2,3]},2,2]'
  kuron modules submit '<part ref>' <file.js>  compare an implementation written elsewhere with the part's answers
  kuron modules check <file.json>...           validate and run every concrete part of new family files
  kuron modules verify [--jobs N]              run the whole catalog and write the ledger
  kuron modules stats                          what the ledger proves, and field coverage
  kuron modules evolve-family "request" [--base id@version] [--model name]
  kuron modules practice [--local-model NAME] [--count 10] [--field 2.4] [--words "..."] [--seed 1] [--part '<part ref>' ...]
                                               the local model builds parts from their description; Kuron compares
                                               (a recipe's stages are handed over as working functions; it writes the flow)
  kuron modules practice-record                what the local model has matched so far, per family
  kuron modules bench [--local-model NAME] [--set dev|heldout] [--count 30] [--attempts 3] [--out file.json]
                                               a fixed score for a local model: what it can be trusted to build, also
                                               before and after a change (heldout reads its seed from KURON_HELDOUT_SEED)
  kuron modules extend <id[@version]> --axis NAME --option NEW --meaning "..." --example '{"opt":{...},"args":[...],"expected":...}' ...
                       [--fragment JS] [--local-model NAME] [--attempts 3] [--dry-run]
                                               add one option to a family: the local model writes only that option, Kuron
                                               runs every concrete part, checks no existing option changed, and registers
                                               the next version (older versions stay usable)
  kuron modules exercise [--field 2.4] [--words "..."] [--seed N]
                                               one part described without its source, for you to write and submit
  kuron modules grow [--model NAME] [--count 3] [--field 2.4]
                                               one new family for each of the least covered fields (any model, also local)
  kuron modules mcp                            the catalog as tools for any agent (MCP over stdio)`;

function options(rest, names) {
  const out = {},
    words = [];
  for (let i = 0; i < rest.length; i++) {
    if (rest[i].startsWith("--") && names.includes(rest[i].slice(2))) out[rest[i].slice(2)] = rest[++i];
    else words.push(rest[i]);
  }
  return { out, words };
}
export async function moduleCLI(args) {
  const [cmd, ...rest] = args;
  if (cmd === "list")
    return console.log(
      signatures(library())
        .filter((s) => s.includes(rest[0] ?? ""))
        .join("\n"),
    );
  if (cmd === "show" && rest.length === 1) {
    const m = library().get(rest[0]);
    if (!m) throw Error("Unknown module " + rest[0]);
    return console.log(JSON.stringify(m, null, 2));
  }
  if (cmd === "register" && rest.length === 1)
    return console.log((await install(JSON.parse(readFileSync(rest[0], "utf8")))).join("\n"));
  if (cmd === "evolve" && rest[0]) {
    const [goal, ...extra] = rest;
    let base,
      model = process.env.KURON_COMPILE_MODEL || "claude-opus-5";
    for (let i = 0; i < extra.length; i += 2) {
      if (!extra[i + 1]) throw Error("Missing option value");
      if (extra[i] === "--base") base = extra[i + 1];
      else if (extra[i] === "--model") model = extra[i + 1];
      else throw Error("Unknown option " + extra[i]);
    }
    return console.log((await evolve({ goal, base, model })).join("\n"));
  }
  if (cmd === "try" && rest.length === 1) return console.log(JSON.stringify(await valueOf(library(), JSON.parse(rest[0]))));
  const tools = await import("./tools.js");
  if (cmd === "fields") return console.log(tools.fieldsText(rest.join(" ")));
  if (cmd === "search") {
    const { out, words } = options(rest, ["field", "limit"]);
    return console.log(tools.searchText(words.join(" "), { field: out.field ?? null, limit: +(out.limit ?? 20) }));
  }
  if (cmd === "family" && rest.length === 1) return console.log(tools.describeText(rest[0]));
  if (cmd === "submit" && rest.length === 2) {
    const result = tools.submit(rest[0], readFileSync(rest[1], "utf8"), { by: "cli" });
    console.log(JSON.stringify(result, null, 2));
    if (!result.matched) process.exitCode = 1;
    return;
  }
  if (cmd === "check" && rest.length) {
    const { out, words } = options(rest, ["packet"]);
    const { checkFiles } = await import("./verify.js");
    const ok = checkFiles(words, { packet: out.packet ?? null });
    if (!ok) process.exitCode = 1;
    return;
  }
  if (cmd === "verify") {
    const { out } = options(rest, ["jobs"]);
    const { verifyAll } = await import("./verify.js");
    const totals = await verifyAll({ jobs: +(out.jobs ?? 0) || undefined });
    console.log(JSON.stringify(totals, null, 2));
    if (totals.failed) process.exitCode = 1;
    return;
  }
  if (cmd === "stats") return console.log(tools.statsText());
  if (cmd === "evolve-family" && rest[0]) {
    const { out, words } = options(rest, ["base", "model"]);
    const { evolveFamily } = await import("./planner.js");
    const added = await evolveFamily({ goal: words.join(" "), base: out.base, model: out.model || process.env.KURON_COMPILE_MODEL || "claude-opus-5" });
    return console.log(added.join("\n"));
  }
  if (cmd === "practice") {
    // --part may be given several times; a part name itself contains commas, so they are not split.
    const parts = rest.flatMap((x, i) => (rest[i - 1] === "--part" ? [x] : []));
    const { out } = options(
      rest.filter((x, i) => x !== "--part" && rest[i - 1] !== "--part"),
      ["local-model", "count", "field", "words", "seed", "attempts"],
    );
    const { practice } = await import("./practice.js");
    const result = await practice({
      model: out["local-model"] || "inkling-2-mini",
      count: +(out.count ?? 10),
      attempts: +(out.attempts ?? 3),
      field: out.field ?? null,
      query: out.words ?? "",
      seed: +(out.seed ?? 1),
      parts,
      log: (line) => console.error(line),
    });
    return console.log(JSON.stringify(result, null, 2));
  }
  if (cmd === "grow") {
    const { out } = options(rest, ["model", "count", "field"]);
    const { grow } = await import("./planner.js");
    const result = await grow({ model: out.model || process.env.KURON_COMPILE_MODEL || "claude-opus-5", count: +(out.count ?? 3), field: out.field ?? null, log: (line) => console.error(line) });
    return console.log(JSON.stringify(result, null, 2));
  }
  if (cmd === "exercise") {
    const { out } = options(rest, ["field", "words", "seed"]);
    const { exercise } = await import("./practice.js");
    return console.log(exercise({ field: out.field ?? null, query: out.words ?? "", ...(out.seed ? { seed: +out.seed } : {}) }));
  }
  if (cmd === "practice-record") return console.log(JSON.stringify((await import("./practice.js")).record(), null, 2));
  if (cmd === "bench") {
    const { out } = options(rest, ["local-model", "set", "count", "attempts", "seed", "out"]);
    const set = out.set ?? "dev";
    // The held-out seed comes from the environment at scoring time, so it never sits in a file an edit's designer reads.
    const seed = +(out.seed ?? (set === "heldout" ? process.env.KURON_HELDOUT_SEED : 1));
    if (!Number.isSafeInteger(seed) || seed < 1) throw Error("Give the held-out seed in KURON_HELDOUT_SEED (a positive integer)");
    const { bench } = await import("./bench.js");
    const result = await bench({ model: out["local-model"] || "inkling-2-mini", set, count: +(out.count ?? 30), attempts: +(out.attempts ?? 3), seed, out: out.out ?? null, log: (line) => console.error(line) });
    return console.log(JSON.stringify(result, null, 2));
  }
  if (cmd === "extend" && rest[0] && !rest[0].startsWith("--")) {
    // --example may be given several times, each a JSON object {"opt":{...},"args":[...],"expected":...}.
    const examples = rest.flatMap((x, i) => (rest[i - 1] === "--example" ? [JSON.parse(x)] : []));
    const dry = rest.includes("--dry-run");
    const { out } = options(
      rest.slice(1).filter((x, i, a) => x !== "--example" && a[i - 1] !== "--example" && x !== "--dry-run"),
      ["axis", "option", "meaning", "fragment", "local-model", "attempts"],
    );
    const { extendFamily } = await import("./extend.js");
    const result = await extendFamily(
      { family: rest[0], axis: out.axis, option: out.option, meaning: out.meaning, examples, ...(out.fragment ? { fragment: out.fragment } : {}) },
      { model: out["local-model"] || process.env.KURON_LOCAL_MODEL || "inkling-2-mini", attempts: +(out.attempts ?? 3), dryRun: dry },
    );
    return console.log(JSON.stringify(result, null, 2));
  }
  if (cmd === "mcp") return tools.serveTools();
  console.log(usage);
}
