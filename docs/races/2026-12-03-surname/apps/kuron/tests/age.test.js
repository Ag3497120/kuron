const test = require('node:test');
const assert = require('node:assert');
const S = require('../js/store.js');

test('age falls back to month and year', () => {
  const t = new Date(2026, 11, 3, 12).getTime();
  assert.equal(S.displayAge({ age: '', createdAt: t }), 'December 2026');
  assert.equal(S.displayAge({ age: '   ', createdAt: new Date(2031, 0, 9).getTime() }), 'January 2031');
  assert.equal(S.displayAge({ age: ' Age 34 ', createdAt: t }), 'Age 34');
  assert.equal(S.formatDate(t), 'Dec 3, 2026');
});
