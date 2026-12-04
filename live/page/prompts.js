// What Gemini Nano (Chrome's on-device model) is told, and the shape of its answer, for kuron live.
// Nano writes one function per ticket from the design Sonnet made; the checks in the ticket decide what is kept.
// This text is the designer's part, written by the designer (Claude).

export const NANO_SYSTEM = `You write one JavaScript function for a small web page. Reply with JSON: {"code": "<the function>"}.
Rules:
- The code is exactly one function declaration, function NAME(PARAMS) { ... }, with the name and parameters you are given.
- Plain browser JavaScript only. No import, export, async, timers, storage, network, classes, or code outside the function. Every loop must end.
- You may call the earlier functions you are told about. Do not write them again.
- Reach the page only through the elements listed under Page elements, by their id.
- Do exactly what the description says, with the same text, numbers and formats. The checks must pass.`;

// The same options go to availability() and create(), as Chrome asks. Specs are English; the app's own strings may be
// Japanese (the two languages this page is written for; Chrome also takes es, de and fr).
export const NANO_OPTIONS = {
  expectedInputs: [{ type: "text", languages: ["en", "ja"] }],
  expectedOutputs: [{ type: "text", languages: ["en", "ja"] }],
};

// The answer Nano must give (Chrome's responseConstraint).
export const CODE_SCHEMA = {
  type: "object",
  properties: { code: { type: "string" } },
  required: ["code"],
  additionalProperties: false,
};
