(function () {
  'use strict';

  function makeStorage() {
    try {
      const ls = globalThis.localStorage;
      if (ls) {
        const probe = '__myui_probe__';
        ls.setItem(probe, '1');
        ls.getItem(probe);
        ls.removeItem(probe);
        return ls;
      }
    } catch (e) {}
    const mem = {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
      setItem: function (k, v) { mem[k] = String(v); },
      removeItem: function (k) { delete mem[k]; }
    };
  }

  const storage = makeStorage();
  const MyStore = globalThis.MyStore;

  const state = {
    keeps: MyStore.loadKeeps(storage),
    order: storage.getItem('mySurname.order') === 'oldest' ? 'oldest' : 'newest'
  };

  const listeners = [];

  function save() {
    MyStore.saveKeeps(storage, state.keeps);
    try {
      storage.setItem('mySurname.order', state.order);
    } catch (e) {
      toast("Couldn't save — storage is full");
    }
  }

  function onChange(fn) {
    if (typeof fn === 'function') listeners.push(fn);
  }

  function changed() {
    save();
    if (typeof document !== 'undefined') {
      const count = document.getElementById('count');
      const total = document.getElementById('total');
      if (count) count.textContent = String(state.keeps.length);
      if (total) total.textContent = state.keeps.length + ' in total';
    }
    for (const fn of listeners.slice()) {
      try { fn(); } catch (e) {}
    }
  }

  let toastTimer = null;

  function toast(text, url) {
    if (typeof document === 'undefined') return;
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = text;
    if (url) {
      const input = document.createElement('input');
      input.type = 'text';
      input.readOnly = true;
      input.value = url;
      input.addEventListener('focus', function () { input.select(); });
      el.appendChild(input);
    }
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('show');
      // clear any appended input after hide
      const inputs = el.querySelectorAll('input');
      inputs.forEach(function (i) { i.remove(); });
    }, url ? 8000 : 2200);
  }

  function showTab(name) {
    if (typeof document === 'undefined') return;
    const names = ['write', 'import', 'side'];
    for (const n of names) {
      const panel = document.getElementById('tab-' + n);
      if (panel) panel.hidden = (n !== name);
    }
    const tabs = document.querySelectorAll('.tab');
    tabs.forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-tab') === name);
    });
    document.dispatchEvent(new CustomEvent('ms:tab', { detail: name }));
  }

  function artFor(keep) {
    const div = document.createElement('div');
    div.className = 'art-inner';
    if (keep && keep.kind === 'pen') {
      div.innerHTML = MyStore.strokesToSvg(keep.strokes);
    } else if (keep && keep.image) {
      const img = document.createElement('img');
      img.src = keep.image;
      img.alt = '';
      div.appendChild(img);
    }
    return div;
  }

  function copyShareLink(keep) {
    return new Promise(function (resolve) {
      let url;
      try {
        url = MyStore.shareUrl(location.href, keep);
      } catch (e) {
        toast("Couldn't copy — here is the link", '');
        resolve();
        return;
      }
      function fallback() {
        try {
          const ta = document.createElement('textarea');
          ta.value = url;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          const ok = document.execCommand('copy');
          ta.remove();
          if (ok) toast('Share link copied');
          else toast("Couldn't copy — here is the link", url);
        } catch (e) {
          toast("Couldn't copy — here is the link", url);
        }
        resolve();
      }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(function () {
            toast('Share link copied');
            resolve();
          }, function () { fallback(); });
        } else {
          fallback();
        }
      } catch (e) {
        fallback();
      }
    });
  }

  function fitText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let t = text;
    while (t.length > 0 && ctx.measureText(t + '…').width > maxWidth) t = t.slice(0, -1);
    return t + '…';
  }

  function saveImage(keep) {
    return new Promise(function (resolve) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 1200;
        canvas.height = 900;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#f4efe6';
        ctx.fillRect(0, 0, 1200, 900);
        // white rounded card
        const r = 28;
        const x = 60, y = 60, w = 1080, h = 780;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
        ctx.fill();

        const boxX = 110, boxY = 110, boxW = 980, boxH = 450;

        function drawImage(img, imgW, imgH) {
          const scale = Math.min(boxW / imgW, boxH / imgH);
          const dw = imgW * scale, dh = imgH * scale;
          const dx = boxX + (boxW - dw) / 2;
          const dy = boxY + (boxH - dh) / 2;
          ctx.drawImage(img, dx, dy, dw, dh);

          const age = MyStore.displayAge(keep);
          ctx.textAlign = 'center';
          ctx.fillStyle = '#2a2622';
          ctx.font = '64px "Hiragino Mincho ProN", Georgia, serif';
          ctx.fillText(age, 600, 660);

          ctx.fillStyle = '#8a6a45';
          ctx.font = '24px sans-serif';
          ctx.fillText(keep && keep.label ? String(keep.label) : '', 600, 715);

          ctx.fillStyle = '#6b6157';
          ctx.font = '28px sans-serif';
          const note = keep && typeof keep.note === 'string' ? keep.note : '';
          ctx.fillText(fitText(ctx, note, 980), 600, 770);

          canvas.toBlob(function (blob) {
            if (!blob) {
              toast("Couldn't make the image");
              resolve();
              return;
            }
            const safeAge = String(age || 'writing').replace(/[\s/]+/g, '-');
            const file = new File([blob], 'my-surname-' + safeAge + '.png', { type: 'image/png' });
            try {
              if (navigator.canShare && navigator.canShare({ files: [file] })) {
                navigator.share({ files: [file] }).then(function () { resolve(); }, function (err) {
                  if (err && err.name === 'AbortError') { resolve(); return; }
                  downloadAndToast(file);
                });
              } else {
                downloadAndToast(file);
              }
            } catch (e) {
              downloadAndToast(file);
            }
          }, 'image/png');
        }

        function downloadAndToast(file) {
          try {
            const url = URL.createObjectURL(file);
            const a = document.createElement('a');
            a.href = url;
            a.download = file.name;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
            toast('Image saved');
          } catch (e) {
            toast("Couldn't make the image");
          }
          resolve();
        }

        if (keep && keep.kind === 'pen') {
          const svg = MyStore.strokesToSvg(keep.strokes);
          // give svg width/height attributes from viewBox
          const m = svg.match(/viewBox="([^"]+)"/);
          let w = 300, h = 120;
          if (m) {
            const parts = m[1].trim().split(/\s+/).map(Number);
            if (parts.length === 4 && parts.every(isFinite)) {
              w = parts[2]; h = parts[3];
            }
          }
          const svgWithSize = svg.replace('<svg ', '<svg width="' + w + '" height="' + h + '" ');
          const img = new Image();
          img.onload = function () { drawImage(img, w, h); };
          img.onerror = function () { toast("Couldn't make the image"); resolve(); };
          img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgWithSize);
        } else if (keep && keep.image) {
          const img = new Image();
          img.onload = function () { drawImage(img, img.naturalWidth || img.width, img.naturalHeight || img.height); };
          img.onerror = function () { toast("Couldn't make the image"); resolve(); };
          img.src = keep.image;
        } else {
          toast("Couldn't make the image");
          resolve();
        }
      } catch (e) {
        toast("Couldn't make the image");
        resolve();
      }
    });
  }

  const api = {
    storage: storage,
    state: state,
    save: save,
    onChange: onChange,
    changed: changed,
    toast: toast,
    showTab: showTab,
    artFor: artFor,
    copyShareLink: copyShareLink,
    saveImage: saveImage
  };

  globalThis.MyUI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
