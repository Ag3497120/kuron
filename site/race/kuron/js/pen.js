(function () {
  'use strict';

  var DEFAULT_WIDTHS = { thin: 2, medium: 5, thick: 12 };

  function createPen(canvas, opts) {
    opts = opts || {};
    var onChange = typeof opts.onChange === 'function' ? opts.onChange : null;
    var widthFor = typeof opts.widthFor === 'function' ? opts.widthFor : function (name) {
      return DEFAULT_WIDTHS[name] !== undefined ? DEFAULT_WIDTHS[name] : DEFAULT_WIDTHS.medium;
    };

    var strokes = [];
    var current = null;
    var currentPointerId = null;
    var currentPointerType = null;
    var penSeen = false;
    var weight = 'medium';

    canvas.style.touchAction = 'none';

    function getStrokes() {
      return strokes.map(function (s) {
        return { w: s.w, pts: s.pts.map(function (p) { return [p[0], p[1]]; }) };
      });
    }

    function notify() {
      if (onChange) onChange(getStrokes());
    }

    function getCtx() {
      return canvas.getContext('2d');
    }

    function resize() {
      var dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      var rect = canvas.getBoundingClientRect();
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      redraw();
    }

    function redraw() {
      var ctx = getCtx();
      if (!ctx) return;
      var dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#1b1b1b';
      ctx.fillStyle = '#1b1b1b';
      for (var i = 0; i < strokes.length; i++) {
        drawStroke(ctx, strokes[i]);
      }
      if (current) drawStroke(ctx, current);
    }

    function drawStroke(ctx, stroke) {
      var pts = stroke.pts;
      if (!pts || pts.length === 0) return;
      ctx.lineWidth = stroke.w;
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0][0], pts[0][1], stroke.w / 2, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (var i = 1; i < pts.length - 1; i++) {
        var mx = (pts[i][0] + pts[i + 1][0]) / 2;
        var my = (pts[i][1] + pts[i + 1][1]) / 2;
        ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
      }
      ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      ctx.stroke();
    }

    function pointFromEvent(e) {
      var rect = canvas.getBoundingClientRect();
      var x = e.clientX - rect.left;
      var y = e.clientY - rect.top;
      return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
    }

    function addPoint(stroke, p) {
      var last = stroke.pts[stroke.pts.length - 1];
      if (last) {
        var dx = p[0] - last[0];
        var dy = p[1] - last[1];
        if (Math.sqrt(dx * dx + dy * dy) < 0.75) return;
      }
      stroke.pts.push(p);
    }

    function onPointerDown(e) {
      if (e.pointerType === 'pen') penSeen = true;
      if (penSeen && e.pointerType === 'touch') return;
      if (e.preventDefault) e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      var p = pointFromEvent(e);
      current = { w: widthFor(weight), pts: [p] };
      currentPointerId = e.pointerId;
      currentPointerType = e.pointerType;
      redraw();
    }

    function onPointerMove(e) {
      if (!current) return;
      if (e.pointerId !== currentPointerId) return;
      var events = null;
      if (typeof e.getCoalescedEvents === 'function') {
        try { events = e.getCoalescedEvents(); } catch (err) { events = null; }
      }
      if (!events || events.length === 0) events = [e];
      for (var i = 0; i < events.length; i++) {
        addPoint(current, pointFromEvent(events[i]));
      }
      redraw();
    }

    function endStroke() {
      if (!current) return;
      strokes.push(current);
      current = null;
      currentPointerId = null;
      currentPointerType = null;
      redraw();
      notify();
    }

    function onPointerUp(e) {
      if (!current) return;
      if (e.pointerId !== currentPointerId) return;
      endStroke();
    }

    function onPointerCancel(e) {
      if (!current) return;
      if (e.pointerId !== currentPointerId) return;
      endStroke();
    }

    function onPointerLeave(e) {
      if (!current) return;
      if (e.pointerId !== currentPointerId) return;
      endStroke();
    }

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('pointerleave', onPointerLeave);

    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('resize', resize);
    }

    resize();

    return {
      setWeight: function (name) { weight = name; },
      getWeight: function () { return weight; },
      undo: function () {
        if (strokes.length === 0) return;
        strokes.pop();
        redraw();
        notify();
      },
      clear: function () {
        if (strokes.length === 0 && !current) return;
        strokes = [];
        current = null;
        currentPointerId = null;
        currentPointerType = null;
        redraw();
        notify();
      },
      getStrokes: getStrokes,
      isEmpty: function () { return strokes.length === 0; },
      resize: resize
    };
  }

  var api = { createPen: createPen };
  globalThis.MyPen = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
