'use strict';
/* My Surname — keep the handwriting of your own name and compare it over time.
   No libraries, no server. Everything lives in this browser (IndexedDB). */

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

const INKS = { sumi: '#1a1916', blue: '#1f2d4d', sepia: '#5b3a22', vermilion: '#b8382a' };
const BG = { white: '#ffffff', paper: '#f3ecdf', night: '#1f1e1c' };
const CAPTION = { white: '#8f877b', paper: '#8b8174', night: '#8f887d' };
const NIGHT_INK = '#ece5d6';
const SERIF = '"Hiragino Mincho ProN", "Yu Mincho", "Iowan Old Style", Palatino, Georgia, serif';
const DPR = () => Math.min(window.devicePixelRatio || 1, 3);
const PAD = { w: 1000, h: 420 }; // logical size of the writing box

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
// Always English, whatever the iPad's region is set to.
const fmtDate = (t) => new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'long', day: 'numeric' }).format(t);
const fmtMonth = (t) => new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'long' }).format(t);
const ageLabel = (e) => {
  const a = (e.age || '').trim();
  return /^\d{1,3}$/.test(a) ? `Age ${a}` : a;
};
// The heading for a kept writing: its age or time, or else the month it was kept.
const headingFor = (e) => ageLabel(e) || fmtMonth(e.created);
function mkCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

/* =====================================================================
   Storage (IndexedDB, with an in-memory fallback)
   ===================================================================== */
const Store = (() => {
  let dbp;
  let warned = false;
  const mem = new Map();
  function open() {
    if (!dbp) {
      dbp = new Promise((res) => {
        try {
          const rq = indexedDB.open('surname', 1);
          rq.onupgradeneeded = () => rq.result.createObjectStore('entries', { keyPath: 'id' });
          rq.onsuccess = () => res(rq.result);
          rq.onerror = rq.onblocked = () => res(null);
        } catch (_) { res(null); }
      });
    }
    return dbp;
  }
  function run(mode, fn) {
    return open().then((db) => new Promise((res, rej) => {
      if (!db) return rej(new Error('no db'));
      const tx = db.transaction('entries', mode);
      const rq = fn(tx.objectStore('entries'));
      tx.oncomplete = () => res(rq && rq.result);
      tx.onerror = tx.onabort = () => rej(tx.error);
    }));
  }
  return {
    async all() {
      try { return (await run('readonly', (s) => s.getAll())) || []; }
      catch (_) { return [...mem.values()]; }
    },
    async put(e) {
      mem.set(e.id, e);
      try { await run('readwrite', (s) => s.put(e)); }
      catch (_) {
        if (!warned) toast('This browser won’t keep writings after closing — use Share to save them.');
        warned = true;
      }
    },
    async del(id) {
      mem.delete(id);
      try { await run('readwrite', (s) => s.delete(id)); } catch (_) { /* memory only */ }
    },
  };
})();

const FIELDS = ['id', 'created', 'kind', 'dir', 'w', 'h', 'weight', 'strokes', 'blob', 'ink', 'bg', 'age', 'note', 'showDate'];
const clean = (e) => {
  const o = {};
  for (const k of FIELDS) if (e[k] !== undefined) o[k] = e[k];
  return o;
};

let entries = []; // oldest first

/* =====================================================================
   Navigation: one main screen with three tabs, plus a detail screen
   ===================================================================== */
let screen = 'main';
let tab = 'write';

