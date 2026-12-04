import { NANO_SYSTEM, NANO_OPTIONS, CODE_SCHEMA } from "./prompts.js";

export async function nanoStatus(host = globalThis) {
  const LM = host.LanguageModel;
  if (!LM || typeof LM.availability !== "function") return "unsupported";
  try {
    return await LM.availability(NANO_OPTIONS);
  } catch {
    return "unavailable";
  }
}

export async function openNano({ onProgress, signal, host = globalThis } = {}) {
  const options = { ...NANO_OPTIONS, initialPrompts: [{ role: "system", content: NANO_SYSTEM }] };
  options.monitor = (m) => m.addEventListener("downloadprogress", (e) => onProgress && onProgress(e.loaded));
  if (signal) options.signal = signal;
  return await host.LanguageModel.create(options);
}

export async function writeCode(base, prompt, { signal } = {}) {
  const session = signal ? await base.clone({ signal }) : await base.clone();
  try {
    const options = { responseConstraint: CODE_SCHEMA, omitResponseConstraintInput: true };
    if (signal) options.signal = signal;
    const raw = await session.prompt(prompt, options);
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("the answer was not JSON");
    }
    if (!parsed || typeof parsed !== "object" || typeof parsed.code !== "string") {
      throw new Error("the answer had no code");
    }
    return parsed.code;
  } finally {
    session.destroy();
  }
}
