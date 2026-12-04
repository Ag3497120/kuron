import { test } from "node:test";
import assert from "node:assert/strict";
import { nanoStatus, openNano, writeCode } from "../page/nano.js";
import { NANO_SYSTEM, NANO_OPTIONS, CODE_SCHEMA } from "../page/prompts.js";

// A stand-in for Chrome's LanguageModel: it records every call, and the session answers from a list.
function fakeChrome({ availability = "available", answers = [] } = {}) {
  const log = [];
  const session = {
    prompt: async (text, options) => {
      log.push(["prompt", text, options]);
      const a = answers.shift();
      if (a instanceof Error) throw a;
      return a;
    },
    destroy: () => log.push(["destroy"]),
  };
  const base = {
    clone: async (...args) => {
      log.push(["clone", ...args]);
      return session;
    },
  };
  const LanguageModel = {
    availability: async (options) => {
      log.push(["availability", options]);
      if (availability instanceof Error) throw availability;
      return availability;
    },
    create: async (options) => {
      log.push(["create", options]);
      const monitor = new EventTarget();
      if (options.monitor) options.monitor(monitor);
      monitor.dispatchEvent(Object.assign(new Event("downloadprogress"), { loaded: 0.25 }));
      monitor.dispatchEvent(Object.assign(new Event("downloadprogress"), { loaded: 1 }));
      return base;
    },
  };
  return { host: { LanguageModel }, base, log };
}

test("whether this browser has Gemini Nano", async () => {
  assert.equal(await nanoStatus({}), "unsupported");
  assert.equal(await nanoStatus({ LanguageModel: {} }), "unsupported");
  for (const state of ["available", "downloadable", "downloading", "unavailable"]) {
    const c = fakeChrome({ availability: state });
    assert.equal(await nanoStatus(c.host), state);
    assert.deepEqual(c.log, [["availability", NANO_OPTIONS]]);
  }
  assert.equal(await nanoStatus(fakeChrome({ availability: new Error("no") }).host), "unavailable");
});

test("opening Nano: the system prompt, the same options, the download progress and the stop signal", async () => {
  const c = fakeChrome();
  const seen = [];
  const signal = new AbortController().signal;
  const base = await openNano({ host: c.host, signal, onProgress: (x) => seen.push(x) });
  assert.equal(base, c.base);
  const [name, options] = c.log[0];
  assert.equal(name, "create");
  assert.deepEqual(options.expectedInputs, NANO_OPTIONS.expectedInputs);
  assert.deepEqual(options.expectedOutputs, NANO_OPTIONS.expectedOutputs);
  assert.deepEqual(options.initialPrompts, [{ role: "system", content: NANO_SYSTEM }]);
  assert.equal(options.signal, signal);
  assert.equal(typeof options.monitor, "function");
  assert.deepEqual(seen, [0.25, 1]);
  const plain = fakeChrome();
  await openNano({ host: plain.host });
  assert.equal("signal" in plain.log[0][1], false);
});

test("writing one function: a fresh copy of the session, the JSON answer, and the copy is always destroyed", async () => {
  const c = fakeChrome({ answers: [JSON.stringify({ code: "function f() { return 1; }" })] });
  assert.equal(await writeCode(c.base, "Write: function f()"), "function f() { return 1; }");
  assert.deepEqual(c.log, [
    ["clone"],
    ["prompt", "Write: function f()", { responseConstraint: CODE_SCHEMA, omitResponseConstraintInput: true }],
    ["destroy"],
  ]);

  const signal = new AbortController().signal;
  const s = fakeChrome({ answers: ['{"code": "function g() {}"}'] });
  assert.equal(await writeCode(s.base, "p", { signal }), "function g() {}");
  assert.deepEqual(s.log[0], ["clone", { signal }]);
  assert.deepEqual(s.log[1][2], { responseConstraint: CODE_SCHEMA, omitResponseConstraintInput: true, signal });
});

test("an answer that is not the expected JSON, or a failed prompt, is an error, and the copy is still destroyed", async () => {
  for (const [answer, pattern] of [["not json", /not JSON/], ['{"text": "x"}', /no code/], ["null", /no code/], [new Error("QuotaExceededError"), /QuotaExceededError/]]) {
    const c = fakeChrome({ answers: [answer] });
    await assert.rejects(writeCode(c.base, "p"), pattern);
    assert.deepEqual(c.log.at(-1), ["destroy"]);
  }
});