function showScreen(id) {
  if (screen === 'view' && id !== 'view') stopReplay();
  screen = id;
  $$('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  window.scrollTo(0, 0);
  if (id === 'main') showTab(tab);
}
function showTab(name) {
  tab = name;
  $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  $$('.panel').forEach((p) => p.classList.toggle('on', p.id === 'tab-' + name));
  if (name === 'write') requestAnimationFrame(layoutPad);
  if (name === 'paper') requestAnimationFrame(layoutStage);
  if (name === 'compare') renderCompare();
}
$$('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

window.addEventListener('popstate', () => { if (screen === 'view') showScreen('main'); });
$('#backBtn').addEventListener('click', () => {
  if (history.state && history.state.view) history.back();
  else showScreen('main');
});
history.replaceState(null, '');

window.addEventListener('resize', () => {
  if (screen !== 'main') return;
  if (tab === 'write') layoutPad();
  if (tab === 'paper') layoutStage();
});

function updateCount() { $('#count').textContent = entries.length; }

/* =====================================================================
   Pen strokes — shared drawing routines
   Points are [x, y, pressure, t] in logical units.
   ===================================================================== */
const pw = (p) => 0.35 + Math.sqrt(Math.max(0, p));

function drawStroke(ctx, pts, n, tf, weight) {
  const X = (q) => (q[0] - tf.bx) * tf.s + tf.ox;
  const Y = (q) => (q[1] - tf.by) * tf.s + tf.oy;
  const w = weight * tf.s;
  if (n <= 0) return;
  const p0 = pts[0];
  ctx.beginPath();
  ctx.arc(X(p0), Y(p0), (w * pw(p0[2])) / 2, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 1; i < n; i++) {
    const a = pts[i - 1], b = pts[i];
    ctx.lineWidth = w * pw((a[2] + b[2]) / 2);
    ctx.beginPath();
    if (i === 1) {
      ctx.moveTo(X(a), Y(a));
      ctx.lineTo((X(a) + X(b)) / 2, (Y(a) + Y(b)) / 2);
    } else {
      const z = pts[i - 2];
      ctx.moveTo((X(z) + X(a)) / 2, (Y(z) + Y(a)) / 2);
      ctx.quadraticCurveTo(X(a), Y(a), (X(a) + X(b)) / 2, (Y(a) + Y(b)) / 2);
    }
    ctx.stroke();
  }
  if (n >= 2) {
    const a = pts[n - 2], b = pts[n - 1];
    ctx.lineWidth = w * pw(b[2]);
    ctx.beginPath();
    ctx.moveTo((X(a) + X(b)) / 2, (Y(a) + Y(b)) / 2);
    ctx.lineTo(X(b), Y(b));
    ctx.stroke();
  }
}
function inkStyle(ctx, color) {
  ctx.fillStyle = ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

const boundsCache = new WeakMap();
function penBounds(e) {
  if (boundsCache.has(e)) return boundsCache.get(e);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of e.strokes) for (const p of s) {
    if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
    if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
  }
  const pad = e.weight * 1.4;
  const b = { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
  boundsCache.set(e, b);
  return b;
}

const tlCache = new WeakMap();
function timeline(e) {
  if (tlCache.has(e)) return tlCache.get(e);
  let T = 0, lastT = null;
  const tl = e.strokes.map((pts) => {
    const t0 = pts[0][3];
    if (lastT !== null) T += clamp(t0 - lastT, 120, 380);
    let prev = 0;
    const arr = pts.map((p) => { prev = Math.max(prev, p[3] - t0); return T + prev; });
    T = arr[arr.length - 1];
    lastT = pts[pts.length - 1][3];
    return arr;
  });
  const r = { tl, total: T };
  tlCache.set(e, r);
  return r;
}

/* =====================================================================
   Card rendering
   ===================================================================== */
const assets = new Map(); // photo entry id → HTMLImageElement

function blobToImage(blob) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { res(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    img.onerror = rej;
    img.src = url;
  });
}
async function ensureAssets(list) {
  await Promise.all(list.filter((e) => e.kind === 'photo' && !assets.has(e.id)).map(async (e) => {
    try { assets.set(e.id, await blobToImage(e.blob)); } catch (_) { /* skip broken */ }
  }));
}

function inkBox(e) {
  if (e.kind === 'pen') { const b = penBounds(e); return { w: b.x1 - b.x0, h: b.y1 - b.y0 }; }
  if (e.kind === 'photo') { const img = assets.get(e.id); return img ? { w: img.width, h: img.height } : { w: 3, h: 2 }; }
  // overlay: every writing scaled to the same height
  const ar = Math.max(...e.items.map((it) => { const b = inkBox(it); return b.w / b.h; }));
  return { w: 1000 * ar, h: 1000 };
}

function drawInk(ctx, e, x, y, s, color, progress) {
  if (e.kind === 'pen') {
    const b = penBounds(e);
    const tf = { s, ox: x, oy: y, bx: b.x0, by: b.y0 };
    ctx.save();
    inkStyle(ctx, color || INKS.sumi);
    if (progress == null) {
      for (const pts of e.strokes) drawStroke(ctx, pts, pts.length, tf, e.weight);
    } else {
      const { tl } = timeline(e);
      e.strokes.forEach((pts, i) => {
        let n = 0;
        while (n < pts.length && tl[i][n] <= progress) n++;
        drawStroke(ctx, pts, n, tf, e.weight);
      });
    }
    ctx.restore();
  } else if (e.kind === 'photo') {
    const img = assets.get(e.id);
    if (!img) return;
    const w = img.width * s, h = img.height * s;
    if (!color) { ctx.drawImage(img, x, y, w, h); return; }
    const t = mkCanvas(Math.ceil(w), Math.ceil(h));
    const tc = t.getContext('2d');
    tc.drawImage(img, 0, 0, w, h);
    tc.globalCompositeOperation = 'source-in';
    tc.fillStyle = color;
    tc.fillRect(0, 0, t.width, t.height);
    ctx.drawImage(t, x, y);
  }
}

let grain;
function grainCanvas() {
  if (grain) return grain;
  grain = mkCanvas(220, 220);
  const g = grain.getContext('2d');
  const id = g.createImageData(220, 220);
  for (let i = 0; i < id.data.length; i += 4) {
    const dark = Math.random() < 0.5;
    id.data[i] = id.data[i + 1] = id.data[i + 2] = dark ? 90 : 255;
    id.data[i + 3] = Math.random() * (dark ? 14 : 20);
  }
  g.putImageData(id, 0, 0);
  return grain;
}

function inkColorFor(e, item) {
  if (e.bg === 'night') return NIGHT_INK;
  if (e.ink === 'original') return item.kind === 'photo' ? null : INKS.sumi;
  return INKS[e.ink] || INKS.sumi;
}

function overlayCaption(e) {
  const ys = e.items.map((it) => new Date(it.created).getFullYear());
  const a = Math.min(...ys), b = Math.max(...ys);
  return `${e.items.length} writings · ${a === b ? a : `${a} – ${b}`}`;
}

function renderCard(canvas, e, opts = {}) {
  const long = opts.long || 1800;
  const box = inkBox(e);
  const land = box.w / box.h >= 1;
  const W = land ? long : Math.round(long * 2 / 3);
  const H = land ? Math.round(long * 2 / 3) : long;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const bg = (BG[e.bg] || e.bg === 'none') ? e.bg : 'white';
  const short = Math.min(W, H);
  if (bg !== 'none') {
    ctx.fillStyle = BG[bg];
    ctx.fillRect(0, 0, W, H);
    if (bg !== 'white') {
      ctx.save();
      ctx.globalAlpha = bg === 'night' ? 0.5 : 1;
      ctx.fillStyle = ctx.createPattern(grainCanvas(), 'repeat');
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  const caption = opts.caption !== false && bg !== 'none';
  const left = e.kind === 'overlay' ? '' : [ageLabel(e), e.note].filter(Boolean).join(' — ');
  const right = e.showDate ? (e.kind === 'overlay' ? overlayCaption(e) : fmtDate(e.created)) : '';
  const showCap = caption && (left || right);
  const m = short * (bg === 'none' ? 0.05 : opts.margin || 0.13);
  const bottom = showCap ? m * 1.3 : m;
  const area = { x: m, y: m, w: W - 2 * m, h: H - m - bottom };
  const s = Math.min(area.w / box.w, area.h / box.h);
  const ox = area.x + (area.w - box.w * s) / 2;
  const oy = area.y + (area.h - box.h * s) / 2;

  if (e.kind === 'overlay') {
    ctx.save();
    ctx.globalAlpha = clamp(1.9 / e.items.length, 0.12, 0.75);
    for (const it of e.items) {
      const b = inkBox(it);
      const ss = (box.h * s) / b.h;
      drawInk(ctx, it, ox + (box.w * s - b.w * ss) / 2, oy, ss, inkColorFor(e, it));
    }
    ctx.restore();
  } else {
    drawInk(ctx, e, ox, oy, s, inkColorFor(e, e), opts.progress);
  }

  if (showCap) {
    const fs = Math.round(short * 0.03);
    ctx.fillStyle = CAPTION[bg];
    ctx.textBaseline = 'alphabetic';
    const y = H - m * 0.62;
    if (left) {
      ctx.textAlign = 'left';
      ctx.font = `${fs}px ${SERIF}`;
      ctx.fillText(left, m, y, right ? W * 0.55 : W - 2 * m);
    }
    if (right) {
      ctx.textAlign = 'right';
      ctx.font = `${fs}px ${SERIF}`;
      ctx.fillText(right, W - m, y);
    }
  }
}

/* =====================================================================
   Tab 1 — Write with Apple Pencil
   ===================================================================== */
const padEl = $('#pad');
const padCanvas = $('#padCanvas');
const gridCanvas = $('#gridCanvas');
const pctx = padCanvas.getContext('2d');
const Wr = { weight: 5, grid: true, strokes: [], undo: [], active: null, penSeen: false, t0: 0 };
padEl.style.aspectRatio = `${PAD.w} / ${PAD.h}`;

try { Wr.grid = localStorage.getItem('surname.grid') !== 'off'; } catch (_) {}

function layoutPad() {
  const cw = padEl.clientWidth;
  if (!cw) return;
  const ch = cw * PAD.h / PAD.w;
  for (const c of [padCanvas, gridCanvas]) {
    c.width = Math.round(cw * DPR());
    c.height = Math.round(ch * DPR());
  }
  drawGrid();
  redrawPad();
}

/* Faint dashed guide: a frame and a centre cross. */
function drawGrid() {
  const g = gridCanvas.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, gridCanvas.width, gridCanvas.height);
  $('#gridBtn').classList.toggle('on', Wr.grid);
  $('#gridBtn').setAttribute('aria-pressed', String(Wr.grid));
  if (!Wr.grid) return;
  const k = gridCanvas.width / PAD.w;
  g.setTransform(k, 0, 0, k, 0, 0);
  const css = PAD.w / padEl.clientWidth; // logical units per CSS px
  const m = PAD.h * 0.08;
  g.lineWidth = 1 * css;
  g.setLineDash([5 * css, 6 * css]);
  g.strokeStyle = 'rgba(160, 140, 110, .4)';
  g.strokeRect(m, m, PAD.w - 2 * m, PAD.h - 2 * m);
  g.strokeStyle = 'rgba(160, 140, 110, .24)';
  g.beginPath();
  g.moveTo(m, PAD.h / 2); g.lineTo(PAD.w - m, PAD.h / 2);
  g.moveTo(PAD.w / 2, m); g.lineTo(PAD.w / 2, PAD.h - m);
  g.stroke();
}

const IDENT = { s: 1, ox: 0, oy: 0, bx: 0, by: 0 };
function padTransform() {
  const k = padCanvas.width / PAD.w;
  pctx.setTransform(k, 0, 0, k, 0, 0);
  inkStyle(pctx, INKS.sumi);
}
function redrawPad() {
  pctx.setTransform(1, 0, 0, 1, 0, 0);
  pctx.clearRect(0, 0, padCanvas.width, padCanvas.height);
  padTransform();
  for (const pts of Wr.strokes) drawStroke(pctx, pts, pts.length, IDENT, Wr.weight);
}

function updatePadUI() {
  const has = Wr.strokes.length > 0;
  if (has) $('#writeWarn').hidden = true;
  $('#clearBtn').disabled = !has;
  $('#undoBtn').disabled = Wr.undo.length === 0;
  $('#padHint').classList.toggle('gone', has || !!Wr.active);
}
function pushUndo() {
  Wr.undo.push(Wr.strokes.slice());
  if (Wr.undo.length > 200) Wr.undo.shift();
}

function addPoint(ev) {
  const a = Wr.active;
  const k = PAD.w / a.rect.width;
  const x = (ev.clientX - a.rect.left) * k;
  const y = (ev.clientY - a.rect.top) * k;
  const pen = a.type === 'pen';
  let p = pen ? ev.pressure : 0.5;
  if (pen && p <= 0) return;
  const pts = a.pts;
  const last = pts[pts.length - 1];
  if (last) {
    const dx = x - last[0], dy = y - last[1];
    if (dx * dx + dy * dy < 0.5) return;
    p = last[2] * 0.6 + p * 0.4;
  } else {
    p *= 0.8;
  }
  const ts = ev.timeStamp || performance.now();
  pts.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(p * 1000) / 1000, Math.round(ts - Wr.t0)]);
  // draw only the newest piece of the curve (ink is opaque, so overdraw is invisible)
  const n = pts.length;
  drawStroke(pctx, pts.slice(Math.max(0, n - 3)), Math.min(n, 3), IDENT, Wr.weight);
}

padCanvas.addEventListener('pointerdown', (ev) => {
  if (ev.pointerType === 'pen') Wr.penSeen = true;
  if (Wr.penSeen && ev.pointerType !== 'pen') return;
  if (Wr.active) {
    if (ev.pointerType === 'pen' && Wr.active.type !== 'pen') {
      // a palm landed first — throw that stroke away
      Wr.strokes.pop(); Wr.undo.pop(); Wr.active = null; redrawPad();
    } else return;
  }
  ev.preventDefault();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  try { padCanvas.setPointerCapture(ev.pointerId); } catch (_) {}
  if (Wr.strokes.length === 0) Wr.t0 = ev.timeStamp || performance.now();
  pushUndo();
  const pts = [];
  Wr.strokes.push(pts);
  Wr.active = { id: ev.pointerId, type: ev.pointerType, pts, rect: padCanvas.getBoundingClientRect() };
  padTransform();
  addPoint(ev);
  updatePadUI();
});
padCanvas.addEventListener('pointermove', (ev) => {
  if (!Wr.active || ev.pointerId !== Wr.active.id) return;
  ev.preventDefault();
  const list = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [];
  (list.length ? list : [ev]).forEach(addPoint);
});
function endStroke(ev) {
  if (!Wr.active || ev.pointerId !== Wr.active.id) return;
  if (Wr.active.pts.length === 0) { Wr.strokes.pop(); Wr.undo.pop(); }
  Wr.active = null;
  updatePadUI();
}
padCanvas.addEventListener('pointerup', endStroke);
padCanvas.addEventListener('pointercancel', endStroke);
padCanvas.addEventListener('touchstart', (ev) => ev.preventDefault(), { passive: false });
padCanvas.addEventListener('touchmove', (ev) => ev.preventDefault(), { passive: false });

$('#undoBtn').addEventListener('click', () => {
  if (!Wr.undo.length) return;
  Wr.strokes = Wr.undo.pop();
  redrawPad(); updatePadUI();
});
$('#clearBtn').addEventListener('click', () => {
  if (!Wr.strokes.length) return;
  pushUndo();
  Wr.strokes = [];
  redrawPad(); updatePadUI();
});
$('#gridBtn').addEventListener('click', () => {
  Wr.grid = !Wr.grid;
  try { localStorage.setItem('surname.grid', Wr.grid ? 'on' : 'off'); } catch (_) {}
  drawGrid();
});
$('#weightSeg').addEventListener('click', (ev) => {
  const b = ev.target.closest('button'); if (!b) return;
  Wr.weight = parseFloat(b.dataset.w);
  $$('#weightSeg button').forEach((x) => x.classList.toggle('on', x === b));
  redrawPad();
});

async function keep(e, ageInput, noteInput) {
  e.id = uid();
  e.created = Date.now();
  e.age = ageInput.value.trim();
  e.note = noteInput.value.trim();
  e.bg = 'white';
  e.showDate = true;
  entries.push(e);
  updateCount();
  await Store.put(clean(e));
  ageInput.value = '';
  noteInput.value = '';
  toast('Kept in “Side by side”');
}

$('#keepWrite').addEventListener('click', async () => {
  if (!Wr.strokes.length) {
    const warn = $('#writeWarn');
    warn.hidden = false;
    warn.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  const e = { kind: 'pen', dir: 'h', w: PAD.w, h: PAD.h, weight: Wr.weight, strokes: Wr.strokes.map((s) => s.slice()), ink: 'sumi' };
  Wr.strokes = []; Wr.undo = [];
  redrawPad(); updatePadUI();
  await keep(e, $('#writeAge'), $('#writeNote'));
});

/* =====================================================================
   Tab 2 — Import from paper
   ===================================================================== */
const fileInput = $('#fileInput');
const stage = $('#stage');
const stageCanvas = $('#stageCanvas');
const cropEl = $('#crop');
const liftCanvas = $('#liftCanvas');
const Ph = { src: null, crop: null, scale: 1, thresh: 0.16, drag: null };

function pickPhoto() { fileInput.value = ''; fileInput.click(); }
$('#pickBtn').addEventListener('click', pickPhoto);
$('#repickBtn').addEventListener('click', pickPhoto);

function setPaperMode() {
  $('#paperEmpty').hidden = !!Ph.src;
  $('#paperWork').hidden = !Ph.src;
}

fileInput.addEventListener('change', async () => {
  const f = fileInput.files && fileInput.files[0];
  if (!f) return;
  try {
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = mkCanvas(img.naturalWidth * k, img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    Ph.src = c;
    defaultCrop();
    setPaperMode();
    requestAnimationFrame(layoutStage);
  } catch (_) {
    toast('Couldn’t open that image.');
  }
});

function defaultCrop() {
  const W = Ph.src.width, H = Ph.src.height;
  Ph.crop = { x: W * 0.08, y: H * 0.08, w: W * 0.84, h: H * 0.84 };
}

function layoutStage() {
  setPaperMode();
  if (!Ph.src) return;
  const avail = stage.parentElement.clientWidth;
  if (!avail) return;
  const availH = window.innerHeight * 0.4;
  const ar = Ph.src.width / Ph.src.height;
  let w = avail, h = w / ar;
  if (h > availH) { h = availH; w = h * ar; }
  w = Math.floor(w); h = Math.floor(h);
  stage.style.width = w + 'px';
  stage.style.height = h + 'px';
  stageCanvas.width = Math.round(w * DPR());
  stageCanvas.height = Math.round(h * DPR());
  stageCanvas.getContext('2d').drawImage(Ph.src, 0, 0, stageCanvas.width, stageCanvas.height);
  Ph.scale = w / Ph.src.width;
  placeCrop();
  scheduleLift();
}
function placeCrop() {
  const c = Ph.crop, s = Ph.scale;
  Object.assign(cropEl.style, { left: c.x * s + 'px', top: c.y * s + 'px', width: c.w * s + 'px', height: c.h * s + 'px' });
}

function stagePoint(ev) {
  const r = stage.getBoundingClientRect();
  return { x: (ev.clientX - r.left) / Ph.scale, y: (ev.clientY - r.top) / Ph.scale };
}
stage.addEventListener('pointerdown', (ev) => {
  if (!Ph.src || Ph.drag) return;
  ev.preventDefault();
  const pt = stagePoint(ev);
  const h = ev.target.closest('[data-h]');
  const c = Ph.crop;
  const inside = pt.x >= c.x && pt.x <= c.x + c.w && pt.y >= c.y && pt.y <= c.y + c.h;
  Ph.drag = { id: ev.pointerId, mode: h ? h.dataset.h : inside ? 'move' : 'new', start: pt, crop: { ...c } };
  try { stage.setPointerCapture(ev.pointerId); } catch (_) {}
});
stage.addEventListener('pointermove', (ev) => {
  const d = Ph.drag;
  if (!d || ev.pointerId !== d.id) return;
  ev.preventDefault();
  const W = Ph.src.width, H = Ph.src.height;
  const pt = stagePoint(ev);
  const px = clamp(pt.x, 0, W), py = clamp(pt.y, 0, H);
  const dx = pt.x - d.start.x, dy = pt.y - d.start.y;
  const o = d.crop;
  const min = 24 / Ph.scale;
  let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
  if (d.mode === 'move') {
    x0 = clamp(o.x + dx, 0, W - o.w); y0 = clamp(o.y + dy, 0, H - o.h);
    x1 = x0 + o.w; y1 = y0 + o.h;
  } else if (d.mode === 'new') {
    const sx = clamp(d.start.x, 0, W), sy = clamp(d.start.y, 0, H);
    x0 = Math.min(sx, px); x1 = Math.max(sx, px); y0 = Math.min(sy, py); y1 = Math.max(sy, py);
  } else {
    if (d.mode.includes('w')) x0 = Math.min(px, x1 - min);
    if (d.mode.includes('e')) x1 = Math.max(px, x0 + min);
    if (d.mode.includes('n')) y0 = Math.min(py, y1 - min);
    if (d.mode.includes('s')) y1 = Math.max(py, y0 + min);
  }
  Ph.crop = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  placeCrop();
  scheduleLift();
});
function endDrag(ev) {
  const d = Ph.drag;
  if (!d || ev.pointerId !== d.id) return;
  Ph.drag = null;
  const min = 24 / Ph.scale;
  if (Ph.crop.w < min || Ph.crop.h < min) { Ph.crop = d.crop; placeCrop(); }
  scheduleLift();
}
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);
stage.addEventListener('touchstart', (ev) => ev.preventDefault(), { passive: false });
stage.addEventListener('touchmove', (ev) => ev.preventDefault(), { passive: false });

$('#rotateBtn').addEventListener('click', () => {
  if (!Ph.src) return;
  const s = Ph.src;
  const c = mkCanvas(s.height, s.width);
  const x = c.getContext('2d');
  x.translate(c.width, 0);
  x.rotate(Math.PI / 2);
  x.drawImage(s, 0, 0);
  Ph.src = c;
  defaultCrop();
  layoutStage();
});
$('#thresh').addEventListener('input', (ev) => { Ph.thresh = parseFloat(ev.target.value); scheduleLift(); });

let liftTimer;
function scheduleLift() {
  clearTimeout(liftTimer);
  liftTimer = setTimeout(() => {
    if (!Ph.src) return;
    const r = liftInk(Ph.src, Ph.crop, Ph.thresh, 1000);
    const box = liftCanvas.parentElement;
    if (!r) { liftCanvas.width = 1; liftCanvas.height = 1; $('#keepPaper').disabled = true; return; }
    $('#keepPaper').disabled = false;
    liftCanvas.width = r.width; liftCanvas.height = r.height;
    const cssW = Math.min(r.width / 1.6, box.clientWidth - 40, (220 * r.width) / r.height);
    liftCanvas.style.width = cssW + 'px';
    liftCanvas.getContext('2d').drawImage(r, 0, 0);
  }, Ph.drag ? 70 : 20);
}

/* Separate ink from paper.
   The paper's brightness is estimated locally (so shadows and uneven light
   don't count as ink), then each pixel's alpha comes from how much darker
   it is than the paper around it. Returns a trimmed, transparent canvas. */
function liftInk(src, crop, t, maxSide) {
  const sc = Math.min(1, maxSide / Math.max(crop.w, crop.h));
  const W = Math.max(1, Math.round(crop.w * sc));
  const H = Math.max(1, Math.round(crop.h * sc));
  const c = mkCanvas(W, H);
  const cx = c.getContext('2d', { willReadFrequently: true });
  cx.drawImage(src, crop.x, crop.y, crop.w, crop.h, 0, 0, W, H);
  const id = cx.getImageData(0, 0, W, H);
  const d = id.data;
  const N = W * H;
  const lum = new Float32Array(N);
  for (let i = 0, j = 0; i < N; i++, j += 4) lum[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];

  // paper estimate on a coarse grid: block max → 3×3 max → 3×3 mean
  const B = Math.max(6, Math.round(Math.max(W, H) / 36));
  const gw = Math.ceil(W / B), gh = Math.ceil(H / B);
  const g = new Float32Array(gw * gh);
  for (let y = 0; y < H; y++) {
    const row = ((y / B) | 0) * gw;
    for (let x = 0; x < W; x++) {
      const v = lum[y * W + x], gi = row + ((x / B) | 0);
      if (v > g[gi]) g[gi] = v;
    }
  }
  const filt = (a, fn) => {
    const out = new Float32Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const vals = [];
      for (let yy = Math.max(0, y - 1); yy <= Math.min(gh - 1, y + 1); yy++)
        for (let xx = Math.max(0, x - 1); xx <= Math.min(gw - 1, x + 1); xx++) vals.push(a[yy * gw + xx]);
      out[y * gw + x] = fn(vals);
    }
    return out;
  };
  const g2 = filt(filt(g, (v) => Math.max(...v)), (v) => v.reduce((s, q) => s + q, 0) / v.length);

  const alpha = new Uint8ClampedArray(N);
  const soft = 0.2;
  for (let y = 0; y < H; y++) {
    const gy = (y + 0.5) / B - 0.5;
    const y0 = clamp(Math.floor(gy), 0, gh - 1), y1 = Math.min(gh - 1, y0 + 1);
    const fy = clamp(gy - y0, 0, 1);
    for (let x = 0; x < W; x++) {
      const gx = (x + 0.5) / B - 0.5;
      const x0 = clamp(Math.floor(gx), 0, gw - 1), x1 = Math.min(gw - 1, x0 + 1);
      const fx = clamp(gx - x0, 0, 1);
      const bg =
        (g2[y0 * gw + x0] * (1 - fx) + g2[y0 * gw + x1] * fx) * (1 - fy) +
        (g2[y1 * gw + x0] * (1 - fx) + g2[y1 * gw + x1] * fx) * fy;
      const i = y * W + x;
      const dk = (bg - lum[i]) / (bg + 8);
      let a = clamp((dk - t) / soft, 0, 1);
      a = a * a * (3 - 2 * a);
      alpha[i] = a * 255;
    }
  }

  // trim to the ink, ignoring stray specks
  const rows = new Uint32Array(H), cols = new Uint32Array(W);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (alpha[y * W + x] > 128) { rows[y]++; cols[x]++; }
  }
  let ty0 = 0, ty1 = H - 1, tx0 = 0, tx1 = W - 1;
  while (ty0 < H && rows[ty0] < 2) ty0++;
  while (ty1 > ty0 && rows[ty1] < 2) ty1--;
  while (tx0 < W && cols[tx0] < 2) tx0++;
  while (tx1 > tx0 && cols[tx1] < 2) tx1--;
  if (ty0 >= H || tx0 >= W) return null;
  const pad = Math.round(Math.max(W, H) * 0.02) + 4;
  tx0 = Math.max(0, tx0 - pad); ty0 = Math.max(0, ty0 - pad);
  tx1 = Math.min(W - 1, tx1 + pad); ty1 = Math.min(H - 1, ty1 + pad);

  for (let i = 0, j = 0; i < N; i++, j += 4) {
    // keep the ink's own hue, a little deeper than the photo shows it
    d[j] *= 0.88; d[j + 1] *= 0.88; d[j + 2] *= 0.88;
    d[j + 3] = alpha[i];
  }
  const out = mkCanvas(tx1 - tx0 + 1, ty1 - ty0 + 1);
  out.getContext('2d').putImageData(id, -tx0, -ty0, tx0, ty0, out.width, out.height);
  return out;
}

