// One turn of an LLM with hands. The LLM is the system; it acts only through the hands.
//  - claude-…  : Claude Code (`claude -p`) with the hands as an MCP server
//  - codex:…   : the Codex CLI (`codex exec`) with the hands as an MCP server
//  - anthropic:… / openai:… / gemini:… / openrouter:… / groq:… / lmstudio:… : that API's tool calling with the same hands
//  - otherwise : Ollama tool calling with the same hands
// Which of these a name means is told in one place, lib/model-name.js.
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { runClaude, runCodex, provider, apiRequest, imageBlockAnthropic, HOST, NOT_CALLED } from "./llm.js";
import { handsFor } from "./hands.js";
import { ROLE_PROMPTS, contextText } from "./prompts.js";
import { timeLimit } from "./model-name.js";
export { ROLE_PROMPTS };

const BIN = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "kuron.js");

export const ROLE_MODELS = { setup: "compile", request: "compile", event: "cpu" };

// effort: how deep a Claude model thinks (low when it plays a press, medium otherwise, unless the caller says); a press
// may take as long as its depth needs. The other makers' models are asked as before.
// The answer names the models that gave it (models), as chat() in lib/llm.js does. signal: the caller's own stop; the model
// is stopped where it is, whoever's it is, and the turn rejects with an AbortError.
export async function runTurn({ role, model, world, hostUrl, turnId, message, reality = null, images = [], effort = null, signal = null }) {
  let system = ROLE_PROMPTS[role];
  if (role === "event" && reality) system += `\nTHIS RUN SIMULATES THE EXISTING-TECHNOLOGY VERSION, not the ideal one. Find the estimate for this event's intent below and behave as that implementation would: parts built with ordinary code are exact; parts that need a model go wrong about as often and in the way it says; services answer as described; parts that are not possible yet do not work (say so instead of doing them). If no entry fits, use the general note.\nGENERAL: ${reality.cpuNote}\nPER INTENT: ${JSON.stringify(reality.intents || [])}`;
  const prompt = role === "setup" ? `IDEA:\n${message}` : contextText(world, message, role);
  const hands = handsFor(role);
  const t0 = Date.now();
  const p = provider(model);
  if (p.kind === "claude-code") {
    const mcp = { mcpServers: { kuron: { command: process.execPath, args: [BIN, "hands", "--url", hostUrl, "--turn", turnId, "--role", role] } } };
    const depth = effort ?? (role === "event" ? "low" : "medium");
    const args = ["-p", "--model", p.model, "--mcp-config", JSON.stringify(mcp), "--strict-mcp-config", "--tools", "",
      "--allowedTools", hands.map(h => "mcp__kuron__" + h.name).join(","), "--no-session-persistence", "--output-format", "json",
      "--effort", depth, "--system-prompt", system];
    const { out, err, code } = await runClaude(args, prompt, { timeoutMs: role === "event" ? timeLimit("event", depth) : 900000, signal });
    let res = null;
    for (const line of out.split("\n").reverse()) { const l = line.trim(); if (!l.startsWith("{")) continue; try { const d = JSON.parse(l); if (d.type === "result") { res = d; break } } catch { } }
    if (!res) throw new Error("claude: " + (err || out || "exit " + code).slice(-300));
    if (res.is_error) throw new Error("claude: " + String(res.result).slice(0, 300));
    return { text: String(res.result || "").trim(), ms: Date.now() - t0, cost: res.total_cost_usd, turns: res.num_turns, models: Object.keys(res.modelUsage ?? {}) };
  }
  if (p.kind === "codex") {
    // The same hands, served to Codex over MCP and bound to this turn; only that server's tools are approved.
    const config = [`mcp_servers.kuron.command=${JSON.stringify(process.execPath)}`, `mcp_servers.kuron.args=${JSON.stringify([BIN, "hands", "--url", hostUrl, "--turn", turnId, "--role", role])}`, 'mcp_servers.kuron.default_tools_approval_mode="approve"'];
    const text = await runCodex(p, `${system}\nYour hands are the tools of the MCP server named kuron. Use only those tools; never run commands or touch files.\n\n${prompt}`,
      { timeoutMs: role === "event" ? 180000 : 900000, effort: role === "event" ? "low" : "medium", config, images, signal });
    return { text, ms: Date.now() - t0, models: [] };
  }
  const turn = { system, prompt, hands, hostUrl, turnId, images, t0, rounds: role === "event" ? 8 : 24, models: new Set(), signal };
  if (p.kind === "copilot") throw new Error(NOT_CALLED);
  const r = await (p.kind === "anthropic" ? anthropicTurn(p, turn) : p.kind === "openai" ? openaiTurn(p, turn) : ollamaTurn({ model: p.model, ...turn }));
  return { ...r, models: [...turn.models] };
}

