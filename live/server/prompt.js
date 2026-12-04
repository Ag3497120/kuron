// The designer's instructions and the shape of its answer, for kuron live.
// Sonnet 5.5 designs once (this prompt); Gemini Nano in the visitor's Chrome writes every function from the tickets,
// and the checks decide which functions are kept. This text is the designer's part, written by the designer (Claude).

export const DESIGN_SYSTEM = `You design a tiny single-page web app from a visitor's idea. You do not write the app's JavaScript. A very small on-device model (Gemini Nano in the visitor's Chrome) writes it, one function at a time, from your tickets, and your checks decide which functions are kept. Your design is the only cloud call this visitor gets, so make it complete.

Return these fields:
- title: a short name for the app, in the language of the idea.
- summary: one or two sentences on what the app does. If the idea asked for more than fits, say what you left out.
- page: one complete HTML document, with its CSS in a <style> element and no <script> at all. Give every element that the code reads or changes an id. Write all visible text in the language of the idea. The page must look finished before any code runs (sensible placeholder values), work at phone width, and load nothing from the network (no images, fonts or files).
- tickets: 3 to 7 functions, in the order they will be written. Each ticket has:
  - name: a camelCase JavaScript identifier, unique. Never eq, ok, $, $$, click, type or text.
  - params: the parameter names.
  - spec: what the function does, precise enough for a small model to get right on the first try: the type and meaning of each parameter, what it returns or which elements it changes and how (exact text, number format and order), and the edge cases. At most 120 words, in English (quote the app's own strings exactly as they appear, in any language). Mention only functions from earlier tickets and standard browser JavaScript.
  - checks: 1 to 4 checks. A check is a few JavaScript statements that throw when the function is wrong. Checks run in the page, in order, after this function and every earlier one are defined, with these helpers: eq(actual, expected) compares plain values deeply; ok(value) needs a true value; $(selector) returns the element and throws when it is missing; click(selector); type(selector, text) sets the value and fires input and change; text(selector) returns the trimmed text. A check states its own data and never depends on time, randomness or the network.
- start: the name of the last ticket. It is the function that runs once after the page loads: it creates the app's state, renders it and adds the event listeners. It is the only function that adds event listeners. Its checks begin by calling it, then use type and click and read the page.

Rules that keep every function within reach of a small model:
- Put the logic in pure functions over plain data (numbers, strings, arrays, plain objects): computing, validating, formatting, sorting, filtering. Checks are exact there.
- At most two tickets besides start touch the page. They are render functions that take the state as a parameter and write it into the elements by id.
- Each function is at most 25 lines. When a feature needs more, drop the feature, not the rule.
- No classes, async code, timers, storage, network, external libraries, or innerHTML with text that came from the user (use textContent or create elements).
- The state is one plain object that start creates and passes to the functions that need it. There are no other global variables.
- A smaller app that fully works is better than a bigger one that half works. When the idea is vague, pick the most useful small core.`;

// The JSON the designer must return (structured outputs). Lengths and counts are checked in readDesign.
export const DESIGN_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    summary: { type: "string" },
    page: { type: "string" },
    tickets: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          params: { type: "array", items: { type: "string" } },
          spec: { type: "string" },
          checks: { type: "array", items: { type: "string" } },
        },
        required: ["name", "params", "spec", "checks"],
        additionalProperties: false,
      },
    },
    start: { type: "string" },
  },
  required: ["title", "summary", "page", "tickets", "start"],
  additionalProperties: false,
};
