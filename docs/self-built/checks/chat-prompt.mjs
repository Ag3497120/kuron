// Check: the designer's instructions in the desktop app (CHAT_PROMPT in lib/app/server.js) read word for word as
// chat-prompt.txt.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { CHAT_PROMPT } = await import("../../lib/app/server.js");
assert.equal(CHAT_PROMPT, readFileSync(new URL("./chat-prompt.txt", import.meta.url), "utf8").trimEnd());
console.log("chat-prompt: ok");
