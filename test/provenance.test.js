import test from "node:test";
import assert from "node:assert/strict";

test("every place that carries meaning is listed with its source, and quotes are looked up in what the person said", async () => {
  const { check, report, sites } = await import("../lib/provenance.js");
  const data = {
    screens: [{ name: "Home", parts: [
      { kind: "heading", text: "Fold guide", from: "said: Make a paper crane" },
      { kind: "button", label: "Next", intent: "next step", from: "said: steps go forward and back" },
      { kind: "button", label: "Share", intent: "share", from: "added: people like to show what they made" },
      { kind: "metric", label: "Calories" },
      { kind: "divider" },
    ] }],
    values: {
      page: '<h2 data-from="said: crane">Crane</h2><button data-intent="stuck" data-from="said: I\'m stuck">Help</button><div data-live-style="left:{tilt.x}px">o</div><p>plain text</p>',
      maze: { bodies: [{ id: "ball", from: "part: phys.marble" }, { id: "wall" }] },
    },
    sources: [{ rule: "stuck gives a simpler explanation", from: "said: you can say 'help me'" }, { rule: "sound", from: "maybe" }],
  };
  const said = "Make a paper crane: the app shows each fold, steps go forward and back, and you can say “I'm stuck” to get a simpler explanation.";
  const r = check(data, said, (id) => id === "phys.marble");
  const by = Object.fromEntries(r.rows.map((x) => [x.where, x.state]));
  assert.equal(by['screen "Home" part 1'], "said");
  assert.equal(by['screen "Home" part 2'], "said");
  assert.equal(by['screen "Home" part 3'], "added");
  assert.equal(by['screen "Home" part 4'], "none");
  assert.ok(!Object.keys(by).some((k) => k === 'screen "Home" part 5'), "a divider carries no meaning");
  assert.equal(by['page "page" <h2>'], "said");
  assert.equal(by['page "page" <button>'], "said", "quotes match across quote marks and punctuation");
  assert.equal(by['page "page" <div>'], "none", "a live binding carries meaning");
  assert.ok(!sites(data).some((x) => x.what === "plain text"));
  assert.equal(by['stage "maze" body ball'], "part");
  assert.equal(by['stage "maze" body wall'], "none");
  assert.equal(by["brief rule 1"], "said-not-found", "the person never wrote 'help me'");
  assert.equal(by["brief rule 2"], "unreadable");
  const text = report(r);
  assert.match(text, /Quoted, but the person never said it/);
  assert.match(text, /No source:\n- screen "Home" part 4: metric Calories/);
});
