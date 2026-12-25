// One name means one thing in every role: how it is written, where it runs, who may use it.
import test from "node:test";
import assert from "node:assert/strict";
import { ALIASES, APIS, CLAUDE_MODELS, ROLE_PLACES, cleanName, isAlias, isClaudeName, otherModels, placeOf, usable } from "../lib/model-name.js";
import { arg, environment, fake, temp } from "./fixtures/host.mjs";

// written · kept as · where it runs · who can use it (designer, implementer, event, vision)
const ALL = [true, true, true, true], NAMES = [
  ["opus", "opus", "claude-code", ALL],
  ["Claude-fable-5-2", "claude-fable-5-2", "claude-code", ALL],
  ["fable", "fable", "claude-code", ALL],
  ["Fable", "fable", "claude-code", ALL],
  ["claude-opus-5-5[1m]", "claude-opus-5-5[1m]", "claude-code", ALL],
  ["Opus[1M]", "opus[1m]", "claude-code", ALL],
  ["claude-opus-5-6", "claude-opus-5-6", "claude-code", ALL],
  ["claude-sonnet-5-6", "claude-sonnet-5-6", "claude-code", ALL],
  ["  claude-haiku-5-5 ", "claude-haiku-5-5", "claude-code", ALL],
  ["qwen3.5:4b", "qwen3.5:4b", "ollama", ALL],
  ["hf.co/Qwen/Qwen4-GGUF:Q4_K_M", "hf.co/Qwen/Qwen4-GGUF:Q4_K_M", "ollama", ALL],
  ["opus-clone:7b", "opus-clone:7b", "ollama", ALL],
  ["codex:gpt-6.1-sol", "codex:gpt-6.1-sol", "codex", [false, false, true, true]],
  ["Codex:GPT-6.1-Sol", "codex:GPT-6.1-Sol", "codex", [false, false, true, true]],
  ["anthropic:claude-opus-5-6", "anthropic:claude-opus-5-6", "api", [false, false, true, true]],
  ["OpenRouter:Meta/Llama", "openrouter:Meta/Llama", "api", [false, false, true, true]],
  ["Microsoft Copilot", "Microsoft Copilot", "copilot", [true, false, true, false]],
  ["Microsoft 365 Copilot", "Microsoft 365 Copilot", "copilot", [true, false, true, false]],
];

test("a name is kept one way, runs in one place, and each role knows whether it can use it", () => {
  for (const [written, kept, place, roles] of NAMES) {
    assert.equal(cleanName(written), kept, written);
    assert.equal(cleanName(kept), kept, "cleaning twice changes nothing");
    assert.equal(placeOf(written), place, written);
    assert.equal(placeOf(kept), place, written);
    assert.equal(isClaudeName(written), place === "claude-code", written);
    assert.deepEqual(["designer", "implementer", "event", "vision"].map((r) => usable(r, written)), roles, written);
  }
  assert.deepEqual(ALIASES, ["fable", "opus", "sonnet", "haiku", "opusplan", "default", "best"]);
  assert.deepEqual(ALIASES.filter((a) => !isAlias(a) || !isClaudeName(a)), []);
  assert.ok(!isAlias("claude-opus-5-6"));
  for (const none of ["", null, undefined, "  "]) assert.equal(cleanName(none), "");
  assert.deepEqual(CLAUDE_MODELS, ["claude-fable-5-2", "claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5", "claude-opus-5-5", "claude-sonnet-5-5"]);
  assert.deepEqual(Object.keys(ROLE_PLACES), ["designer", "implementer", "event", "vision"]);
});

test("every part of kuron that asks whose a name is gets the same answer", async () => {
  const L = await import("../lib/llm.js"), S = await import("../lib/app/server.js"), C = await import("../lib/copilot.js"), M = await import("../lib/m365.js");
  const KIND = { "claude-code": "claude-code", codex: "codex", ollama: "ollama", copilot: "copilot" };
  for (const [written, kept, place] of NAMES) {
    assert.equal(L.isClaude(written), place === "claude-code", written);
    assert.equal(S.isClaudeModel(written), place === "claude-code", written);
    assert.equal(C.isCopilot(written), place === "copilot", written);
    assert.equal(M.isM365(written), written === "Microsoft 365 Copilot", written);
    const p = L.provider(written);
    assert.equal(p.kind, KIND[place] ?? (/^anthropic:/.test(kept) ? "anthropic" : "openai"), written);
    assert.equal(p.model, place === "codex" || place === "api" ? kept.slice(kept.indexOf(":") + 1) : kept, written);
  }
  assert.deepEqual([...Object.keys(L.API_PROVIDERS), "anthropic"].sort(), [...APIS].sort(), "the prefixes and the providers are the same list");
  assert.deepEqual(L.provider("codex:"), { kind: "codex", model: "" }, "codex: alone is whatever model Codex is set to");
  // what lib/modules and other files read from lib/llm.js is still there
  for (const k of ["isClaude", "runClaude", "chat", "readJson", "HOST", "NUM_CTX", "PRESETS", "provider", "DEFAULT_MODEL", "API_PROVIDERS", "apiRequest", "imageBlockAnthropic", "postLines", "hasCommand", "CLAUDE_BIN", "missingFor", "available", "models", "encodeSchema", "runCodex"]) assert.ok(k in L, k);
  await assert.rejects(L.chat({ model: "Microsoft Copilot", user: "x" }), /only through the person/);
  assert.match(await L.missingFor("Microsoft Copilot"), /only through the person/);
  for (const m of ["opus", "Claude-Fable-5-2"]) assert.equal(await L.missingFor(m), null, "kuron dev takes a short name too");
});

