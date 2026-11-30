import { rehearsalKey } from "../modules/assembly.js";
import { readFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, basename, join } from "node:path";
import { digest, validate } from "./contract.js";
import { save, json, optional } from "./store.js";
import { appPage } from "./export.js";
import { buildDir } from "./workflow.js";

export const reverseDir = (file) => join(dirname(file), "reverse", basename(file, ".kuron"));
export const buildPrompt = (plan) => /(?:^|\n)```kuron-prompt[^\S\n]*\n([\s\S]*?)\n```/.exec(plan)?.[1] ?? plan;
export function acceptReverse(file, prompt, refreshed, scope = "all") {
  if (!["all", "screen", "action"].includes(scope)) throw Error("Invalid prompt scope");
  const rd = reverseDir(file);
  if (!existsSync(join(rd, "PLAN.md")) && !existsSync(join(rd, "reverse.json")))
    throw Error("先にKuronで逆算してください。");
  const snapshot = existsSync(join(rd, "reverse.json")) ? json(join(rd, "reverse.json")) : null;
  const plan = snapshot?.plan ?? readFileSync(join(rd, "PLAN.md"), "utf8");
  const source = prompt ?? buildPrompt(plan);
  if (typeof source !== "string" || !source.trim()) throw Error("逆算プロンプトが空です。");
  const dir = buildDir(file);
  const sourceHash = snapshot?.hash ?? digest(plan);
  const saved = optional(join(dir, "reference.json"), null);
  const evidence = refreshed ?? (saved?.sourceHash === sourceHash ? saved.evidence : null);
  const w = evidence?.world ?? snapshot?.world ?? json(join(rd, "world.json"));
  if (w.timers?.length) throw Error("今回の実装対象は画面操作です。タイマーを含む試作は未対応です。");
  const records = join(rd, "examples.jsonl");
  const rows =
    evidence?.records ??
    snapshot?.records ??
    (existsSync(records) ? readFileSync(records, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : []);

  const actions = new Set();
  for (const screen of w.screens)
    for (const p of screen.parts) {
      if (p.intent) actions.add(p.intent);
      for (const sub of p.row || []) if (sub.intent) actions.add(sub.intent);
    }
  const scenes = rows.map((r, i) => ({
    name: r.scene || i + 1 + ". " + r.action,
    before: r.before,
    steps: [
      { action: r.action, screen: r.screen, inputs: r.inputs || {}, target: r.target ?? null, after: r.after },
    ],
  }));
  if (rows.some((r) => !r.before || !r.after))
    throw Error("操作前後の状態が欠けています。Kuronで再度操作してください。");
  const design = validate({
    name: w.name,
    brief: w.brief,
    initial: rows[0]?.before ?? {
      ...w.values,
      ...w.collections,
      __sounds: w.output?.sounds ?? [],
      __bands: w.output?.bands ?? [],
    },
    screens: w.screens,
    actions: Array.from(actions, (intent) => ({ intent, rule: intent })),
    scenes,
    reversePrompt: source,
    ...(snapshot?.modules && !evidence?.amendment && snapshot.modules.compiled.reference === rehearsalKey(w)
      ? {
          assembly: snapshot.modules.compiled,
          assemblyPrompt: buildPrompt(plan),
          plannerMemory: snapshot.modules.memory,
          plannerRevision: snapshot.modules.id,
        }
      : {}),
    ...(scope === "all" ? {} : { scope, basePrompt: buildPrompt(plan) }),
    ...(evidence?.amendment ? { amendment: evidence.amendment } : {}),
  });
  const revision = digest(design);
  mkdirSync(join(dir, "revisions"), { recursive: true });
  save(join(dir, "revisions", revision + ".json"), design);
  if (design.assembly)
    save(
      join(dir, "assembly.html"),
      appPage(
        {
          ...design,
          purpose: "assembly",
          screens: design.screens.map((s) =>
            Object.hasOwn(design.assembly.screens, s.name) ? design.assembly.screens[s.name] : s,
          ),
        },
        new Map(Object.entries(design.assembly.sources)),
      ),
    );
  save(join(dir, "preview.html"), appPage(design, null));
  if (refreshed) save(join(dir, "reference.json"), { sourceHash, evidence: refreshed });
  save(join(dir, "current.json"), { revision, planHash: digest(plan) });
  return revision;
}