$('#keepPaper').addEventListener('click', async () => {
  if (!Ph.src) return;
  const r = liftInk(Ph.src, Ph.crop, Ph.thresh, 2000);
  if (!r) { toast('No ink found in the frame — slide toward “Keep faint lines”.'); return; }
  const blob = await new Promise((res) => r.toBlob(res, 'image/png'));
  const e = { kind: 'photo', w: r.width, h: r.height, blob, ink: 'original' };
  Ph.src = null;
  setPaperMode();
  await keep(e, $('#paperAge'), $('#paperNote'));
  assets.set(e.id, await blobToImage(blob));
});

/* =====================================================================
   Tab 3 — Side by side
   ===================================================================== */
let sortOrder = 'new';
let compareGen = 0;
try { sortOrder = localStorage.getItem('surname.sort') === 'old' ? 'old' : 'new'; } catch (_) {}

function syncSort() {
  $$('#sortSeg button').forEach((x) => x.classList.toggle('on', x.dataset.sort === sortOrder));
}
$('#sortSeg').addEventListener('click', (ev) => {
  const b = ev.target.closest('button'); if (!b) return;
  sortOrder = b.dataset.sort;
  try { localStorage.setItem('surname.sort', sortOrder); } catch (_) {}
  renderCompare();
});
$('#emptyWrite').addEventListener('click', () => showTab('write'));
$('#emptyPaper').addEventListener('click', () => showTab('paper'));

