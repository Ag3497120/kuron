import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const renderer = readFileSync(new URL("../../web/face.js", import.meta.url), "utf8");
function makeRenderer(JSDOM, screen) {
  const dom = new JSDOM("<main></main>", { runScripts: "outside-only" });
  // Only Kuron's trusted renderer executes here. Candidate screens are JSON data.
  try {
    const w = dom.window;
    w.eval(renderer);
    const root = w.document.querySelector("main");
    const face = w.KuronFace.createFace({ root, T: (k) => k, onPress: () => {} });
    const ir = w.KuronFace.faceIR({ name: "Kuron", screens: [screen] });
    return {
      close: () => w.close(),
      render(state) {
        face.set({ ir, state });
        return root;
      },
    };
  } catch (e) {
    dom.window.close();
    throw e;
  }
}

function fields(n) {
  if (n.nodeType === 3) return { text: n.textContent };
  return {
    tag: n.nodeName,
    attributes: Object.fromEntries(Array.from(n.attributes, (a) => [a.name, a.value])),
    ...(n.matches("input,select,textarea") ? { value: n.value } : {}),
  };
}

function difference(a, b, path) {
  if (!a || !b)
    return {
      path,
      expected: a ? (a.outerHTML ?? a.textContent).slice(0, 350) : null,
      actual: b ? (b.outerHTML ?? b.textContent).slice(0, 350) : null,
    };
  const expected = fields(a),
    actual = fields(b);
  if (!isDeepStrictEqual(expected, actual)) return { path, expected, actual };
  for (let i = 0; i < Math.max(a.childNodes.length, b.childNodes.length); i++) {
    const result = difference(a.childNodes[i], b.childNodes[i], path + "/" + (i + 1));
    if (result) return result;
  }
}

export async function compareScreen(screen, candidate, states) {
  const { JSDOM } = await import("jsdom");
  let gold, app;
  try {
    gold = makeRenderer(JSDOM, screen);
    app = makeRenderer(JSDOM, candidate);
    for (const [index, state] of states.entries()) {
      const diff = difference(gold.render(state), app.render(state), "screen");
      if (diff) {
        const partIndex = screen.parts.findIndex((part, i) => !isDeepStrictEqual(part, candidate?.parts?.[i]));
        return {
          ...diff,
          stateIndex: index,
          screen: screen.name,
          ...(partIndex >= 0
            ? {
                partIndex,
                expectedPart: screen.parts[partIndex],
                actualPart: candidate?.parts?.[partIndex] ?? null,
              }
            : {}),
        };
      }
    }
    // Bindings that do not affect visible DOM for these fixtures still matter.
    const binding = (s) =>
      s.parts.flatMap((p, i) => [
        ...(p.intent || p.goto ? [[i, p.intent, p.goto]] : []),
        ...(p.row || []).map((r, j) => [i, j, r.intent, r.goto]).filter((x) => x[2] || x[3]),
      ]);
    if (!isDeepStrictEqual(binding(screen), binding(candidate)))
      return { path: "event bindings", expected: binding(screen), actual: binding(candidate) };
  } catch (e) {
    return { screen: screen.name, error: e.message };
  } finally {
    gold?.close();
    app?.close();
  }
  return null;
}
