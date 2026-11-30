// One queue per idea. Editing the prompt during a build supersedes its revision.
// Repeated saves coalesce; each worker reads the durable job for the latest revision.
import { join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { buildDir, implement, status } from "./workflow.js";
import { acceptReverse, reverseDir } from "./reverse.js";
import { optional, save, readDesign } from "./store.js";
export function buildBridge(notify) {
  const active = new Map();
  const config = (file) => join(buildDir(file), "watch.json");
  function info(file) {
    const s = status(buildDir(file)),
      watch = optional(config(file), null);
    const d = s.revision ? readDesign(buildDir(file)).design : {};
    const error = optional(join(s.dir, "last-error.json"), null)?.message;
    const app = !error && s.revision && existsSync(join(s.dir, "releases", s.revision, "app.html"));
    const ledger = join(reverseDir(file), "planner-usage.jsonl");
    const requests = existsSync(ledger)
      ? readFileSync(ledger, "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [];
    return {
      ...s,
      plannerRequests: requests.filter((row) => row.phase === "start").length,
      prompt: d.reversePrompt,
      plannerMemory: d.plannerMemory,
      assembly: d.assembly
        ? {
            pins: d.assembly.pins,
            actions: Object.keys(d.assembly.sources),
            screens: Object.keys(d.assembly.screens),
          }
        : null,
      watch,
      app: !!app,
      running: active.has(file),
      error,
    };
  }
  function update(file, prompt, model, evidence, scope = "all", compareLocal = false) {
    const revision = acceptReverse(file, prompt, evidence, scope);
    save(config(file), { model, followPlan: prompt == null, scope, compareLocal });
    save(join(buildDir(file), "last-error.json"), { message: null });
    const running = active.get(file);
    if (running) {
      running.next = { revision, model, compareLocal };
      return;
    }
    const q = { next: { revision, model, compareLocal } };
    active.set(file, q);
    const run = async () => {
      try {
        while (q.next) {
          const task = q.next;
          q.next = null;
          try {
            await implement(file, {
              model: task.model,
              compareLocal: task.compareLocal,
              notify: (event) => notify?.(file, event),
            });
            save(join(buildDir(file), "last-error.json"), { message: null });
          } catch (e) {
            save(join(buildDir(file), "last-error.json"), { message: e.message });
          }
        }
      } finally {
        active.delete(file);
      }
    };
    void run();
  }
  function afterRequest(file, note, evidence) {
    const watch = optional(config(file), null);
    if (!watch) return;
    // The local worker follows the saved reverse prompt and the latest accepted Kuron change.
    try {
      const current = readDesign(buildDir(file)).design;
      update(
        file,
        current.reversePrompt,
        watch.model,
        { ...evidence, amendment: note },
        watch.scope,
        watch.compareLocal,
      );
      save(config(file), watch);
    } catch (error) {
      save(join(buildDir(file), "last-error.json"), { message: error.message });
    }
  }
  function afterReverse(file) {
    const watch = optional(config(file), null);
    if (!watch) return;
    try {
      update(
        file,
        watch.followPlan ? null : readDesign(buildDir(file)).design.reversePrompt,
        watch.model,
        undefined,
        watch.scope,
        watch.compareLocal,
      );
    } catch (error) {
      save(join(buildDir(file), "last-error.json"), { message: error.message });
    }
  }
  return { info, update, afterReverse, afterRequest };
}
