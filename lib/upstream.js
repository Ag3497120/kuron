// Planning: Claude Code (`claude -p`) turns a tried prototype (brief, screens, what the system did) into an implementation plan.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { langName } from "./lang.js";
import { chat, claudeEnv, isClaude, runClaude } from "./llm.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// Model per upstream job: writing a first version must be fast (the goal is "usable in about a minute"),
// revising and planning can afford the default model. Override with KURON_UPSTREAM_MODEL / KURON_WRITE_MODEL.
const WRITE_MODEL = process.env.KURON_WRITE_MODEL || "claude-sonnet-5-5";
const UPSTREAM_MODEL = process.env.KURON_UPSTREAM_MODEL || null;

export function claude(prompt, { cwd = process.cwd(), timeoutMs = 8 * 60 * 1000, onData = () => { }, model = UPSTREAM_MODEL, effort = null } = {}) {
  return new Promise((resolve, reject) => {
    const bin = process.env.KURON_CLAUDE || "claude";
    const args = ["-p", "--output-format", "text", "--tools", "", "--no-session-persistence"];
    if (model) args.push("--model", model);
    if (effort) args.push("--effort", effort);
    const p = spawn(bin, args, { cwd, env: claudeEnv() });
    let out = "", err = "";
    const t = setTimeout(() => { p.kill("SIGTERM"); reject(new Error("upstream_timeout")) }, timeoutMs);
    p.stdout.on("data", d => { out += d; onData(out) });
    p.stderr.on("data", d => { err += d });
    p.on("error", e => { clearTimeout(t); reject(new Error("upstream_missing: " + e.message)) });
    p.on("close", code => { clearTimeout(t); code === 0 ? resolve(out) : reject(new Error("upstream_failed: " + (err || out).slice(-400))) });
    p.stdin.end(prompt);
  });
}

export async function writePlan(specMd, { lang, cwd, model = null, onUsage = () => {}, promptOnly = false } = {}) {
  const ask = promptOnly ? `Reverse this played Kuron prototype into ONE concise local implementation prompt in ${langName(lang || "ja")}. Cover what to render and how the controls change the state. Reference the saved Kuron screen definitions and recorded transitions for exact labels, order, values and bindings. Mark observed contradictions for the owner. Return only the prompt, no source code, estimates or plan.\n\n${specMd}` : `You are the upstream planner for Kuron. Below is the specification of a prototype that is already played by an LLM acting as the system, including real examples of what each action did.
Write PLAN.md in ${langName(lang || "ja")} for turning it into a real implementation:
1. Summary: what the system is and what the prototype proved.
2. For every action step: classify it as ordinary code / needs a model (say which kind) / needs an outside service or data / keep on an LLM; give the reason.
3. Architecture and data model for the real system (tables or types from the state schema).
4. Schedule: ordered work items with an estimate in hours, the riskiest first.
5. Prompts: for each work item, the exact prompt to give a coding agent, as a fenced block, referencing the spec and the golden examples.
6. Acceptance: turn the checks and the examples into the tests the real implementation must pass.
After the plan, include one concise implementation prompt in a fenced block tagged kuron-prompt. It will be saved verbatim for a local implementer. Describe exact screen labels, order, bindings, transitions and limits using the supplied Kuron evidence. Do not generate app code.
Do not use any tools. Reply with the Markdown only.

${specMd}`;
  // Claude Code by default; any other model writes the plan through its own API
  let text;
  if (!model || isClaude(model)) {
    const r=await runClaude(["-p","--tools","","--strict-mcp-config","--setting-sources","","--disable-slash-commands","--no-session-persistence","--output-format","json","--effort","low",...((model || UPSTREAM_MODEL) ? ["--model",model || UPSTREAM_MODEL] : [])],ask);
    if(r.code)throw Error("Reverse planner: "+(r.err || r.out).slice(-400));
    const message=JSON.parse(r.out);
    onUsage({modelUsage:message.modelUsage,turns:message.num_turns,estimatedUSD:message.total_cost_usd});
    if(message.is_error)throw Error(String(message.result).slice(0,400));
    text=message.result;
  } else {
    const result=await chat({model,user:ask,timeoutMs:600000});
    text=result.value;
  }
  if(!String(text||"").trim())throw Error("Empty reverse prompt");
  return String(text).trim()+"\n";
}