const toolText = res => res.content.map(c => c.type === "text" ? c.text : "[image]").join("\n");

// OpenAI-compatible tool calling (OpenAI, Gemini, OpenRouter, Groq, LM Studio, any compatible server).
async function openaiTurn(p, { system, prompt, hands, hostUrl, turnId, images, t0, rounds, models, signal }) {
  const tools = hands.map(h => ({ type: "function", function: { name: h.name, description: h.description, parameters: h.input } }));
  const first = images.length ? [{ type: "text", text: prompt }, ...images.map(d => ({ type: "image_url", image_url: { url: d } }))] : prompt;
  const messages = [{ role: "system", content: system }, { role: "user", content: first }];
  for (let i = 0; i < rounds; i++) {
    const j = await apiRequest(p, { messages, tools }, { signal }); if (j.model) models.add(j.model);
    const m = j.choices?.[0]?.message || {}; messages.push({ role: "assistant", content: m.tool_calls ? (m.content || null) : (m.content ?? ""), ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}) });
    if (!m.tool_calls || !m.tool_calls.length) return { text: String(m.content || "").trim(), ms: Date.now() - t0, turns: i + 1 };
    for (const tc of m.tool_calls) {
      let args = {}; try { args = typeof tc.function.arguments === "string" ? JSON.parse(tc.function.arguments || "{}") : tc.function.arguments || {} } catch { }
      const res = await callHand(hostUrl, turnId, tc.function.name, args);
      messages.push({ role: "tool", tool_call_id: tc.id, content: toolText(res) });
    }
  }
  return { text: "", ms: Date.now() - t0, turns: rounds };
}

// Anthropic Messages API tool use.
async function anthropicTurn(p, { system, prompt, hands, hostUrl, turnId, images, t0, rounds, models, signal }) {
  const tools = hands.map(h => ({ name: h.name, description: h.description, input_schema: h.input }));
  const messages = [{ role: "user", content: [...images.map(imageBlockAnthropic).filter(Boolean), { type: "text", text: prompt }] }];
  for (let i = 0; i < rounds; i++) {
    const j = await apiRequest(p, { max_tokens: 8192, system, messages, tools }, { signal }); if (j.model) models.add(j.model);
    const blocks = j.content || []; messages.push({ role: "assistant", content: blocks });
    const uses = blocks.filter(b => b.type === "tool_use");
    if (!uses.length) return { text: blocks.filter(b => b.type === "text").map(b => b.text).join("").trim(), ms: Date.now() - t0, turns: i + 1 };
    const results = [];
    for (const u of uses) { const res = await callHand(hostUrl, turnId, u.name, u.input || {}); results.push({ type: "tool_result", tool_use_id: u.id, content: toolText(res), ...(res.isError ? { is_error: true } : {}) }) }
    messages.push({ role: "user", content: results });
  }
  return { text: "", ms: Date.now() - t0, turns: rounds };
}

async function ollamaTurn({ model, system, prompt, hands, hostUrl, turnId, images, t0, rounds = 12, models, signal }) {
  const tools = hands.map(h => ({ type: "function", function: { name: h.name, description: h.description, parameters: h.input } }));
  const messages = [{ role: "system", content: system }, { role: "user", content: prompt, ...(images.length ? { images: images.map(i => i.replace(/^data:[^,]+,/, "")) } : {}) }];
  for (let i = 0; i < rounds; i++) {
    const r = await fetch(HOST + "/api/chat", { method: "POST", body: JSON.stringify({ model, messages, tools, stream: false, think: false, options: { temperature: 0.2, num_ctx: 32768 } }), signal });
    const j = await r.json(); if (j.error) throw new Error("local LLM: " + j.error); if (j.model) models.add(j.model);
    const m = j.message; messages.push(m);
    if (!m.tool_calls || !m.tool_calls.length) return { text: (m.content || "").trim(), ms: Date.now() - t0, turns: i + 1 };
    for (const tc of m.tool_calls) {
      const res = await callHand(hostUrl, turnId, tc.function.name, tc.function.arguments || {});
      messages.push({ role: "tool", content: toolText(res) });
    }
  }
  return { text: "", ms: Date.now() - t0, turns: rounds };
}

export async function callHand(hostUrl, turn, name, args) {
  const r = await fetch(hostUrl + "/api/hand", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turn, name, args }) });
  return r.json();
}
