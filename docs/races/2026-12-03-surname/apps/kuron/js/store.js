(function () {
  'use strict';

  function weightWidth(name) {
    if (name === 'thin') return 2;
    if (name === 'thick') return 12;
    return 5;
  }

  function fmt(n) {
    if (!isFinite(n)) return '0';
    let s = (Math.round(n * 10) / 10).toFixed(1);
    if (s.endsWith('.0')) s = s.slice(0, -2);
    return s;
  }

  function strokesToPath(pts) {
    if (!pts || pts.length === 0) return '';
    if (pts.length === 1) {
      const p = pts[0];
      return 'M' + fmt(p[0]) + ' ' + fmt(p[1]) + ' L' + (p[0] + 0.01) + ' ' + fmt(p[1]);
    }
    if (pts.length === 2) {
      const a = pts[0], b = pts[1];
      return 'M' + fmt(a[0]) + ' ' + fmt(a[1]) + ' L' + fmt(b[0]) + ' ' + fmt(b[1]);
    }
    let d = 'M' + fmt(pts[0][0]) + ' ' + fmt(pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1];
      const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
      d += ' Q' + fmt(p[0]) + ' ' + fmt(p[1]) + ' ' + fmt(mx) + ' ' + fmt(my);
    }
    const last = pts[pts.length - 1];
    d += ' L' + fmt(last[0]) + ' ' + fmt(last[1]);
    return d;
  }

  function strokesToSvg(strokes) {
    strokes = Array.isArray(strokes) ? strokes : [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, maxW = 0;
    for (const s of strokes) {
      if (!s || !Array.isArray(s.pts)) continue;
      const w = typeof s.w === 'number' ? s.w : 6;
      if (w > maxW) maxW = w;
      for (const p of s.pts) {
        if (!p) continue;
        const x = p[0], y = p[1];
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    let viewBox;
    if (!isFinite(minX)) {
      viewBox = '0 0 300 120';
    } else {
      const pad = 24 + maxW;
      const X = minX - pad, Y = minY - pad;
      const W = maxX - minX + 2 * pad, H = maxY - minY + 2 * pad;
      viewBox = fmt(X) + ' ' + fmt(Y) + ' ' + fmt(W) + ' ' + fmt(H);
    }
    let out = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + viewBox + '">';
    for (const s of strokes) {
      if (!s || !Array.isArray(s.pts) || s.pts.length === 0) continue;
      const w = typeof s.w === 'number' ? s.w : 6;
      const d = strokesToPath(s.pts);
      out += '<path d="' + d + '" fill="none" stroke="#1b1b1b" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round"/>';
    }
    out += '</svg>';
    return out;
  }

  const KEY = 'mySurname.keeps';

  function defaultStorage() {
    try { return globalThis.localStorage; } catch (e) { return undefined; }
  }

  function loadKeeps(storage) {
    storage = storage || defaultStorage();
    if (!storage) return [];
    let raw;
    try { raw = storage.getItem(KEY); } catch (e) { return []; }
    if (raw == null) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }

  function saveKeeps(storage, keeps) {
    storage = storage || defaultStorage();
    if (!storage) return;
    try { storage.setItem(KEY, JSON.stringify(Array.isArray(keeps) ? keeps : [])); } catch (e) {}
  }

  function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function sortKeeps(keeps, order) {
    const arr = Array.isArray(keeps) ? keeps.slice() : [];
    const asc = order === 'oldest';
    arr.sort((a, b) => {
      const ca = (a && typeof a.createdAt === 'number') ? a.createdAt : 0;
      const cb = (b && typeof b.createdAt === 'number') ? b.createdAt : 0;
      if (ca !== cb) return asc ? ca - cb : cb - ca;
      const ia = (a && a.id != null) ? String(a.id) : '';
      const ib = (b && b.id != null) ? String(b.id) : '';
      return ia < ib ? -1 : ia > ib ? 1 : 0;
    });
    return arr;
  }

  function formatDate(ms) {
    return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function displayAge(keep) {
    if (!keep) return '';
    const age = typeof keep.age === 'string' ? keep.age.trim() : '';
    if (age) return age;
    if (typeof keep.createdAt === 'number') return new Date(keep.createdAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    return '';
  }

  function round1(n) {
    return Math.round(n * 10) / 10;
  }

  function encodeShare(keep) {
    keep = keep || {};
    const obj = { v: 1, k: keep.kind };
    if (Array.isArray(keep.strokes) && keep.strokes.length) {
      obj.s = keep.strokes.map(s => ({
        w: typeof s.w === 'number' ? s.w : 6,
        pts: (s.pts || []).map(p => [round1(p[0]), round1(p[1])])
      }));
    }
    if (typeof keep.image === 'string' && keep.image) obj.i = keep.image;
    obj.a = typeof keep.age === 'string' ? keep.age : '';
    obj.n = typeof keep.note === 'string' ? keep.note : '';
    obj.l = keep.label;
    obj.t = typeof keep.createdAt === 'number' ? keep.createdAt : 0;
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    let b64;
    if (typeof btoa === 'function') b64 = btoa(bin);
    else b64 = Buffer.from(bytes).toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeShare(str) {
    try {
      if (!str || typeof str !== 'string') return null;
      let b64 = str.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      let bin;
      if (typeof atob === 'function') {
        try { bin = atob(b64); } catch (e) { return null; }
      } else {
        bin = Buffer.from(b64, 'base64').toString('binary');
      }
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const json = new TextDecoder().decode(bytes);
      const obj = JSON.parse(json);
      if (!obj || typeof obj !== 'object') return null;
      if (obj.v !== 1) return null;
      const strokes = Array.isArray(obj.s) ? obj.s.map(s => ({
        w: typeof s.w === 'number' ? s.w : 6,
        pts: (Array.isArray(s.pts) ? s.pts : []).map(p => [Number(p[0]), Number(p[1])])
      })) : undefined;
      const image = typeof obj.i === 'string' ? obj.i : undefined;
      if (!strokes && !image) return null;
      return {
        id: 'shared',
        kind: obj.k,
        strokes: strokes,
        image: image,
        age: typeof obj.a === 'string' ? obj.a : '',
        note: typeof obj.n === 'string' ? obj.n : '',
        label: obj.l,
        createdAt: typeof obj.t === 'number' ? obj.t : 0
      };
    } catch (e) { return null; }
  }

  function shareUrl(href, keep) {
    const base = String(href == null ? '' : href).split('#')[0];
    return base + '#s=' + encodeShare(keep);
  }

  function readShareFromHash(hash) {
    if (typeof hash !== 'string') return null;
    if (!hash.startsWith('#s=')) return null;
    return decodeShare(hash.slice(3));
  }

  const api = {
    KEY: KEY,
    weightWidth: weightWidth,
    strokesToPath: strokesToPath,
    strokesToSvg: strokesToSvg,
    loadKeeps: loadKeeps,
    saveKeeps: saveKeeps,
    newId: newId,
    sortKeeps: sortKeeps,
    formatDate: formatDate,
    displayAge: displayAge,
    encodeShare: encodeShare,
    decodeShare: decodeShare,
    shareUrl: shareUrl,
    readShareFromHash: readShareFromHash
  };

  globalThis.MyStore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
