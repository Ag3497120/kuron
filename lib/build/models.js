import { HANDS } from "../hands.js";
import { readJob } from "./store.js";
import { HOST, NUM_CTX } from "../llm.js";

// After a DOM mismatch, constrain field names and types to the recorded part shapes.
function shapeOf(value) {
  if (Array.isArray(value)) {
    const variants = [...new Set(value.map((v) => JSON.stringify(shapeOf(v))))].map((v) => JSON.parse(v));
    return { type: "array", items: variants.length > 1 ? { anyOf: variants } : variants[0] || {} };
  }
  if (value && typeof value === "object") {
    const properties = Object.fromEntries(
      Object.entries(value).map(([key, v]) => [key, key === "kind" ? { type: "string", enum: [v] } : shapeOf(v)]),
    );
    return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
  }
  return { type: value === null ? "null" : typeof value };
}

export async function localCode(model, reference) {
  const packet = readJob(reference);
  const url = new URL(HOST);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    throw Error("Build requires a loopback Ollama endpoint");
  const request = async (path, body) => {
    const r = await fetch(new URL(path, url), {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(300000),
    });
    const j = await r.json();
    if (!r.ok || j.error) throw Error("Ollama: " + (j.error || r.status));
    return j;
  };
  const info = await request("/api/show", { model });
  if (info.remote_host || info.remote_model || /:cloud$|-cloud(?:$|:)/.test(model))
    throw Error("Select an installed local model");
  const schema =
    packet.kind === "screen"
      ? packet.correction
        ? shapeOf(packet.reference)
        : HANDS.find((h) => h.name === "define_screen").input
      : { type: "object", required: ["body"], properties: { body: { type: "string" } } };
  const r = await request("/api/chat", {
    model,
    stream: false,
    format: schema,
    messages: [
      { role: "system", content: packet.protocol },
      { role: "user", content: JSON.stringify({ ...packet, protocol: undefined }) },
    ],
    options: { temperature: 0, num_ctx: NUM_CTX, num_predict: 4096 },
    think: false,
  });
  let content;
  try {
    content = JSON.parse(r.message.content);
  } catch {
    content = null;
  }
  return {
    value: packet.kind === "screen" ? content : content?.body,
    usage: { inputTokens: r.prompt_eval_count, outputTokens: r.eval_count },
  };
}
