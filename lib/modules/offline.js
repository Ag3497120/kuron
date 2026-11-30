import { join, dirname, basename } from "node:path";
import { mkdirSync } from "node:fs";
import { preparePlan } from "./planner.js";
import { rehearsalKey } from "./assembly.js";
import { reverseDir, acceptReverse } from "../build/reverse.js";
import { json, optional, save } from "../build/store.js";
import { digest } from "../build/contract.js";

// Validate an edited planner draft against a real rehearsal, without invoking a model.
export async function usePlan(file, path) {
  const rd = reverseDir(file),
    work = join(dirname(file), ".kuron", basename(file, ".kuron"));
  const prior = optional(join(rd, "reverse.json"), null);
  const world = optional(join(work, "world.json"), prior?.world);
  if (!world) throw Error("Open and rehearse the Kuron prototype first");
  const records =
    optional(join(work, "build-examples.json"), null)?.filter((r) => r.designKey === rehearsalKey(world)) ??
    (prior && rehearsalKey(prior.world) === rehearsalKey(world) ? prior.records : []);
  const modules = await preparePlan(json(path), world, records);
  mkdirSync(rd, { recursive: true });
  const folder = join(work, "planning");
  mkdirSync(folder, { recursive: true });
  save(join(folder, modules.id + ".json"), modules);
  save(join(rd, "PROMPT.md"), modules.prompt);
  save(join(rd, "reverse.json"), {
    hash: digest([world, records, modules.id]),
    plan: modules.prompt,
    world,
    records,
    modules,
    promptOnly: true,
  });
  save(join(folder, "current.json"), { id: modules.id });
  return acceptReverse(file, modules.prompt);
}