async function renderCompare() {
  const gen = ++compareGen;
  await ensureAssets(entries);
  if (gen !== compareGen) return;
  syncSort();
  const grid = $('#compareGrid');
  grid.innerHTML = '';
  const empty = entries.length === 0;
  $('#compareEmpty').hidden = !empty;
  $('#compareHead').hidden = empty;
  $('#totalCount').textContent = `${entries.length} in total`;
  const list = sortOrder === 'new' ? entries.slice().reverse() : entries;
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  for (const e of list) {
    const item = el('article', 'item');

    const view = el('button', 'item-view');
    view.setAttribute('aria-label', `Open ${headingFor(e)}`);
    const c = document.createElement('canvas');
    renderCard(c, { ...e, bg: 'white' }, { long: 720, caption: false, margin: 0.1 });
    view.appendChild(c);
    view.addEventListener('click', () => openView(e));

    const body = el('div', 'item-body');
    const head = el('div', 'item-head');
    head.append(
      el('strong', 'item-age', headingFor(e)),
      el('span', 'item-kind', e.kind === 'photo' ? 'From paper' : 'Handwritten'),
    );
    body.append(head);
    if (e.note) body.append(el('p', 'item-note', e.note));
    const foot = el('div', 'item-foot');
    const share = el('button', 'btn cream small-btn', 'Share');
    share.addEventListener('click', () => shareEntry(e));
    foot.append(el('span', 'item-date', fmtDate(e.created)), share);
    body.append(foot);

    item.append(view, body);
    grid.appendChild(item);
  }
  // Prepare each card's image ahead of time, so Share can open the
  // share sheet straight from the tap (Safari requires that).
  for (const e of list) {
    if (gen !== compareGen) return;
    await entryBlob(e);
  }
}

