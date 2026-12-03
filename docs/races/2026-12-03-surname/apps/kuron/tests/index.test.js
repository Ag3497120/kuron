const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');

test('ids the app relies on exist', () => {
  const ids = ['tabs','count','main','tab-write','tab-import','tab-side','weights','grid-toggle','undo','start-over','pad','pad-guide','pad-prompt','pad-canvas','write-age','write-note','keep-write','pick','choose-photo','file','import-result','show-cleaned','show-original','preview','preview-canvas','ink-value','ink','import-age','import-note','keep-import','side-head','total','order-newest','order-oldest','cards','empty','empty-write','empty-import','detail','detail-label','detail-close','detail-art','detail-age','detail-note','detail-when','detail-copy','detail-save','detail-delete','shared','shared-art','shared-age','shared-label','shared-note','shared-write','shared-save','toast'];
  for (const id of ids) assert.match(html, new RegExp('id="' + id + '"'), id);
});

test('texts and tabs', () => {
  for (const t of ['My Surname', 'The writing you do most in life, kept as it is and compared over time', 'Import from paper', 'Side by side (', 'Write your surname here', 'e.g. Age 34', 'e.g. I tend to make the second stroke a bit long', 'Keep this writing', 'Choose a photo', 'Shared surname writing', 'Write my own surname', 'Copy share link', 'Delete this writing', 'Nothing kept yet', 'Try writing']) assert.ok(html.includes(t), t);
  for (const w of ['thin', 'medium', 'thick']) assert.match(html, new RegExp('data-weight="' + w + '"'));
  for (const t of ['write', 'import', 'side']) assert.match(html, new RegExp('data-tab="' + t + '"'));
  assert.ok(!/>\s*Clear\s*</.test(html), 'no Clear button');
});

test('scripts in order, nothing external', () => {
  const srcs = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(srcs, ['js/store.js', 'js/clean.js', 'js/pen.js', 'js/app.js']);
  assert.ok(!/type="module"/.test(html));
  assert.ok(!/https?:\/\//.test(html.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, '')));
  assert.ok(!/https?:\/\//.test(css.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')));
  assert.ok(css.includes('#d0452f'));
  assert.ok(/\[hidden\]/.test(css));
});
