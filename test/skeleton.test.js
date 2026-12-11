import test from "node:test";
import assert from "node:assert/strict";

test("a skeleton keeps only what the stage can draw, marks every part as the skeleton's, and needs an empty stage", async () => {
  const { normalize, emptyStage } = await import("../lib/skeleton.js");
  const sk = normalize({
    name: "Quiz night", lang: "en",
    screens: [
      { name: "Host", device: "big screen", frame: "panel", parts: [
        { kind: "heading", text: "Question 1", from: "said: one big screen shows questions" },
        { kind: "button", label: "Next question", from: "added: the host moves on" },
        { kind: "rocket", text: "?" },
        { kind: "input", label: "Team name" },
      ] },
      { name: "Player", device: "phone", frame: "hologram", parts: [{ kind: "button", text: "BUZZ", intent: "buzz", from: "said: each player's phone is a buzzer" }] },
      { name: "Empty", device: "x", frame: "phone", parts: [{ kind: "nothing" }] },
    ],
  });
  assert.equal(sk.screens.length, 2, "a screen with nothing drawable is left out");
  const host = sk.screens[0];
  assert.deepEqual(host.parts.map((p) => p.kind), ["heading", "button", "input"]);
  assert.ok(host.parts.every((p) => p.skeleton === true));
  assert.equal(host.parts[1].intent, "Next question", "a button without an intent presses its label");
  assert.equal(host.parts[2].name, "team_name");
  assert.equal(sk.screens[1].frame, "phone", "an unknown frame falls back to phone");
  assert.equal(normalize({ screens: "no" }), null);
  assert.equal(emptyStage({ screens: [], values: { note: "plain" } }), true);
  assert.equal(emptyStage({ screens: [], values: { p: "<div>page</div>" } }), false);
  assert.equal(emptyStage({ screens: [{ name: "a", parts: [] }] }), false);
});

test("a skeleton button shows its label when the model gave no text", async () => {
  const { normalize } = await import("../lib/skeleton.js");
  const sk = normalize({ name: "x", screens: [{ name: "a", device: "phone", frame: "phone", parts: [{ kind: "button", label: "保存", from: "added: why" }] }] });
  assert.equal(sk.screens[0].parts[0].text, "保存");
  assert.equal(sk.screens[0].parts[0].intent, "保存");
});
