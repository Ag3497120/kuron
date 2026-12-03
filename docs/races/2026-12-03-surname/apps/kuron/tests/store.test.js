const test = require('node:test');
const assert = require('node:assert');
const S = require('../js/store.js');

function mem() { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, m }; }

test('weights', () => {
  assert.equal(S.weightWidth('thin'), 2);
  assert.equal(S.weightWidth('medium'), 5);
  assert.equal(S.weightWidth('thick'), 12);
});

test('svg is cropped to the strokes', () => {
  const svg = S.strokesToSvg([{ w: 6, pts: [[100, 50], [150, 60], [200, 80]] }]);
  assert.match(svg, /^<svg /);
  assert.match(svg, /viewBox="70 20 160 90"/);
  assert.match(svg, /stroke-width="6"/);
  assert.match(svg, /stroke-linecap="round"/);
  assert.equal((svg.match(/<path /g) || []).length, 1);
});

test('single point stroke still draws', () => {
  const svg = S.strokesToSvg([{ w: 3, pts: [[10, 10]] }]);
  assert.match(svg, /<path [^>]*d="M10 10 L10(\.01)? 10"/);
});

test('storage round trip and corrupt data', () => {
  const st = mem();
  assert.deepEqual(S.loadKeeps(st), []);
  const k = [{ id: 'a', kind: 'pen', strokes: [{ w: 6, pts: [[1, 2]] }], age: 'Age 34', note: '', label: 'Handwritten', createdAt: 5 }];
  S.saveKeeps(st, k);
  assert.deepEqual(S.loadKeeps(st), k);
  st.setItem('mySurname.keeps', '{oops');
  assert.deepEqual(S.loadKeeps(st), []);
  st.setItem('mySurname.keeps', '{"a":1}');
  assert.deepEqual(S.loadKeeps(st), []);
});

test('sorting', () => {
  const ks = [{ id: 'b', createdAt: 2 }, { id: 'a', createdAt: 1 }, { id: 'c', createdAt: 3 }];
  assert.deepEqual(S.sortKeeps(ks, 'newest').map(k => k.id), ['c', 'b', 'a']);
  assert.deepEqual(S.sortKeeps(ks, 'oldest').map(k => k.id), ['a', 'b', 'c']);
  assert.deepEqual(ks.map(k => k.id), ['b', 'a', 'c']);
});

test('display age', () => {
  assert.equal(S.displayAge({ age: '  Age 34 ', createdAt: 0 }), 'Age 34');
  const t = new Date(2026, 11, 3, 12).getTime();
  assert.equal(S.formatDate(t), 'Dec 3, 2026');
  assert.equal(S.displayAge({ age: '', createdAt: t }), 'December 2026');
});

test('share link round trip', () => {
  const k = { id: 'x', kind: 'pen', strokes: [{ w: 10, pts: [[1, 2], [3.04, 4]] }], age: 'Age 58', note: '二画目が長い', label: 'Handwritten', createdAt: 123 };
  const url = S.shareUrl('file:///x/index.html#old', k);
  assert.ok(url.startsWith('file:///x/index.html#s='));
  assert.ok(!/[+/=]/.test(url.split('#s=')[1]));
  const back = S.readShareFromHash('#s=' + url.split('#s=')[1]);
  assert.equal(back.kind, 'pen');
  assert.equal(back.age, 'Age 58');
  assert.equal(back.note, '二画目が長い');
  assert.equal(back.label, 'Handwritten');
  assert.deepEqual(back.strokes, [{ w: 10, pts: [[1, 2], [3, 4]] }]);
  const p = S.decodeShare(S.encodeShare({ kind: 'paper', image: 'data:image/png;base64,AAA', age: '', note: '', label: 'From paper', createdAt: 1 }));
  assert.equal(p.image, 'data:image/png;base64,AAA');
  assert.equal(S.decodeShare('***'), null);
  assert.equal(S.decodeShare(''), null);
  assert.equal(S.readShareFromHash('#'), null);
  assert.equal(S.readShareFromHash(''), null);
});
