import { startSubmissions } from "./submissions.js";
import { readFileSync, existsSync, mkdirSync, appendFileSync } from "node:fs";
import { dirname, basename, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { digest, examples } from "./contract.js";
import { localCode } from "./models.js";
import { optional, save, readDesign, saveJob, protocol, locked } from "./store.js";
import { appPage } from "./export.js";
import { compareScreen } from "./dom.js";
import { replay, checkSyntax } from "./verify.js";

export function buildDir(file) {
  return join(dirname(resolve(file)), ".kuron", basename(file, ".kuron"), "build");
}
function history(dir) {
  const file = join(dir, "usage.jsonl");
  return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : [];
}
async function localRequest(dir, model, key, bytes, run) {
  const log = (row) => appendFileSync(join(dir, "usage.jsonl"), JSON.stringify(row) + "\n");
  const header = { id: randomUUID(), at: new Date().toISOString(), kind: "local", model, key };
  log({ ...header, phase: "start", inputBytes: bytes });
  try {
    const result = await run();
    log({ ...header, phase: "done", usage: result.usage });
    return result.value;
  } catch (e) {
    log({ ...header, phase: "failed", error: e.message, usage: e.usage });
    throw e;
  }
}

export function status(dir) {
  const calls = history(dir);
  const current = optional(join(dir, "current.json"), null);
  const report = optional(join(dir, "report.json"), null);
  return {
    dir,
    revision: current?.revision,
    buildCloudCalls: calls.filter((e) => e.kind === "cloud" && e.phase === "start").length,
    localCalls: calls.filter((e) => e.kind === "local" && e.phase === "start").length,
    report: report?.revision === current?.revision ? report : null,
    usageFile: join(dir, "usage.jsonl"),
  };
}

const screenProtocol =
  "Return the JSON for one implemented Kuron screen, with name, frame, device and parts. The reference is the exact Kuron screen schema. Preserve all visible labels, order, field names and bindings, including metric.text. Use its exact fields. Respond only with the screen object.";
export function implement(
  file,
  { model = "inkling-2-mini", attempts = 3, generate = localCode, compareLocal = false, notify } = {},
) {
  const dir = buildDir(file);
  return locked(dir, async () => {
    const { revision, design } = readDesign(dir);
    if (!design.reversePrompt) throw Error("逆算プロンプトを先にKuronに保存してください。");
    const current = () => {
      if (readDesign(dir).revision !== revision) throw Error("Kuronの版が更新されました。");
    };
    const { publish, preview, finish } = startSubmissions(dir, revision, notify);
    const fixtures = examples(design);
    const unrecorded = design.actions
      .filter((a) => !fixtures.some((e) => e.action === a.intent))
      .map((a) => a.intent);
    const states = [design.initial, ...fixtures.flatMap((e) => [e.before, e.after])];
    const tasks = [
      ...design.screens.map((screen) => ({
        kind: "screen",
        name: screen.name,
        protocol: screenProtocol,
        reference: screen,
      })),
      ...design.actions.map((action) => ({
        kind: "action",
        name: action.intent,
        protocol,
        action,
        initial: design.initial,
        examples: fixtures.filter((e) => e.action === action.intent),
      })),
    ];
    const cacheDir = join(dir, "units");
    mkdirSync(cacheDir, { recursive: true });
    const sources = new Map(),
      screens = [],
      failures = [],
      repairs = [];
    let domPassed = 0,
      reusedModules = 0,
      comparedProbes = 0;
    const partialScreens = new Map(design.screens.map((s) => [s.name, s]));
    const partialSources = new Map(Object.entries(design.assembly?.sources ?? {}));
    const submitted = new Set();
    const previous = status(dir).report;
    for (const task of tasks) {
      const packet = {
        reversePrompt: !design.scope || task.kind === design.scope ? design.reversePrompt : design.basePrompt,
        brief: design.brief,
        ...(design.amendment ? { amendment: design.amendment } : {}),
        ...task,
      };
      const assembly = packet.reversePrompt === design.assemblyPrompt ? design.assembly : null;
      const collection = task.kind === "screen" ? assembly?.screens : assembly?.sources;
      const bound = collection && Object.hasOwn(collection, task.name);
      const referenceCandidate = bound ? collection[task.name] : undefined;
      const probes = bound && task.kind === "action" ? assembly.probes[task.name] : [];
      if (bound) {
        const group = task.kind === "action" ? "actions" : "screens";
        packet.modules =
          task.kind === "action" ? { set: assembly.plan.actions[task.name].set } : assembly.plan.screens[task.name];
        const keys = assembly.dependencies?.[group]?.[task.name] ?? [];
        if (keys.length)
          packet.moduleDefinitions = Object.fromEntries(keys.map((k) => [k, assembly.definitions[k]]));
      }
      const path = join(cacheDir, digest(packet) + ".json");
      const cached = optional(path, null);
      let observation = previous?.failures.find((f) => f.kind === task.kind && f.unit === task.name);
      let candidate = cached?.candidate;
      let matchedOrigin;
      let origin = bound && !compareLocal ? "modules" : cached ? "cache" : "local";
      for (let i = 0; i < attempts; i++) {
        current();
        if (i === 0 && origin === "modules") candidate = referenceCandidate;
        else if (i > 0 || !cached) {
          origin = "local";
          // Save each revised worker prompt first. Only this reference crosses the transport boundary.
          const reference = saveJob(dir, {
            revision,
            ...packet,
            correction: observation ?? null,
            ...(observation && candidate != null ? { previousImplementation: candidate } : {}),
          });
          const bytes = Buffer.byteLength(readFileSync(join(dir, "jobs", reference.id + ".json")));
          candidate = await localRequest(dir, model, reference.id, bytes, () => generate(model, reference));
          current();
        }
        const receipt = { kind: task.kind, unit: task.name, attempt: i + 1, origin };
        submitted.add(task.kind + " / " + task.name);
        if (task.kind === "screen") partialScreens.set(task.name, candidate);
        else partialSources.set(task.name, candidate);
        preview(
          appPage(
            { ...design, purpose: "submission", submitted: [...submitted], screens: [...partialScreens.values()] },
            partialSources,
          ),
        );
        publish({
          ...receipt,
          phase: "submitted",
          candidate,
          expected: bound ? referenceCandidate : (task.reference ?? task.examples),
        });
        if (task.kind === "screen") {
          observation = await compareScreen(task.reference, candidate, states);
        } else if (typeof candidate !== "string" || !candidate.trim()) {
          observation = { error: "Expected a JavaScript body in the body field." };
        } else {
          const isolated = {
            scenes: [...task.examples, ...probes].map((e) => ({ name: e.scene, before: e.before, steps: [e] })),
          };
          const check = await replay(isolated, new Map([[task.name, candidate]]));
          observation = check.failures[0];
          if (!observation && !task.examples.length) {
            try {
              await checkSyntax(candidate);
            } catch (e) {
              observation = { error: String(e.message || e) };
            }
          }
        }
        current();
        publish({
          ...receipt,
          phase: observation ? "mismatch" : "matched",
          difference: observation ?? null,
          probes: probes.length,
        });
        if (!observation) {
          matchedOrigin = origin;
          comparedProbes += probes.length;
          if (task.kind === "screen") {
            screens.push(candidate);
            domPassed++;
          } else sources.set(task.name, candidate);
          if (origin === "local") save(path, { candidate });
          break;
        }
        observation = { ...observation, kind: task.kind, unit: task.name };
        repairs.push(observation);
        save(join(dir, "report.json"), {
          revision,
          passed: 0,
          total: fixtures.length,
          domPassed,
          failures: [...failures, observation],
        });
      }
      if (matchedOrigin === "modules") reusedModules++;
      if (observation) failures.push(observation);
    }
    const result =
      sources.size === design.actions.length ? await replay(design, sources) : { passed: 0, failures: [] };
    failures.push(...result.failures);
    current();
    const report = {
      revision,
      passed: result.passed,
      total: fixtures.length,
      domPassed,
      totalScreens: design.screens.length,
      reusedUnits: reusedModules,
      comparedProbes,
      unrecorded,
      repairs,
      failures,
    };
    finish(report);
    save(join(dir, "report.json"), report);
    if (failures.length) throw Error("Kuronとのずれを記録しました: " + join(dir, "report.json"));
    const output = join(dir, "releases", revision);
    mkdirSync(output, { recursive: true });
    save(join(output, "app.html"), appPage({ ...design, screens }, sources));
    return { ...status(dir), app: join(output, "app.html") };
  });
}
