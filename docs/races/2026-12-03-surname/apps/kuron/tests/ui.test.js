const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

test('ui helpers load without a DOM and keep state', () => {
  const S = require('../js/store.js');
  globalThis.MyStore = S;
  const U = require('../js/ui.js');
  assert.equal(globalThis.MyUI, U);
  for (const f of ['toast', 'artFor', 'copyShareLink', 'saveImage', 'showTab', 'save', 'changed', 'onChange']) assert.equal(typeof U[f], 'function', f);
  assert.ok(Array.isArray(U.state.keeps));
  assert.equal(U.state.order, 'newest');
  U.state.keeps.push({ id: 'a', kind: 'pen', strokes: [{ w: 6, pts: [[1, 2]] }], age: 'Age 9', note: '', label: 'Handwritten', createdAt: 1 });
  U.state.order = 'oldest';
  U.save();
  assert.equal(S.loadKeeps(U.storage).length, 1);
  assert.equal(U.storage.getItem('mySurname.order'), 'oldest');
});

test('index loads ui.js before app.js', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const srcs = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(srcs, ['js/store.js', 'js/clean.js', 'js/pen.js', 'js/ui.js', 'js/app.js']);
});
