// The judge of a check scenario, shared by kuron dev (lib/server.js) and kuron for Mac (lib/app/server.js). It gets the
// world before the scenario, each press with what it changed, and the world after the last press, so it can judge what
// happened along the way (an item added and later removed, what one press did or did not change) as well as the end.
// 12-05: before this it saw only the two ends, and failed expectations about an item the scenario itself added.
export const JUDGE_PROMPT = (language) =>
  `You judge a test of a system. Decide strictly whether the expectation holds. You get the world before the scenario, each press in order with what it changed (steps[i].changed: the parts of the world that differ right after that press, with their new values; null means gone), and the world after the last press. Compare before and after, and use the steps for anything that happened along the way, such as an item added and later removed, or what one press did or did not change. When the expectation is about what a person sees (shown, listed, gone from a list, a count on a screen), judge what the screens would draw from the world: a list or table with "where" shows only the items whose property equals that value, in the given order. Explain briefly in ${language || "English"}, quoting the values you looked at.`;

// What differs between two views of a world, key by key: the new value, or null when the key is gone.
export function changed(before, after) {
  const out = {};
  for (const k of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    if (JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k])) out[k] = after?.[k] === undefined ? null : after[k];
  }
  return out;
}

// One step of a scenario as the judge sees it: the press, its inputs, and what it changed.
export const step = (press, inputs, before, after) => ({ press, ...(inputs && Object.keys(inputs).length ? { inputs } : {}), changed: changed(before, after) });

// The judge's question for one expectation.
export const judgeInput = ({ scenario, expectation, screens, before, steps, after }) => JSON.stringify({ scenario, expectation, screens, before, steps, after });

export const JUDGE_SCHEMA = { type: "object", properties: { pass: { type: "boolean" }, reason: { type: "string" } }, required: ["pass", "reason"] };