const blobCache = new Map(); // id → { key, blob }
const styleKey = (e) => [e.bg, e.ink, e.age, e.note, e.showDate].join('|');
function entryBlob(e) {
  const hit = blobCache.get(e.id);
  if (hit && hit.key === styleKey(e)) return hit.blob;
  const c = document.createElement('canvas');
  renderCard(c, e, { long: 1800 });
  const blob = new Promise((res) => c.toBlob(res, 'image/png'));
  blobCache.set(e.id, { key: styleKey(e), blob });
  return blob;
}
async function shareEntry(e) {
  await ensureAssets([e]);
  shareBlob(await entryBlob(e), fileName(e));
}

/* =====================================================================
   Detail: style, replay, share
   ===================================================================== */
const cardCanvas = $('#cardCanvas');
let current = null;
let currentBlob = null;
let blobGen = 0;
let replayRAF = 0;

async function openView(e) {
  current = e;
  await ensureAssets(e.kind === 'overlay' ? e.items : [e]);
  const isOverlay = e.kind === 'overlay';
  const hasPhoto = e.kind === 'photo' || (isOverlay && e.items.some((i) => i.kind === 'photo'));
  $('#inkChips [data-ink=original]').hidden = !hasPhoto;
  if (!hasPhoto && e.ink === 'original') e.ink = 'sumi';
  if (!BG[e.bg] && e.bg !== 'none') e.bg = 'white';
  if (e.bg === 'night') e.bg = 'white';
  $('#replayBtn').hidden = e.kind !== 'pen';
  $('#deleteBtn').hidden = isOverlay;
  $$('.edit-only').forEach((el) => { el.hidden = isOverlay; });
  $('#viewTitle').textContent = isOverlay ? 'All, overlaid' : headingFor(e);
  $('#viewAge').value = e.age || '';
  $('#viewNote').value = e.note || '';
  $('#dateToggle').checked = !!e.showDate;
  syncChips();
  showScreen('view');
  history.pushState({ view: true }, '');
  renderView();
  if (e.kind === 'pen') setTimeout(replay, 300);
}

