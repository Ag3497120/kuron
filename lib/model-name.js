// Names and thinking depths of models, in one place: how a name is written, where a model of that name runs, which role
// can use it, how deep a Claude model thinks and how long a call at that depth may take. Plain JavaScript with no
// imports. Every part of kuron that has to tell one kind of model from another asks here, so a name means the same in
// every role.

/* ---------- names ---------- */
// The Claude models the settings offer, in this order; any other name can be written by hand.
export const CLAUDE_MODELS = ["claude-fable-5-2", "claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5", "claude-opus-5-5", "claude-sonnet-5-5"];
// Claude Code's own short names. The model one stands for is Claude Code's to say, and moves when Claude Code is updated.
export const ALIASES = ["fable", "opus", "sonnet", "haiku", "opusplan", "default", "best"];
export const COPILOT_MODELS = ["Microsoft Copilot", "Microsoft 365 Copilot"];
// The makers reached over their own API, named before a colon (lib/llm.js holds their addresses and keys).
export const APIS = ["anthropic", "openai", "gemini", "openrouter", "groq", "lmstudio"];

const PREFIX = new RegExp(`^(codex|${APIS.join("|")}):`, "i");
export const isAlias = (name) => ALIASES.includes(String(name ?? "").trim().toLowerCase().replace(/\[1m\]$/, ""));
export const isClaudeName = (name) => /^claude-/i.test(String(name ?? "").trim()) || isAlias(name);
export const isM365Name = (name) => /^(microsoft 365 copilot|m365-copilot)$/i.test(String(name).trim());
export const isCopilotName = (name) => isM365Name(name) || /^(?:microsoft[ -])?copilot$/i.test(String(name).trim());

// A name as it is kept and passed on: a Claude name or short name in lower case (a [1m] at its end stays), a prefix such
// as codex: in lower case. Everything else is left as it is written: a model on this Mac, Microsoft Copilot.
export function cleanName(name) {
  const s = String(name ?? "").trim();
  if (isClaudeName(s)) return s.toLowerCase();
  return ownPrefix(s) ? s.replace(/^[^:]+/, (p) => p.toLowerCase()) : s.replace(PREFIX, (p) => p.toLowerCase());
}
// Prefixes that modules (lib/addons.js) have taken for their models: word → place. The makers' own words above cannot be taken.
const taken = new Map();
const ownPrefix = (name) => { const w = /^\s*([^:\s/]+):/.exec(String(name ?? ""))?.[1].toLowerCase(); return taken.has(w) ? w : null };
// The name a module's model goes by where it runs: without the module's prefix.
export const unprefixed = (name) => { const s = cleanName(name); return ownPrefix(s) ? s.slice(s.indexOf(":") + 1) : s };

// Where a model of a name runs:
//   claude-code   Claude Code (`claude -p`), logged in: claude-… and the short names
//   codex         the Codex CLI (`codex exec`), logged in: codex:<model>
//   api           a maker's API: anthropic:<model>, openai:<model>, gemini: … lmstudio:
//   copilot       Microsoft Copilot, through the person or Microsoft 365 (lib/copilot.js, lib/m365.js)
//   ollama        anything else: a model on this Mac, served by Ollama (lib/addons/ollama.js)
//   …             a place that a module added, under the prefix it took
export function placeOf(name) {
  if (isClaudeName(name)) return "claude-code";
  if (isCopilotName(name)) return "copilot";
  const own = ownPrefix(name);
  if (own) return taken.get(own);
  const prefix = PREFIX.exec(String(name ?? "").trim())?.[1].toLowerCase();
  return prefix === "codex" ? "codex" : prefix ? "api" : "ollama";
}
// Ollama also has models of its own cloud, whose names end in cloud (qwen3-vl:235b-cloud, glm-4.6:cloud). They are asked
// for the same way, but what they are given leaves this Mac.
export const isOllamaCloud = (name) => placeOf(name) === "ollama" && /[:-]cloud$/i.test(String(name ?? "").trim());

// The places each role of the desktop app can use. A name that runs somewhere else is said to be of no use there; it is
// never handed to Ollama as if it were a model on this Mac.
export const ROLE_PLACES = {
  designer: ["claude-code", "ollama", "copilot"],
  implementer: ["claude-code", "ollama"],
  event: ["claude-code", "codex", "api", "ollama", "copilot"],
  vision: ["claude-code", "codex", "api", "ollama"],
};
export const usable = (role, name) => ROLE_PLACES[role].includes(placeOf(name));
// A module's word on where its models run and which roles can use them (lib/addons.js calls it once for each as it loads).
export function addPlace({ place, prefix = null, roles }) {
  if (prefix != null) {
    if (!/^[a-z][a-z0-9-]*$/.test(prefix) || PREFIX.test(prefix + ":") || taken.has(prefix)) throw Error(`the prefix "${prefix}:" cannot be taken`);
    taken.set(prefix, place);
  }
  for (const [role, places] of Object.entries(ROLE_PLACES)) {
    const has = places.includes(place), can = roles.includes(role);
    if (can && !has) places.push(place);
    if (!can && has) places.splice(places.indexOf(place), 1);
  }
}

/* ---------- the model that answered ---------- */
// Claude Code can answer with another model than the one it was asked for: a safety check gives the request to another
// one, or a model is not open to the account. otherModels gives, of the models that answered, those that are not the one
// asked for. A [1m] or a date at the end of a name does not make it another model. A short name is whichever model Claude
// Code takes it for: `took` is what it said that was; when it did not say, only another family (opus, haiku…) can be told
// apart. Nothing is said of names that are not Claude's.
const plain = (name) => cleanName(name).replace(/\[1m\]$/, "").replace(/-\d{8}$/, "");
export function otherModels(asked, answered, took = null) {
  if (!isClaudeName(asked)) return [];
  const known = isAlias(asked) && took && !isAlias(took) ? took : asked, want = plain(known);
  const same = !isAlias(known) ? (m) => plain(m) === want : ["fable", "opus", "sonnet", "haiku"].includes(want) ? (m) => plain(m).includes(want) : () => true;
  return [...new Set(answered)].filter((m) => !same(m));
}

/* ---------- thinking depths (Claude models only) ---------- */
// The words `claude --effort` knows. claude takes any other word without an error and runs at its own default, so a
// word is checked here before kuron keeps it or passes it on.
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
// The depth as claude writes it, or null when the word is not one of them.
export const cleanEffort = (v) => { const s = typeof v === "string" ? v.trim().toLowerCase() : ""; return EFFORTS.includes(s) ? s : null };

// The most seconds one call of a role may take. Deeper thinking takes longer: a limit made for the shallowest depth
// would throw the answer away just when it was asked to think.
//   event: one press played by the event model, all its hands included · write: one answer of a Claude implementer
//   judge: one expectation of a check scenario, as an event but never less than five minutes
const SECONDS = {
  event: { low: 180, medium: 300, high: 600, xhigh: 1200, max: 1800 },
  write: { low: 900, medium: 900, high: 1800, xhigh: 2700, max: 3600 },
};
export function timeLimit(role, effort) {
  const depth = cleanEffort(effort) ?? "low";
  return 1000 * (role === "judge" ? Math.max(300, SECONDS.event[depth]) : SECONDS[role][depth]);
}
