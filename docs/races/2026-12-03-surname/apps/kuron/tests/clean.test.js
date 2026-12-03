const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/clean.js');

const W = 240, H = 120;
const paper = (x) => 200 - Math.max(0, x - 120) * 0.5;
const isInk = (x, y) => y >= 40 && y < 43 && x >= 20 && x < 220;
const isFaint = (x, y) => x >= 30 && x < 33 && y >= 60 && y < 100;
const isMid = (x, y) => x >= 60 && x < 63 && y >= 60 && y < 100;
function img(withMarks) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = paper(x);
    if (withMarks) {
      if (isInk(x, y)) v = v * 0.2;
      else if (isFaint(x, y)) v = v * 0.85;
      else if (isMid(x, y)) v = v * 0.55;
    }
    const i = (y * W + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = Math.round(v); d[i + 3] = 255;
  }
  return d;
}
const px = (r, x, y) => r.data[(y * W + x) * 4];

test('paper and shadow become pure white, ink stays dark', () => {
  const r = C.cleanImage(img(true), W, H, 55);
  assert.equal(r.width, W); assert.equal(r.height, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (isInk(x, y)) assert.ok(px(r, x, y) <= 60, 'ink at ' + x + ',' + y);
    else if (!isFaint(x, y) && !isMid(x, y)) assert.equal(px(r, x, y), 255, 'paper at ' + x + ',' + y);
  }
  assert.equal(px(r, 31, 80), 255);
  assert.equal(r.data[3], 255);
  assert.ok(r.inkCount > 0);
  assert.ok(r.bbox.x0 <= 20 && r.bbox.x1 >= 219 && r.bbox.y0 <= 40);
});

test('darker slider keeps faint marks and darkens', () => {
  const hi = C.cleanImage(img(true), W, H, 100);
  const lo = C.cleanImage(img(true), W, H, 0);
  const mid30 = C.cleanImage(img(true), W, H, 30);
  assert.ok(px(hi, 31, 80) < 255);
  assert.equal(px(lo, 31, 80), 255);
  assert.ok(px(hi, 61, 80) < px(mid30, 61, 80));
  assert.ok(hi.inkCount > lo.inkCount);
});

test('blank paper has no ink', () => {
  const r = C.cleanImage(img(false), W, H, 100);
  assert.equal(r.inkCount, 0);
  assert.equal(r.bbox, null);
});

test('crop rect', () => {
  assert.deepEqual(C.cropRect({ x0: 20, y0: 40, x1: 219, y1: 42 }, 240, 120), { x: 10, y: 30, w: 220, h: 23 });
  assert.deepEqual(C.cropRect({ x0: 0, y0: 0, x1: 239, y1: 119 }, 240, 120), { x: 0, y: 0, w: 240, h: 120 });
});
