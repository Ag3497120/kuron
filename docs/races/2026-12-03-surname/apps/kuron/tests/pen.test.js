const test = require('node:test');
const assert = require('node:assert');

function fakeCanvas() {
  const handlers = {};
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  return {
    style: {}, width: 0, height: 0, handlers,
    getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 400, height: 200 }),
    addEventListener: (n, f) => { handlers[n] = f; },
    setPointerCapture: () => {}, releasePointerCapture: () => {}
  };
}
function ev(type, x, y, id = 1, pointerType = 'pen') {
  return { type, clientX: x, clientY: y, pointerId: id, pointerType, preventDefault() {}, pressure: 0.5 };
}

test('records strokes, weight, undo, clear and palm rejection', () => {
  globalThis.window = globalThis.window || { devicePixelRatio: 2, addEventListener() {} };
  const { createPen } = require('../js/pen.js');
  const c = fakeCanvas();
  let changes = 0;
  const pen = createPen(c, { onChange: () => { changes++; } });
  assert.equal(c.style.touchAction, 'none');
  assert.ok(pen.isEmpty());
  pen.setWeight('thick');
  c.handlers.pointerdown(ev('pointerdown', 20, 30));
  c.handlers.pointermove(ev('pointermove', 60, 70));
  c.handlers.pointermove(ev('pointermove', 100, 90));
  c.handlers.pointerup(ev('pointerup', 100, 90));
  assert.equal(changes, 1);
  let s = pen.getStrokes();
  assert.equal(s.length, 1);
  assert.equal(s[0].w, 12);
  assert.deepEqual(s[0].pts[0], [10, 10]);
  assert.deepEqual(s[0].pts[s[0].pts.length - 1], [90, 70]);
  s[0].pts.length = 0;
  assert.ok(pen.getStrokes()[0].pts.length >= 3);
  c.handlers.pointerdown(ev('pointerdown', 50, 50, 2, 'touch'));
  c.handlers.pointermove(ev('pointermove', 80, 80, 2, 'touch'));
  c.handlers.pointerup(ev('pointerup', 80, 80, 2, 'touch'));
  assert.equal(pen.getStrokes().length, 1);
  pen.setWeight('thin');
  c.handlers.pointerdown(ev('pointerdown', 200, 100, 3));
  c.handlers.pointerup(ev('pointerup', 200, 100, 3));
  assert.equal(pen.getStrokes().length, 2);
  assert.equal(pen.getStrokes()[1].w, 2);
  pen.undo();
  assert.equal(pen.getStrokes().length, 1);
  pen.clear();
  assert.ok(pen.isEmpty());
  assert.ok(changes >= 4);
});
