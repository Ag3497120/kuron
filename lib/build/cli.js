import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { buildDir, implement, status } from "./workflow.js";
import { acceptReverse } from "./reverse.js";
const usage = `kuron build accept <idea.kuron> [--prompt-file FILE]    save the reverse prompt in Kuron
kuron build implement <idea.kuron> [--local-model NAME]       build from the saved Kuron revision
kuron build use-plan <idea.kuron> --proposal FILE           compile a module plan offline
kuron build compare <idea.kuron> [--local-model NAME]        compare an independent implementation to the assembly
kuron build status <idea.kuron>`;
export async function buildCLI(args) {
  if (!args.length || args[0] === "--help") {
    console.log(usage);
    return;
  }
  const [cmd, path, flag, value, ...extra] = args;
  if (!path?.endsWith(".kuron") || extra.length || Boolean(flag) !== Boolean(value)) throw Error(usage);
  const file = resolve(path);
  let result;
  if (cmd === "accept" && (!flag || flag === "--prompt-file"))
    result = acceptReverse(file, value ? readFileSync(value, "utf8") : undefined);
  else if (cmd === "use-plan" && flag === "--proposal")
    result = await (await import("../modules/offline.js")).usePlan(file, value);
  else if (["implement", "compare"].includes(cmd) && (!flag || flag === "--local-model"))
    result = await implement(file, { model: value, compareLocal: cmd === "compare" });
  else if (cmd === "status" && !flag) result = status(buildDir(file));
  else throw Error(usage);
  console.log(JSON.stringify(result, null, 2));
}
