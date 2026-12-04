(function () {
  'use strict';

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function cleanImage(data, width, height, level) {
    width = Math.max(0, Math.floor(width));
    height = Math.max(0, Math.floor(height));
    let lvl = typeof level === 'number' ? level : 0;
    lvl = clamp(lvl, 0, 100);
    const n = width * height;
    const src = data;
    const lum = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      lum[i] = 0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2];
    }
    const BW = 32, BH = 32;
    const cols = Math.ceil(width / BW), rows = Math.ceil(height / BH);
    const blockMax = new Float64Array(cols * rows);
    for (let by = 0; by < rows; by++) {
      for (let bx = 0; bx < cols; bx++) {
        let m = 0;
        const x0 = bx * BW, y0 = by * BH;
        const x1 = Math.min(width, x0 + BW), y1 = Math.min(height, y0 + BH);
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const v = lum[y * width + x];
          if (v > m) m = v;
        }
        blockMax[by * cols + bx] = m;
      }
    }
    const cx = new Float64Array(cols), cy = new Float64Array(rows);
    for (let bx = 0; bx < cols; bx++) {
      const x0 = bx * BW, x1 = Math.min(width, x0 + BW);
      cx[bx] = (x0 + x1 - 1) / 2;
    }
    for (let by = 0; by < rows; by++) {
      const y0 = by * BH, y1 = Math.min(height, y0 + BH);
      cy[by] = (y0 + y1 - 1) / 2;
    }
    const out = new Uint8ClampedArray(n * 4);
    const thr = 0.40 - 0.30 * (lvl / 100);
    const span = 0.25 * (1 - lvl / 100) + 0.05;
    let inkCount = 0;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let i = 0;
        while (i < cols - 1 && cx[i + 1] <= x) i++;
        let j = 0;
        while (j < rows - 1 && cy[j + 1] <= y) j++;
        const xA = cx[i], xB = cx[Math.min(i + 1, cols - 1)];
        const yA = cy[j], yB = cy[Math.min(j + 1, rows - 1)];
        const mA = blockMax[j * cols + i];
        const mB = blockMax[j * cols + Math.min(i + 1, cols - 1)];
        const mC = blockMax[Math.min(j + 1, rows - 1) * cols + i];
        const mD = blockMax[Math.min(j + 1, rows - 1) * cols + Math.min(i + 1, cols - 1)];
        const fx = xB > xA ? (x - xA) / (xB - xA) : 0;
        const fy = yB > yA ? (y - yA) / (yB - yA) : 0;
        const bg = (mA * (1 - fx) + mB * fx) * (1 - fy) + (mC * (1 - fx) + mD * fx) * fy;
        const d = clamp(1 - lum[y * width + x] / Math.max(bg, 1), 0, 1);
        const o = (y * width + x) * 4;
        if (d < thr) {
          out[o] = 255; out[o + 1] = 255; out[o + 2] = 255; out[o + 3] = 255;
        } else {
          const alpha = Math.min(1, (d - thr) / span);
          const grey = Math.round(255 - alpha * (255 - 27));
          out[o] = grey; out[o + 1] = grey; out[o + 2] = grey; out[o + 3] = 255;
          inkCount++;
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    const bbox = inkCount > 0 ? { x0: minX, y0: minY, x1: maxX, y1: maxY } : null;
    return { data: out, width: width, height: height, inkCount: inkCount, bbox: bbox };
  }

  function cropRect(bbox, width, height, marginFrac) {
    if (marginFrac == null) marginFrac = 0.04;
    const m = Math.round(marginFrac * Math.max(width, height));
    const x0 = Math.max(0, bbox.x0 - m);
    const y0 = Math.max(0, bbox.y0 - m);
    const x1 = Math.min(width - 1, bbox.x1 + m);
    const y1 = Math.min(height - 1, bbox.y1 + m);
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  const api = {
    cleanImage: cleanImage,
    cropRect: cropRect
  };

  globalThis.MyClean = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