test("the writer of a job follows its model's name, and one that runs elsewhere starts no job and is not tried on Ollama", async (t) => {
  const { mkdirSync, writeFileSync } = await import("node:fs"), { join } = await import("node:path");
  environment(t, { KURON_DELEGATE_DIR: temp(t, "jobs") });
  const calls = fake(t, { FAKE_JSON: JSON.stringify({ files: [{ path: "a.mjs", content: "export const a = 1;\n" }] }) });
  const D = await import("../lib/delegate.js"), d = temp(t, "repo");
  mkdirSync(join(d, "src"));
  D.allowCheck(d, "unit", "true", 20);
  const spec = { repo: d, goal: "one", spec: "a is 1", files: [{ path: "a.mjs", create: true }], check: "unit" };
  for (const model of ["codex:gpt-6.1-sol", "anthropic:claude-opus-5-6", "Microsoft Copilot"]) assert.throws(() => D.createJob({ ...spec, model }), new RegExp("model: " + model + " cannot write a job"));
  // a short name and a capital letter used to go to Ollama from here
  for (const [model, given] of [["Opus", "opus"], ["Claude-Fable-5-2", "claude-fable-5-2"]]) {
    const job = D.createJob({ ...spec, model });
    await D.runJob(job.id, { poll: 20 });
    assert.equal(D.status(job.id).state, "passed", JSON.stringify(D.status(job.id)));
    assert.equal(arg(calls().at(-1), "--model"), given);
    D.undo(job.id);
  }
  // Ollama is asked for a model on this Mac (nothing answers here, so the job says so)
  const local = D.createJob({ ...spec, model: "qwen3.5:4b" }), n = calls().length;
  await D.runJob(local.id, { poll: 20 });
  assert.equal(D.status(local.id).state, "needs-cloud");
  assert.match(D.status(local.id).needs.reason, /did not answer/);
  assert.equal(calls().length, n, "claude was not run for it");
  // a job kept from before with such a name says what is wrong instead of asking Ollama for it
  const old = D.createJob({ ...spec, model: "qwen3.5:4b" }), file = join(process.env.KURON_DELEGATE_DIR, "jobs", old.id, "job.json");
  writeFileSync(file, JSON.stringify({ ...D.readJob(old.id), model: "codex:gpt-6.1-sol" }));
  await D.runJob(old.id, { poll: 20 });
  assert.match(D.status(old.id).needs.reason, /codex:gpt-6.1-sol cannot write a job/);
});

test("a model that answered is told from the one asked for, and the same one is not taken for another", () => {
  // asked · answered · what claude said the short name stands for · those that are another model
  for (const [asked, answered, took, other] of [
    ["claude-opus-5-6", ["claude-opus-5-6"], null, []],
    ["claude-opus-5-6", ["claude-opus-5-6", "claude-opus-5-5", "claude-opus-5-5"], null, ["claude-opus-5-5"]],
    ["claude-fable-5-2", ["Claude-fable-5-2"], null, []],
    ["claude-opus-4-6[1m]", ["claude-opus-4-6"], null, []],
    ["claude-haiku-4-5", ["claude-haiku-4-5-20251001"], null, []],
    ["claude-haiku-4-5-20251001", ["claude-haiku-4-5"], null, []],
    ["claude-opus-5", ["claude-opus-5-5"], null, ["claude-opus-5-5"]],
    ["opus", ["claude-opus-5-5"], "claude-opus-5-5", []],
    ["opus", ["claude-opus-4-8"], "claude-opus-5-5", ["claude-opus-4-8"]],
    ["best", ["claude-sonnet-5-5"], "claude-opus-5-5", ["claude-sonnet-5-5"]],
    ["haiku", ["claude-haiku-5-5", "claude-opus-5-5"], null, ["claude-opus-5-5"]],
    ["best", ["claude-opus-5-5"], null, []],
    ["qwen3.5:4b", ["qwen3.5:4b-instruct"], null, []],
    ["codex:gpt-6.1-sol", ["gpt-6.1"], null, []],
    ["claude-opus-5-6", [], null, []],
  ]) assert.deepEqual(otherModels(asked, answered, took), other, asked + " → " + answered.join(", "));
});