function syncChips() {
  $$('#bgChips button').forEach((b) => b.classList.toggle('on', b.dataset.bg === current.bg));
  $$('#inkChips button').forEach((b) => b.classList.toggle('on', b.dataset.ink === current.ink));
}

function renderView() {
  stopReplay();
  renderCard(cardCanvas, current, { long: 1800 });
  cardCanvas.classList.toggle('checker', current.bg === 'none');
  $('#cardFrame').classList.toggle('clear', current.bg === 'none');
  const gen = ++blobGen;
  currentBlob = null;
  cardCanvas.toBlob((b) => { if (gen === blobGen) currentBlob = b; }, 'image/png');
}

let saveTimer;
function persistCurrent() {
  if (!current || current.kind === 'overlay') return;
  clearTimeout(saveTimer);
  const e = current;
  saveTimer = setTimeout(() => Store.put(clean(e)), 300);
}

$('#bgChips').addEventListener('click', (ev) => {
  const b = ev.target.closest('button'); if (!b) return;
  current.bg = b.dataset.bg; syncChips(); renderView(); persistCurrent();
});
$('#inkChips').addEventListener('click', (ev) => {
  const b = ev.target.closest('button'); if (!b) return;
  current.ink = b.dataset.ink; syncChips(); renderView(); persistCurrent();
});
let textTimer;
function onText() {
  current.age = $('#viewAge').value.trim();
  current.note = $('#viewNote').value.trim();
  $('#viewTitle').textContent = headingFor(current);
  clearTimeout(textTimer);
  textTimer = setTimeout(renderView, 150);
  persistCurrent();
}
$('#viewAge').addEventListener('input', onText);
$('#viewNote').addEventListener('input', onText);
$$('input[type=text]').forEach((i) => i.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') ev.target.blur(); }));
$('#dateToggle').addEventListener('change', (ev) => {
  current.showDate = ev.target.checked; renderView(); persistCurrent();
});

function stopReplay() {
  if (replayRAF) { cancelAnimationFrame(replayRAF); replayRAF = 0; renderCard(cardCanvas, current, { long: 1800 }); }
}
function replay() {
  if (!current || current.kind !== 'pen' || screen !== 'view') return;
  stopReplay();
  const e = current;
  const { total } = timeline(e);
  let start = null;
  const frame = (now) => {
    if (current !== e || screen !== 'view') { replayRAF = 0; return; }
    if (start === null) start = now;
    const t = now - start - 200;
    renderCard(cardCanvas, e, { long: 1800, progress: Math.max(-1, t) });
    if (t < total) replayRAF = requestAnimationFrame(frame);
    else { replayRAF = 0; renderCard(cardCanvas, e, { long: 1800 }); }
  };
  replayRAF = requestAnimationFrame(frame);
}
$('#replayBtn').addEventListener('click', replay);

function fileName(e) {
  const d = new Date(e.created);
  const p = (n) => String(n).padStart(2, '0');
  return `my-surname-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.png`;
}
async function getBlob() {
  if (currentBlob && !replayRAF) return currentBlob;
  stopReplay();
  return new Promise((res) => cardCanvas.toBlob(res, 'image/png'));
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function shareBlob(blob, name) {
  const file = new File([blob], name, { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); }
    catch (err) { if (err && err.name !== 'AbortError') toast('Couldn’t open the share sheet.'); }
  } else {
    download(blob, name);
    toast('Sharing isn’t available here — downloaded the image instead.');
  }
}
// Download goes to Files on iPad; "Save Image" in the share sheet goes to Photos.
$('#saveBtn').addEventListener('click', async () => download(await getBlob(), fileName(current)));
$('#shareBtn').addEventListener('click', async () => shareBlob(await getBlob(), fileName(current)));
$('#deleteBtn').addEventListener('click', async () => {
  if (!current || current.kind === 'overlay') return;
  if (!confirm('Delete this writing? This can’t be undone.')) return;
  const id = current.id;
  entries = entries.filter((e) => e.id !== id);
  assets.delete(id);
  updateCount();
  await Store.del(id);
  history.back();
});

/* =====================================================================
   Boot
   ===================================================================== */
(async function boot() {
  entries = (await Store.all()).sort((a, b) => a.created - b.created);
  updateCount();
  // Always open on Write, the box you'll use most.
  showTab('write');
})();
