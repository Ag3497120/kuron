// What can be added to kuron without touching it. kuron itself is the world, the hands, the stage and the checks, played by
// whichever models the person chose. A way to reach more models, or to judge a press quickly, is a module: one file in
// lib/addons, found by being there and gone by being taken away. The core names no module and works with none.
//
// A module is the default export of its file: { id, models?, decider?, status? }
//   models    models of its own. { place, prefix?, roles, runs, … }
//     place     the word for where they run. prefix: they are named "prefix:model"; without one, the module has the place
//               "ollama", which is where every name goes that says no other place (lib/model-name.js)
//     roles     which of designer, implementer, event, vision can use them. runs: the name of what runs them
//     chat      one question, one answer: ({ model, system, user, schema, images, timeoutMs, signal, … }) → { value, ms, models }
//     turn      a turn with kuron's hands: ({ model, system, prompt, hands, images, rounds, models, signal, call }) → { text, ms, turns }
//     write     one job: (model, packet, signal, { system, timeoutMs, numCtx, temperature, seed }) → { reply, tokens, models }
//     research  (may be left out) notes from the web before a job: (model, packet, signal) → text
//     describe  (may be left out) a picture in a sentence: (model, ask, jpegInBase64) → text
//     harness   for a designer: (model) → { env, preface }, what Claude Code is started with to run it
//     list      () → its models' names, or null when it cannot be reached. here(name, names) → is it one of them
//     missing   (model) → null, or what is missing in words. note(model, names) → where it runs, for the person
//     leaves    (may be left out) (model) → true when what it is given leaves this Mac
//   decider   a small model that chooses among the ways a press can go (lib/app/fast.js): { name, defaults, installed(opt), open({ opt, emit }) }
//   status    its line in the settings: (opt) → { ok, name, state, how }
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { addPlace, placeOf } from "./model-name.js";

// (KURON_ADDONS: another folder in place of lib/addons, for trying a module out)
const DIR = process.env.KURON_ADDONS || join(dirname(fileURLToPath(import.meta.url)), "addons");
const NEEDED = ["chat", "turn", "write", "list", "here", "missing", "note"];
export const modules = [], broken = [];
const files = (() => { try { return readdirSync(DIR).filter((f) => f.endsWith(".js")).sort() } catch { return [] } })();
for (const file of files) {
  // one that cannot be loaded is left out and said; it does not take kuron with it
  try {
    const m = (await import(pathToFileURL(join(DIR, file)).href)).default;
    if (!m?.id || modules.some((x) => x.id === m.id)) throw Error("a module needs an id of its own");
    if (m.models) {
      const lacks = NEEDED.filter((k) => typeof m.models[k] !== "function");
      if (m.models.roles?.includes("designer") && typeof m.models.harness !== "function") lacks.push("harness");
      if (lacks.length) throw Error("its models lack " + lacks.join(", "));
      if (modules.some((x) => x.models?.place === m.models.place)) throw Error(`the place "${m.models.place}" is another module's`);
      if (!m.models.prefix && m.models.place !== "ollama") throw Error("its models need a prefix");
      addPlace(m.models);
    }
    modules.push(m);
  } catch (e) {
    broken.push({ file, error: String(e.message || e) });
    console.error(`[kuron] the module ${file} was left out: ${e.message || e}`);
  }
}
if (!modules.some((m) => m.models?.place === "ollama")) addPlace({ place: "ollama", roles: [] }); // a bare name runs nowhere

// the module's side of a model, by its name; null for a model the core reaches itself, or one that nothing here runs
export const modelsAt = (model) => { const place = placeOf(model); return modules.find((m) => m.models?.place === place)?.models ?? null };
export const decider = modules.find((m) => m.decider)?.decider ?? null;
