const test = require('node:test');
const assert = require('node:assert');

function fakeCanvas() {
  const handlers = {};
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  return { style: {}, width: 0, height: 0, handlers, getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 200 }), addEventListener: (n, f) => { handlers[n] = f; }, setPointerCapture: () => {}, releasePointerCapture: () => {} };
}
const ev = (type, x, y, id) => ({ type, clientX: x, clientY: y, pointerId: id, pointerType: 'pen', preventDefault() {} });

test('store widths are 2, 5, 12', () => {
  const S = require('../js/store.js');
  assert.deepEqual(['thin', 'medium', 'thick', 'x'].map(S.weightWidth), [2, 5, 12, 5]);
});

test('pen default widths are 2, 5, 12', () => {
  globalThis.window = globalThis.window || { devicePixelRatio: 1, addEventListener() {} };
  const { createPen } = require('../js/pen.js');
  const c = fakeCanvas();
  const pen = createPen(c, {});
  ['thin', 'medium', 'thick'].forEach((w, i) => {
    pen.setWeight(w);
    c.handlers.pointerdown(ev('pointerdown', 10 + i * 50, 10, i + 1));
    c.handlers.pointerup(ev('pointerup', 10 + i * 50, 10, i + 1));
  });
  assert.deepEqual(pen.getStrokes().map(s => s.w), [2, 5, 12]);
});
