(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }

  function init() {
    if (typeof document === 'undefined') return;

    // Tabs
    document.querySelectorAll('.tab[data-tab]').forEach(function (t) {
      t.addEventListener('click', function () {
        MyUI.showTab(t.getAttribute('data-tab'));
      });
    });
    var ew = $('empty-write');
    if (ew) ew.addEventListener('click', function () { MyUI.showTab('write'); });
    var ei = $('empty-import');
    if (ei) ei.addEventListener('click', function () { MyUI.showTab('import'); });

    // Pen
    var canvas = $('pad-canvas');
    var pad = $('pad');
    var pen = null;
    if (canvas && pad) {
      pen = MyPen.createPen(canvas, {
        widthFor: MyStore.weightWidth,
        onChange: function (s) { pad.classList.toggle('has-ink', s.length > 0); }
      });
    }

    document.addEventListener('ms:tab', function (e) {
      if (e.detail === 'write' && pen) {
        requestAnimationFrame(function () { pen.resize(); });
      }
    });

    // Weights
    var weights = $('weights');
    if (weights && pen) {
      weights.querySelectorAll('button').forEach(function (b) {
        b.addEventListener('click', function () {
          pen.setWeight(b.dataset.weight);
          weights.querySelectorAll('button').forEach(function (x) { x.classList.toggle('active', x === b); });
        });
      });
    }

    // Grid toggle
    var gridToggle = $('grid-toggle');
    if (gridToggle && pad) {
      gridToggle.addEventListener('click', function () {
        var on = pad.classList.toggle('grid-on');
        gridToggle.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }

    // Undo / start over
    var undo = $('undo');
    if (undo && pen) undo.addEventListener('click', function () { pen.undo(); });
    var startOver = $('start-over');
    if (startOver && pen) startOver.addEventListener('click', function () { pen.clear(); });

    // Keep write
    var keepWrite = $('keep-write');
    if (keepWrite && pen) {
      keepWrite.addEventListener('click', function () {
        if (pen.isEmpty()) {
          MyUI.toast('Write your surname first');
          return;
        }
        var age = $('write-age');
        var note = $('write-note');
        MyUI.state.keeps.push({
          id: MyStore.newId(),
          kind: 'pen',
          strokes: pen.getStrokes(),
          age: age ? age.value.trim() : '',
          note: note ? note.value.trim() : '',
          label: 'Handwritten',
          createdAt: Date.now()
        });
        MyUI.changed();
        pen.clear();
        if (age) age.value = '';
        if (note) note.value = '';
        MyUI.toast('Kept in "Side by side"');
      });
    }

    // Import
    var choosePhoto = $('choose-photo');
    var fileInput = $('file');
    var importResult = $('import-result');
    var previewCanvas = $('preview-canvas');
    var inkSlider = $('ink');
    var inkValue = $('ink-value');
    var showOriginal = $('show-original');
    var showCleaned = $('show-cleaned');
    var keepImport = $('keep-import');

    var original = null; // {data,width,height}
    var result = null;   // {data,width,height,inkCount,bbox}
    var view = 'cleaned';
    var rafPending = false;

    function drawPreview() {
      if (!previewCanvas || !original) return;
      var w = original.width, h = original.height;
      previewCanvas.width = w;
      previewCanvas.height = h;
      var ctx = previewCanvas.getContext('2d');
      if (!ctx) return;
      if (view === 'cleaned' && result) {
        ctx.putImageData(new ImageData(result.data, w, h), 0, 0);
      } else {
        ctx.putImageData(new ImageData(original.data, w, h), 0, 0);
      }
    }

    function clean() {
      if (!original) return;
      var level = inkSlider ? Number(inkSlider.value) : 55;
      result = MyClean.cleanImage(original.data, original.width, original.height, level);
      drawPreview();
      if (result.inkCount === 0) {
        MyUI.toast("Couldn't find writing — try a closer photo in even light");
      }
    }

    function scheduleClean() {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(function () {
        rafPending = false;
        clean();
      });
    }

    if (choosePhoto && fileInput) {
      choosePhoto.addEventListener('click', function () { fileInput.click(); });
    }

    if (fileInput) {
      fileInput.addEventListener('change', function () {
        var file = fileInput.files && fileInput.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onerror = function () { MyUI.toast("Couldn't open that photo"); };
        reader.onload = function () {
          var img = new Image();
          img.onerror = function () { MyUI.toast("Couldn't open that photo"); };
          img.onload = function () {
            try {
              var maxSide = 1600;
              var scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
              var w = Math.max(1, Math.round(img.naturalWidth * scale));
              var h = Math.max(1, Math.round(img.naturalHeight * scale));
              var off = document.createElement('canvas');
              off.width = w; off.height = h;
              var octx = off.getContext('2d');
              octx.drawImage(img, 0, 0, w, h);
              var imageData = octx.getImageData(0, 0, w, h);
              original = { data: imageData.data, width: w, height: h };
              view = 'cleaned';
              if (showCleaned) showCleaned.classList.add('active');
              if (showOriginal) showOriginal.classList.remove('active');
              clean();
              if (importResult) importResult.hidden = false;
            } catch (e) {
              MyUI.toast("Couldn't open that photo");
            } finally {
              fileInput.value = '';
            }
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
      });
    }

    if (inkSlider) {
      inkSlider.addEventListener('input', function () {
        if (inkValue) inkValue.textContent = inkSlider.value;
        scheduleClean();
      });
    }

    if (showOriginal) {
      showOriginal.addEventListener('click', function () {
        view = 'original';
        if (showOriginal) showOriginal.classList.add('active');
        if (showCleaned) showCleaned.classList.remove('active');
        drawPreview();
      });
    }
    if (showCleaned) {
      showCleaned.addEventListener('click', function () {
        view = 'cleaned';
        if (showCleaned) showCleaned.classList.add('active');
        if (showOriginal) showOriginal.classList.remove('active');
        drawPreview();
      });
    }

    if (keepImport) {
      keepImport.addEventListener('click', function () {
        if (!result || result.inkCount === 0) {
          MyUI.toast('Choose a photo with your writing first');
          return;
        }
        var w = result.width, h = result.height;
        var r = MyClean.cropRect(result.bbox, w, h);
        var scale = Math.min(1, 1000 / r.w);
        var cw = Math.max(1, Math.round(r.w * scale));
        var ch = Math.max(1, Math.round(r.h * scale));
        var off = document.createElement('canvas');
        off.width = cw; off.height = ch;
        var octx = off.getContext('2d');
        octx.fillStyle = '#ffffff';
        octx.fillRect(0, 0, cw, ch);
        var srcCanvas = document.createElement('canvas');
        srcCanvas.width = w; srcCanvas.height = h;
        var sctx = srcCanvas.getContext('2d');
        sctx.putImageData(new ImageData(result.data, w, h), 0, 0);
        octx.drawImage(srcCanvas, r.x, r.y, r.w, r.h, 0, 0, cw, ch);
        var image = off.toDataURL('image/png');
        var age = $('import-age');
        var note = $('import-note');
        MyUI.state.keeps.push({
          id: MyStore.newId(),
          kind: 'paper',
          image: image,
          age: age ? age.value.trim() : '',
          note: note ? note.value.trim() : '',
          label: 'From paper',
          createdAt: Date.now()
        });
        MyUI.changed();
        if (importResult) importResult.hidden = true;
        if (age) age.value = '';
        if (note) note.value = '';
        original = null;
        result = null;
        MyUI.toast('Kept');
      });
    }

    MyUI.changed();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
