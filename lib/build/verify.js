import { isDeepStrictEqual } from "node:util";
import { object } from "./contract.js";

export async function checkSyntax(body) {
  const { getQuickJS, shouldInterruptAfterDeadline } = await import("quickjs-emscripten");
  const vm = await getQuickJS();
  vm.evalCode('"use strict"; void (function(state,inputs,target,screen){\n' + body + "\n})", {
    type: "global",
    memoryLimitBytes: 16 * 1024 * 1024,
    shouldInterrupt: shouldInterruptAfterDeadline(Date.now() + 300),
  });
}

export async function simulate(source, before, event) {
  const { getQuickJS, shouldInterruptAfterDeadline } = await import("quickjs-emscripten");
  const vm = await getQuickJS();
  const args = JSON.stringify([before, event.inputs, event.target ?? null, event.screen ?? null]);
  const script =
    '"use strict"; JSON.stringify((function(state,inputs,target,screen){\n' +
    source +
    "\n})(...JSON.parse(" +
    JSON.stringify(args) +
    ")))";
  const raw = vm.evalCode(script, {
    type: "global",
    memoryLimitBytes: 16 * 1024 * 1024,
    shouldInterrupt: shouldInterruptAfterDeadline(Date.now() + 300),
  });
  if (typeof raw !== "string" || raw.length > 1000000) throw Error("Handler must return a JSON state object");
  const after = JSON.parse(raw);
  if (!object(after)) throw Error("Handler must return a state object");
  return after;
}

// A real execution of every step, including the preceding action's actual output.
export async function replay(design, sources) {
  const failures = [];
  let passed = 0;
  for (const scene of design.scenes) {
    let state = scene.before ?? design.initial;
    for (const [i, step] of scene.steps.entries()) {
      const record = {
        scene: scene.name,
        step: i + 1,
        action: step.action,
        before: state,
        inputs: step.inputs,
        target: step.target ?? null,
        expected: step.after,
      };
      try {
        const actual = await simulate(sources.get(step.action), state, step);
        if (!isDeepStrictEqual(actual, step.after)) {
          failures.push({ ...record, actual });
          break;
        }
        state = actual;
        passed++;
      } catch (e) {
        failures.push({ ...record, error: String(e.message || e).slice(0, 300) });
        break;
      }
    }
  }
  return { passed, failures };
}
