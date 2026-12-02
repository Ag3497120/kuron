// Run once before the changes: what the tool descriptions and the family guide say now.
import { writeFileSync } from "node:fs";
import { shape } from "./lib.mjs";
const here = (n) => new URL("./" + n, import.meta.url);
const D = await import("../../lib/delegate.js");
const { HANDS } = await import("../../lib/hands.js");
const { TOOLS } = await import("../../lib/modules/tools.js");
const { familyGuide } = await import("../../lib/modules/guide.js");
const { CHAT_PROMPT } = await import("../../lib/app/server.js");
writeFileSync(here("snap-delegate-tools.json"), JSON.stringify(shape(D.DELEGATE_TOOLS), null, 1));
writeFileSync(here("snap-hands.json"), JSON.stringify(shape(HANDS), null, 1));
writeFileSync(here("snap-tools.json"), JSON.stringify(shape(TOOLS.filter((t) => !t.name.startsWith("delegate_"))), null, 1));
writeFileSync(here("snap-guide.txt"), familyGuide());
writeFileSync(here("snap-guide-recipes.txt"), familyGuide({ recipes: true }));
writeFileSync(here("snap-protocol.txt"), D.protocol);
writeFileSync(here("snap-chat-prompt.txt"), CHAT_PROMPT);
console.log("snapshots written");
