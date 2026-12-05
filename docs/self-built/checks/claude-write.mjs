// Check: claudeWrite (lib/delegate-claude.js) asks a claude-* model through kuron's chat (Claude Code on this
// computer's own login): the system prompt it is given, the packet as JSON, the reply schema, an effort and a time
// limit. It gives back the reply (null when it is not an object), no token counts, and the cost. A job that was
// already stopped asks nothing, and an error from the model call goes up to the caller.
import assert from "node:assert/strict";

const { claudeWrite, REPLY } = await import("../../lib/delegate-claude.js");
assert.deepEqual(REPLY, {
  type: "object",
  properties: {
    files: { type: "array", items: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
    blocked: { type: "string" },
  },
});

const seen = [];
const ask = (answer) => async (o) => (seen.push(o), answer);
const packet = { goal: "add two numbers", spec: "add(a, b) returns a + b", files: [{ path: "src/calc.mjs", mode: "whole-file", current: "" }] };
delete process.env.KURON_DELEGATE_EFFORT;
delete process.env.KURON_DELEGATE_CALL_MS;

const a = await claudeWrite("claude-haiku-5-5", packet, undefined, { system: "SYS", ask: ask({ value: { files: [{ path: "src/calc.mjs", content: "x" }] }, ms: 5, cost: 0.0123 }) });
assert.deepEqual(a, { reply: { files: [{ path: "src/calc.mjs", content: "x" }] }, tokens: { in: 0, out: 0 }, cost: 0.0123 });
assert.deepEqual(seen[0], { model: "claude-haiku-5-5", system: "SYS", user: JSON.stringify(packet), schema: REPLY, effort: "medium", timeoutMs: 900000 });

// The effort and the time limit come from the environment when they are set, read at each call.
process.env.KURON_DELEGATE_EFFORT = "high";
process.env.KURON_DELEGATE_CALL_MS = "1234";
const b = await claudeWrite("claude-haiku-5-5", packet, undefined, { system: "SYS", ask: ask({ value: { blocked: "the rounding rule is not given" }, cost: 0.5 }) });
assert.deepEqual(b, { reply: { blocked: "the rounding rule is not given" }, tokens: { in: 0, out: 0 }, cost: 0.5 });
assert.equal(seen[1].effort, "high");
assert.equal(seen[1].timeoutMs, 1234);
delete process.env.KURON_DELEGATE_EFFORT;
delete process.env.KURON_DELEGATE_CALL_MS;

// A value that is not an object is no reply; a missing or unreadable cost is 0.
for (const value of ["text", ["a"], null, undefined, 5]) {
  const r = await claudeWrite("claude-haiku-5-5", packet, undefined, { system: "S", ask: ask({ value }) });
  assert.equal(r.reply, null, JSON.stringify(value));
  assert.equal(r.cost, 0);
  assert.deepEqual(r.tokens, { in: 0, out: 0 });
}
for (const cost of [undefined, null, "abc", NaN]) {
  const r = await claudeWrite("claude-haiku-5-5", packet, undefined, { system: "S", ask: ask({ value: {}, cost }) });
  assert.equal(r.cost, 0, String(cost));
}

// A job that was already stopped (an aborted signal) asks nothing and says so with an AbortError.
const ctl = new AbortController();
ctl.abort();
const before = seen.length;
await assert.rejects(claudeWrite("claude-haiku-5-5", packet, ctl.signal, { system: "S", ask: ask({ value: {} }) }), (e) => e.name === "AbortError");
assert.equal(seen.length, before, "nothing was asked");

// An error from the model call goes up to the caller.
await assert.rejects(claudeWrite("claude-haiku-5-5", packet, undefined, { system: "S", ask: async () => { throw new Error("claude timed out"); } }), /claude timed out/);

// Without ask, it is kuron's own chat from lib/llm.js (the same function the rest of kuron uses for claude-* models).
const src = (await import("node:fs")).readFileSync(new URL("../../lib/delegate-claude.js", import.meta.url), "utf8");
assert.match(src, /import \{ chat \} from "\.\/llm\.js";/);
assert.doesNotMatch(src, /delegate\.js/, "it does not import delegate.js (the system prompt is passed in)");
console.log("claude-write: ok");
