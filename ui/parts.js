// Faces the LLM writes itself (a page of its own HTML and CSS) and the stage (things that move many times a
// second by reflexes the LLM declared). Plain script, shared by the dev UI and the browser version.
// Nothing here knows any idea: a page is shown as written, a stage runs the bodies and rules it was given,
// and whatever means something is sent back to the LLM in its own words.
(function () {
  const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n };
  const shadows = new Set(), stages = new Set(), held = new Set();
  const NOT_INPUT = ["intent", "key", "point", "ahead", "drag", "dropIntent", "kuronAt", "liveStyle", "liveText", "liveWhen", "liveVar", "liveLock", "liveError", "download", "filename", "from"];
  const plain = ds => { const d = { ...ds }; NOT_INPUT.forEach(k => delete d[k]); return d };
  const typing = e => { const t = e.composedPath ? e.composedPath()[0] : e.target; return t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) };
  const sameKey = (want, e) => want === e.key || want === e.code || String(want).toLowerCase() === String(e.key).toLowerCase() || (want === "Space" && e.key === " ");

  /* ---------- what can be touched: the same for a drawing and a page ----------
     data-intent           touching (or changing, for a field) sends that intent with the element's other data-*
     data-key="ArrowLeft"  that key does the same as touching it
     data-point            the place touched comes along as px, py (0–1 across the element)
     data-drag + data-drop-intent  dropping a dragged element on a target sends the target's drop intent with both */
  function wire(root, o) {
    root.querySelectorAll("[data-intent]").forEach(n => {
      const intent = n.dataset.intent, d = plain(n.dataset), item = n.__item || null, field = /^(INPUT|SELECT|TEXTAREA)$/.test(n.tagName);
      const go = e => {
        if (e) e.stopPropagation(); if (n.__dragged) { n.__dragged = false; return }
        const inputs = { ...o.inputs(item), ...d };
        if (n.hasAttribute("data-point") && e && e.clientX != null) { const b = n.getBoundingClientRect(); inputs.px = +((e.clientX - b.left) / (b.width || 1)).toFixed(3); inputs.py = +((e.clientY - b.top) / (b.height || 1)).toFixed(3) }
        o.fire(intent, { screen: o.screen, item, inputs });
      };
      n.__go = go;
      if (field) { n.addEventListener("change", go); return }
      n.setAttribute("tabindex", "0"); if (!n.hasAttribute("role")) n.setAttribute("role", "button"); n.classList.add("lv-touch");
      n.addEventListener("click", go); n.addEventListener("keydown", e => { if (e.target === n && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); go(e) } });
      // what touching it would send, for looking ahead (only when nothing typed or pointed comes along)
      if (!n.hasAttribute("data-point") && !o.hasFields) n.setAttribute("data-ahead", JSON.stringify({ intent, screen: o.screen, item, inputs: d }));
    });
    root.querySelectorAll("[data-drag]").forEach(n => {
      n.style.touchAction = "none";
      n.addEventListener("pointerdown", e => {
        if (o.readOnly || e.button) return;
        const x0 = e.clientX, y0 = e.clientY, m = n.getScreenCTM ? n.getScreenCTM() : null, sx = m && n.ownerSVGElement ? m.a || 1 : 1, sy = m && n.ownerSVGElement ? m.d || 1 : 1, was = n.style.transform;
        let moved = false; try { n.setPointerCapture(e.pointerId) } catch { }
        const move = ev => { if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) > 4) moved = true; if (moved) n.style.transform = `translate(${(ev.clientX - x0) / sx}px,${(ev.clientY - y0) / sy}px)` };
        const up = ev => {
          n.removeEventListener("pointermove", move); n.removeEventListener("pointerup", up); n.removeEventListener("pointercancel", up);
          if (!moved) return; n.__dragged = true; setTimeout(() => n.__dragged = false, 0);
          const pe = n.style.pointerEvents; n.style.pointerEvents = "none";
          const under = (n.getRootNode().elementFromPoint || document.elementFromPoint).call(n.getRootNode(), ev.clientX, ev.clientY), target = under && under.closest && under.closest("[data-drop-intent]");
          n.style.pointerEvents = pe; n.style.transform = was;
          if (target && target !== n) o.fire(target.dataset.dropIntent, { screen: o.screen, item: target.__item || null, inputs: { ...o.inputs(target.__item), ...plain(target.dataset), dragged: { ...plain(n.dataset), ...(n.__item ? { item: n.__item } : {}) } } });
        };
        n.addEventListener("pointermove", move); n.addEventListener("pointerup", up); n.addEventListener("pointercancel", up);
      });
    });
  }

  document.addEventListener("keydown", e => {
    if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    let used = false;
    if (!e.repeat) for (const S of stages) if (S.live()) used = S.key(e) || used;
    held.add(e.key); held.add(e.code);
    for (const S of stages) if (S.live() && S.wants(e)) used = true;
    if (!used && !e.repeat) for (const root of [document, ...shadows]) {
      const n = [...root.querySelectorAll("[data-key]")].find(x => x.__go && x.isConnected && sameKey(x.dataset.key, e));
      if (n) { n.__go(); used = true; break }
    }
    if (used) e.preventDefault();
  });
  document.addEventListener("keyup", e => { held.delete(e.key); held.delete(e.code) });
  window.addEventListener("blur", () => held.clear());

  /* ---------- keep what the LLM wrote from reaching outside the screen ---------- */
  function clean(root) {
    root.querySelectorAll("script,iframe,object,embed,link,meta,base,frame,frameset,applet,audio,video,source,track").forEach(n => n.remove());
    root.querySelectorAll("*").forEach(n => {
      for (const a of [...n.attributes]) {
        const name = a.name.toLowerCase(), v = a.value;
        if (name.startsWith("on") || ["srcdoc", "formaction", "action", "ping", "target"].includes(name)) n.removeAttribute(a.name);
        else if (["href", "xlink:href", "src", "srcset", "poster", "background"].includes(name) && !/^(#|data:image\/)/i.test(v.trim())) n.removeAttribute(a.name);
        else if (name === "style" && /url\s*\(|@import|expression\s*\(/i.test(v)) n.setAttribute("style", v.replace(/url\s*\([^)]*\)/gi, "none").replace(/@import[^;]*;?/gi, ""));
      }
    });
    root.querySelectorAll("style").forEach(s => s.textContent = s.textContent.replace(/@import[^;]*;?/gi, "").replace(/url\s*\(\s*['"]?(?!data:image\/|#)[^)]*\)/gi, "none"));
  }

  /* ---------- live values: what the device senses, many times a second, bound to a page without a model ----------
     A page names live values in its own markup; the sources start when the person allows them (one button):
       data-live-style="transform: translate({face.x * 30}px, {face.y * 20}px)"   set on every frame
       data-live-text="{mic.note}"                                                 the element's text, on every frame
       data-live-when="mic.clapped == 2" with data-intent="next slide"            a press, once each time it turns true
     Values: pointer.x/y (-1..1 over the page), tilt.x/y (-1..1; the pointer stands in where there is no sensor),
     motion.steps, motion.step (1 on the frame of a step), face.x/y (-1..1, where the viewer is), face.seen, face.size,
     mic.level (0..1), mic.pitch (Hz), mic.midi, mic.note ("A4"), mic.claps (in the group so far), mic.clapped (a group's
     count, on the frame it ends), place.lat/lon/accuracy, time.t (seconds), time.dt (seconds since the last frame),
     key.<name> (1 while held: key.a..key.z, key.0..key.9, key.shift, key.space, key.up/down/left/right, key.enter,
     key.escape), pointer.dx/dy (how far the mouse moved this frame, in pixels; with pointer lock too).
       data-live-var="var.x = var.x + (key.d - key.a) * time.dt * 3; var.yaw = var.yaw + pointer.dx * 0.003"
                                                   values the page keeps from frame to frame (start at 0, updated in order)
       data-live-lock                              a press on it locks the pointer (mouse look; Esc frees it)
     Expressions: numbers, values, + - * / %, comparisons, && || !, a ? b : c, and min max abs clamp round floor ceil
     sin cos sqrt. Nothing else runs. */
  const LIVE = (() => {
    const v = { "time.t": 0, "pointer.x": 0, "pointer.y": 0, "tilt.x": 0, "tilt.y": 0, "face.x": 0, "face.y": 0, "face.seen": 0, "face.size": 0, "mic.level": 0, "mic.pitch": 0, "mic.midi": 0, "mic.note": "", "mic.claps": 0, "mic.clapped": 0, "motion.steps": 0, "motion.step": 0, "place.lat": 0, "place.lon": 0, "place.accuracy": 0, "time.dt": 0, "pointer.dx": 0, "pointer.dy": 0 };
    // the keyboard: 1 while a key is held, for every key a page may name
    const KEYS = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", " ": "space", Shift: "shift", Enter: "enter", Escape: "escape" };
    for (const k of [..."abcdefghijklmnopqrstuvwxyz0123456789", ...Object.values(KEYS)]) v["key." + k] = 0;
    const keyOf = e => KEYS[e.key] || (/^[a-z0-9]$/i.test(e.key) ? e.key.toLowerCase() : /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : null);
    const typing = e => /^(input|textarea|select)$/i.test(e.target?.tagName || "") || e.target?.isContentEditable;
    let keysUsed = false;
    window.addEventListener("keydown", e => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = keyOf(e); if (!k) return;
      v["key." + k] = 1;
      if (keysUsed && ["up", "down", "left", "right", "space"].includes(k)) e.preventDefault(); // the page, not the scroll
    });
    window.addEventListener("keyup", e => { const k = keyOf(e); if (k) v["key." + k] = 0; if (e.key === "Shift") v["key.shift"] = 0 });
    window.addEventListener("blur", () => { for (const n in v) if (n.startsWith("key.")) v[n] = 0 });
    let mdx = 0, mdy = 0, last = performance.now();
    window.addEventListener("mousemove", e => { mdx += e.movementX || 0; mdy += e.movementY || 0 });
    const vars = []; // [{name, run, el}], the page's own values, in the order they were written
    const pulses = new Set(["mic.clapped", "motion.step"]), binds = new Set(), started = new Set(), t0 = performance.now();
    let raf = 0, hasTilt = false;
    // a tiny expression language: parsed once, evaluated every frame, no access to anything but the values above
    const FN = { min: Math.min, max: Math.max, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, sin: Math.sin, cos: Math.cos, sqrt: Math.sqrt, clamp: (x, a, b) => Math.min(b, Math.max(a, x)) };
    function parse(src) {
      const toks = String(src).match(/\d+(?:\.\d+)?|[A-Za-z_][\w.]*|"[^"]*"|'[^']*'|&&|\|\||[<>=!]=|[-+*/%()?:,<>!]/g) || [];
      let i = 0;
      const peek = () => toks[i], take = () => toks[i++];
      const prec = { "||": 1, "&&": 2, "==": 3, "!=": 3, "<": 4, ">": 4, "<=": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };
      function atom() {
        const t = take();
        if (t == null) throw Error("end");
        if (t === "(") { const e = expr(0); take(); return e }
        if (t === "-") { const a = atom(); return () => -a() }
        if (t === "!") { const a = atom(); return () => !a() }
        if (/^\d/.test(t)) { const n = +t; return () => n }
        if (/^["']/.test(t)) { const s = t.slice(1, -1); return () => s }
        if (Object.hasOwn(FN, t) && peek() === "(") {
          take(); const args = [];
          while (peek() !== ")" && peek() != null) { args.push(expr(0)); if (peek() === ",") take() }
          take(); return () => FN[t](...args.map(a => +a()));
        }
        const name = t.startsWith("live.") ? t.slice(5) : t;
        if (!Object.hasOwn(v, name)) throw Error("unknown value " + t);
        return () => v[name];
      }
      function expr(min) {
        let left = atom();
        for (;;) {
          const op = peek();
          if (op === "?" && min === 0) { take(); const a = expr(0); take(); const b = expr(0); const c = left; left = () => (c() ? a() : b()); continue }
          const p = prec[op]; if (!p || p <= min - 1 || p < min) break;
          take(); const r = expr(p + 1), l = left;
          left = { "||": () => l() || r(), "&&": () => l() && r(), "==": () => l() == r(), "!=": () => l() != r(), "<": () => l() < r(), ">": () => l() > r(), "<=": () => l() <= r(), ">=": () => l() >= r(), "+": () => l() + r(), "-": () => l() - r(), "*": () => l() * r(), "/": () => l() / r(), "%": () => l() % r() }[op];
        }
        return left;
      }
      const e = expr(0);
      if (i < toks.length) throw Error("unexpected " + toks[i]);
      return e;
    }
    const used = src => (String(src).match(/[A-Za-z_][\w.]*/g) || []).map(n => n.replace(/^live\./, "")).filter(n => Object.hasOwn(v, n));
    const fmt = x => typeof x === "number" ? (Number.isInteger(x) ? String(x) : x.toFixed(3).replace(/\.?0+$/, "")) : String(x);
    function template(src) {
      const parts = String(src).split(/(\{[^}]*\})/).map(s => (s.startsWith("{") && s.endsWith("}") ? parse(s.slice(1, -1)) : s));
      return () => parts.map(p => (typeof p === "function" ? fmt(p()) : p)).join("");
    }
    const sourceOf = n => n.split(".")[0];
    /* the sources */
    const SOURCES = {
      tilt() {
        const on = e => { if (e.gamma == null) return; hasTilt = true; v["tilt.x"] = FN.clamp(e.gamma / 45, -1, 1); v["tilt.y"] = FN.clamp((e.beta - 45) / 45, -1, 1) };
        const go = () => window.addEventListener("deviceorientation", on);
        if (window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission) DeviceOrientationEvent.requestPermission().then(s => s === "granted" && go()).catch(() => { }); else go();
      },
      motion() {
        let avg = 9.8, last = 0;
        const on = e => { const a = e.accelerationIncludingGravity; if (!a) return; const m = Math.hypot(a.x || 0, a.y || 0, a.z || 0); avg = avg * 0.95 + m * 0.05; const now = performance.now(); if (m - avg > 2.2 && now - last > 300) { last = now; v["motion.steps"]++; v["motion.step"] = 1 } };
        const go = () => window.addEventListener("devicemotion", on);
        if (window.DeviceMotionEvent && DeviceMotionEvent.requestPermission) DeviceMotionEvent.requestPermission().then(s => s === "granted" && go()).catch(() => { }); else go();
      },
      async face() {
        const video = document.createElement("video"); video.muted = true; video.playsInline = true;
        video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 320, height: 240 }, audio: false }); await video.play();
        const c = document.createElement("canvas"); c.width = 64; c.height = 48; const g = c.getContext("2d", { willReadFrequently: true });
        const detector = "FaceDetector" in window ? new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 }) : null;
        let prev = null, busy = false;
        const look = async () => {
          if (detector && !busy) {
            busy = true;
            try { const f = (await detector.detect(video))[0]; if (f) { const b = f.boundingBox; v["face.x"] = -((b.x + b.width / 2) / video.videoWidth * 2 - 1); v["face.y"] = (b.y + b.height / 2) / video.videoHeight * 2 - 1; v["face.size"] = b.width / video.videoWidth; v["face.seen"] = 1 } else v["face.seen"] = 0 } catch { }
            busy = false;
          } else if (!detector) {
            // no face detector in this browser: where the picture changes stands in for where the viewer is
            g.drawImage(video, 0, 0, 64, 48); const d = g.getImageData(0, 0, 64, 48).data, now = new Float32Array(64 * 48);
            let sx = 0, sy = 0, n = 0;
            for (let i = 0; i < now.length; i++) { now[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11; if (prev && Math.abs(now[i] - prev[i]) > 24) { sx += i % 64; sy += (i / 64) | 0; n++ } }
            prev = now;
            if (n > 12) { v["face.x"] = v["face.x"] * 0.7 + -((sx / n) / 32 - 1) * 0.3; v["face.y"] = v["face.y"] * 0.7 + ((sy / n) / 24 - 1) * 0.3; v["face.seen"] = 1; v["face.size"] = Math.min(1, n / 600) }
          }
          setTimeout(look, detector ? 80 : 50);
        };
        look();
      },
      async mic() {
        const ctx = new (window.AudioContext || window.webkitAudioContext)(); await ctx.resume();
        const src = ctx.createMediaStreamSource(await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }));
        const an = ctx.createAnalyser(); an.fftSize = 2048; src.connect(an);
        const buf = new Float32Array(an.fftSize), NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
        let avg = 0.01, lastClap = 0, group = 0;
        const tick = () => {
          an.getFloatTimeDomainData(buf);
          let rms = 0; for (const x of buf) rms += x * x; rms = Math.sqrt(rms / buf.length);
          v["mic.level"] = Math.min(1, rms * 4);
          const now = performance.now();
          if (rms > 0.08 && rms > avg * 4 && now - lastClap > 120) { lastClap = now; group++; v["mic.claps"] = group }
          if (group && now - lastClap > 900) { v["mic.clapped"] = group; group = 0; v["mic.claps"] = 0 }
          avg = avg * 0.97 + rms * 0.03;
          // pitch by autocorrelation, when the sound is loud enough to be a voice or a note
          if (rms > 0.02) {
            let best = 0, lag = 0;
            for (let k = Math.floor(ctx.sampleRate / 1000); k < Math.floor(ctx.sampleRate / 70); k++) { let s = 0; for (let i = 0; i < 1024; i++) s += buf[i] * buf[i + k]; if (s > best) { best = s; lag = k } }
            if (lag) { const hz = ctx.sampleRate / lag, midi = Math.round(69 + 12 * Math.log2(hz / 440)); v["mic.pitch"] = Math.round(hz); v["mic.midi"] = midi; v["mic.note"] = NOTES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1) }
          }
          requestAnimationFrame(tick);
        };
        tick();
      },
      place() { navigator.geolocation?.watchPosition(p => { v["place.lat"] = p.coords.latitude; v["place.lon"] = p.coords.longitude; v["place.accuracy"] = Math.round(p.coords.accuracy) }, () => { }, { enableHighAccuracy: true }) },
    };
    const NEEDS = { tilt: "tilt", motion: "motion", face: "face", mic: "mic", place: "place" };
    function frame() {
      const now = performance.now();
      v["time.t"] = (now - t0) / 1000; v["time.dt"] = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
      v["pointer.dx"] = mdx; v["pointer.dy"] = mdy; mdx = 0; mdy = 0;
      for (let i = vars.length - 1; i >= 0; i--) if (!vars[i].el.isConnected) vars.splice(i, 1);
      for (const x of vars) { try { const r = +x.run(); if (Number.isFinite(r)) v[x.name] = r } catch { } }
      if (!hasTilt) { v["tilt.x"] = v["pointer.x"]; v["tilt.y"] = v["pointer.y"] }
      for (const b of [...binds]) {
        if (!b.el.isConnected) { binds.delete(b); continue }
        try {
          if (b.kind === "style") for (const decl of b.run().split(";")) { const k = decl.indexOf(":"); if (k > 0) b.el.style.setProperty(decl.slice(0, k).trim(), decl.slice(k + 1).trim()) }
          else if (b.kind === "keep") { }
          else if (b.kind === "text") { const s = b.run(); if (b.el.textContent !== s) b.el.textContent = s }
          else { const now = !!b.run(); if (now && !b.prev) b.press(b.el, Object.fromEntries(b.names.map(n => [n, v[n]]))); b.prev = now }
        } catch { }
      }
      for (const p of pulses) v[p] = 0;
      raf = binds.size ? requestAnimationFrame(frame) : 0;
    }
    window.addEventListener("pointermove", e => { v["pointer.x"] = FN.clamp(e.clientX / innerWidth * 2 - 1, -1, 1); v["pointer.y"] = FN.clamp(e.clientY / innerHeight * 2 - 1, -1, 1) });
    // a page's bindings; the sources it names wait for one press of the button (browsers ask for that)
    function scan(root, box, press, readOnly, T) {
      const want = new Set();
      // the page's own values first, so that every expression below may name them
      const decls = [];
      root.querySelectorAll("[data-live-var]").forEach(n => {
        for (const st of n.getAttribute("data-live-var").split(";")) {
          const m = /^\s*(var\.[A-Za-z_]\w*)\s*=([\s\S]+)$/.exec(st);
          if (!m) { if (st.trim()) n.setAttribute("data-live-error", "write var.name = expression"); continue }
          if (!Object.hasOwn(v, m[1])) v[m[1]] = 0;
          decls.push([n, m[1], m[2]]);
        }
      });
      for (const [n, name, src] of decls) {
        try { const run = parse(src); used(src).forEach(x => NEEDS[sourceOf(x)] && want.add(NEEDS[sourceOf(x)])); vars.push({ name, run, el: n }); if (/\bkey\./.test(src)) keysUsed = true }
        catch (e) { n.setAttribute("data-live-error", String(e.message)) }
      }
      root.querySelectorAll("[data-live-lock]").forEach(n => { if (!n.__lock) { n.__lock = true; n.addEventListener("click", () => n.requestPointerLock?.()) } });
      if (vars.length || root.querySelector("[data-live-lock]")) binds.add({ el: box, kind: "keep", run: () => "" });
      root.querySelectorAll("[data-live-style],[data-live-text],[data-live-when]").forEach(n => {
        for (const [attr, kind] of [["data-live-style", "style"], ["data-live-text", "text"], ["data-live-when", "when"]]) {
          const src = n.getAttribute(attr); if (src == null) continue;
          try {
            const run = kind === "when" ? parse(src) : template(src);
            if (kind === "when" && (readOnly || !n.dataset.intent)) continue;
            used(src).forEach(x => NEEDS[sourceOf(x)] && want.add(NEEDS[sourceOf(x)]));
            if (/\bkey\./.test(src)) keysUsed = true;
            binds.add({ el: n, kind, run, names: used(src), press, prev: true });
          } catch (e) { n.setAttribute("data-live-error", String(e.message)) }
        }
      });
      need(box, want, readOnly, T);
      if (binds.size && !raf) raf = requestAnimationFrame(frame);
    }
    // the button goes inside the page's own shadow root when it has one: a child of the shadow's host is never drawn
    function need(box, want, readOnly, T) {
      const place = box.shadowRoot || box;
      const missing = [...want].filter(s => !started.has(s));
      place.querySelector(":scope > .lv-live")?.remove();
      if (missing.length && !readOnly) {
        const what = [...new Set(missing.map(x => ({ face: "camera", mic: "microphone", tilt: "motion", motion: "motion", place: "location" })[x] || x))].join(", ");
        const b = el("button", "lv-live", "\u25B6 " + (T("lvLiveStart") === "lvLiveStart" ? "Turn on " + what : T("lvLiveStart") + " (" + what + ")"));
        b.style.cssText = "display:block;margin:8px auto;padding:10px 16px;border-radius:10px;border:0;background:#6d5ce8;color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer;position:relative;z-index:5";
        b.onclick = async () => { b.remove(); for (const s of missing) { started.add(s); try { await SOURCES[s]() } catch (e) { started.delete(s); console.warn("live " + s + ": " + e.message) } } };
        place.prepend(b);
      }
    }
    // a stage that reads live values: its sources wait for the same button, and the values keep updating while it is shown
    function stage(box, srcs, readOnly, T) {
      const want = new Set(srcs.flatMap(used).map(sourceOf).filter(x => NEEDS[x]).map(x => NEEDS[x]));
      need(box, want, readOnly, T);
      binds.add({ el: box, kind: "keep", run: () => "" });
      if (!raf) raf = requestAnimationFrame(frame);
    }
    return { scan, stage, parse, template, values: v };
  })();
  window.KuronLive = LIVE;

  // mark(name, html): in edit mode, the HTML of a page as it is drawn with where each element is in its text
  window.KuronParts = function ({ send, tpl, rows, getState, T = k => k, readOnly = false, mark = null, onScene = null }) {
    const reg = {};
    const fire = (key, intent, payload) => {
      const r = reg[key]; if (!intent || readOnly) return Promise.resolve();
      r.waiting = (r.waiting || 0) + 1; r.box.classList.add("lv-wait");
      return Promise.resolve(send(key, intent, payload)).catch(() => { }).finally(() => { if (!--r.waiting) r.box.classList.remove("lv-wait") });
    };
    // values in braces, in text and in attributes (never inside a style element)
    const fill = (node, row) => {
      for (const n of [...node.childNodes]) {
        if (n.nodeType === 3) { if (n.nodeValue.includes("{")) n.nodeValue = tpl(n.nodeValue, row) }
        else if (n.nodeType === 1 && !/^(style|template)$/i.test(n.tagName)) {
          for (const a of [...n.attributes]) if (a.value.includes("{")) {
            const value = tpl(a.value, row, true);
            // data-* and ARIA expect true/false. Native boolean attributes are true even when set to "false".
            if (value === "false" && /^(checked|selected|hidden|disabled|required|readonly|multiple|open)$/.test(a.name))
              n.removeAttribute(a.name);
            else a.value = value;
          }
          fill(n, row);
        }
      }
    };

    /* ---------- page: a screen in the LLM's own HTML and CSS ---------- */
    // A repeated template may give every row the same input name. Bind its draft to the stable
    // collection/id pair, so sorting or redrawing cannot move an edit to a different item.
    const rowOf = f => f.type !== "radio" && f.__item?.id != null ? f.__item : null;
    const fieldKey = f => JSON.stringify([rowOf(f)?.collection, rowOf(f)?.id, f.name]);
    const belongs = (f, item) => !rowOf(f) || (rowOf(f).collection === item?.collection && rowOf(f).id === item.id);
    function page(c, key, ctx) {
      const r = reg[key] ||= { box: el("div", "pg"), values: new Map(), images: new Map() };
      if (!r.root) { r.root = r.box.attachShadow({ mode: "open" }); shadows.add(r.root); r.root.addEventListener("submit", e => e.preventDefault()) }
      const src = String((getState() || {})[c.field] || ""), html = mark ? mark(c.field, src) : src, active = r.root.activeElement, focus = active?.name && fieldKey(active);
      r.root.textContent = "";
      if (!html.trim()) { r.root.append(el("small", "", T("lvNoDrawing"))); return r.box }
      const doc = new DOMParser().parseFromString(html, "text/html"), body = doc.body;
      body.prepend(...doc.head.querySelectorAll("style, template"));
      for (let i = 0; i < 4; i++) {
        const els = [...body.querySelectorAll("[data-include]")];
        if (!els.length) break;
        for (const element of els) {
          const v = (getState() || {})[element.getAttribute("data-include")];
          if (typeof v === "string") {
            const d = new DOMParser().parseFromString(mark ? mark(element.getAttribute("data-include"), v) : v, "text/html");
            element.replaceWith(...d.head.querySelectorAll("style, template"), ...d.body.childNodes);
          } else {
            element.remove();
          }
        }
      }
      fill(body, null);
      // <template data-each="collection" data-where='{"property":value, ...}' data-sort="property" data-empty="…"> is written once per item
      body.querySelectorAll("template[data-each]").forEach(t => {
        const d = t.dataset; let where = null, ok = true;
        if (d.where) { try { where = JSON.parse(d.where) } catch { ok = false } if (ok && (where === null || typeof where !== "object" || Array.isArray(where))) ok = false }
        const pairs = ok && where ? Object.entries(where) : [];
        let list = !ok ? [] : rows({ source: d.each, whereField: pairs.length ? pairs[0][0] : undefined, whereValue: pairs.length ? String(pairs[0][1]) : undefined, sortField: d.sort, sortValues: d.sortValues ? d.sortValues.split("|") : [], sortDesc: d.sortDirection === "descending" });
        for (const [k, v] of pairs.slice(1)) { const keep = new Set(rows({ source: d.each, whereField: k, whereValue: String(v) }).map((r) => r.index)); list = list.filter((r) => keep.has(r.index)) }
        const out = doc.createDocumentFragment();
        for (const { item } of list) {
          const f = t.content.cloneNode(true); fill(f, item);
          f.querySelectorAll("[data-intent],[data-drop-intent],[data-drag],input[name],select[name],textarea[name]").forEach(n => n.__item = item && typeof item === "object" ? { collection: d.each, ...item } : null);
          out.append(f);
        }
        if (!list.length && d.empty) out.append(doc.createTextNode(d.empty));
        t.replaceWith(out);
      });
      body.querySelectorAll("[data-svg]").forEach((n) => {
        const s = n.getAttribute("data-svg") || ""; n.removeAttribute("data-svg");
        if (!s.trim().startsWith("<svg")) return;
        const r = new DOMParser().parseFromString(s, "image/svg+xml").documentElement;
        if (r.nodeName !== "svg") return;
        r.querySelectorAll("script,foreignObject,iframe,image,use").forEach((x) => x.remove());
        [r, ...r.querySelectorAll("*")].forEach((x) => [...x.attributes].forEach((a) => { const name = a.name.toLowerCase(), v = a.value.toLowerCase(); if (name.startsWith("on") || name.endsWith("href") || v.includes("javascript:") || v.includes("url(")) x.removeAttribute(a.name) }));
        n.replaceChildren(doc.importNode(r, true));
      });
      clean(body);
      const base = el("style"); base.textContent = ":host{display:block;contain:layout paint}[data-intent]:not(input):not(select):not(textarea){cursor:pointer;transition:transform .06s}[data-intent]:not(input):not(select):not(textarea):active{transform:translateY(1px) scale(.97);filter:brightness(.92)}[data-drag]{cursor:grab}";
      r.root.append(base, ...[...body.childNodes].map(n => document.adoptNode(n)));
      const fields = [...r.root.querySelectorAll("input[name],select[name],textarea[name]")], val = f => f.type === "checkbox" ? f.checked : f.value;
      const present = new Set(fields.map(fieldKey));
      for (const map of [r.values, r.images]) for (const k of map.keys()) if (!present.has(k)) map.delete(k);
      fields.forEach(f => {
        const k = fieldKey(f);
        if (f.type === "file") {
          // a file the person chooses: its text (CSV, JSON, plain text…) goes with the next press as an input; a picture
          // goes as the press's picture (the system model sees it with look); anything else goes by name, type and size
          f.disabled = f.disabled || readOnly;
          f.addEventListener("change", async () => {
            const file = f.files && f.files[0];
            r.images.delete(k); r.values.delete(k);
            if (!file) return;
            const about = { name: file.name, type: file.type || "", size: file.size };
            if (/^image\//.test(file.type)) {
              const url = await new Promise(ok => { const im = new Image(); im.onload = () => { const k = Math.min(1, 1024 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas"); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL("image/jpeg", 0.8)) }; im.onerror = () => ok(null); im.src = URL.createObjectURL(file) });
              if (url) r.images.set(k, url); r.values.set(k, { ...about, picture: !!url });
            } else if (/^text\/|json|csv|xml|yaml|markdown/.test(file.type) || /\.(csv|tsv|txt|md|json|xml|ya?ml|log|html?|svg)$/i.test(file.name)) {
              const t = await file.text(); r.values.set(k, { ...about, text: t.slice(0, 100000), ...(t.length > 100000 ? { cut: true } : {}) });
            } else r.values.set(k, { ...about, note: "kuron passes on the text of text files and pictures; this file's contents were not read" });
          });
          return;
        }
        if (r.values.has(k)) {
          const saved = r.values.get(k);
          if (f.type === "checkbox") f.checked = !!saved;
          else if (f.type === "radio") f.checked = f.value === saved;
          else if (f.tagName !== "SELECT" || [...f.options].some(o => o.value === saved)) f.value = saved;
          else r.values.delete(k);
        }
        const update = () => { if (f.type !== "radio" || f.checked) r.values.set(k, val(f)) };
        f.addEventListener("input", update);
        f.addEventListener("change", update);
        f.disabled = f.disabled || readOnly;
      });
      // data-download="value" data-filename="report.csv": touching it saves that value as a file on the device
      r.root.querySelectorAll("[data-download]").forEach(n => {
        n.style.cursor = "pointer";
        n.addEventListener("click", e => {
          e.stopPropagation();
          const v = (getState() || {})[n.dataset.download]; if (v == null) return;
          const name = n.dataset.filename || n.dataset.download, text = typeof v === "string" ? v : JSON.stringify(v, null, 2);
          const type = /\.csv$/i.test(name) ? "text/csv" : /\.svg$/i.test(name) ? "image/svg+xml" : /\.html?$/i.test(name) ? "text/html" : /\.json$/i.test(name) ? "application/json" : "text/plain";
          const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: type + ";charset=utf-8" })); a.download = name; document.body.append(a); a.click(); setTimeout(() => (URL.revokeObjectURL(a.href), a.remove()), 1000);
        });
      });
      const sentFields = item => fields.filter(f => belongs(f, item) && (f.type !== "radio" || f.checked));
      const inputs = item => Object.fromEntries(sentFields(item).map(f => [f.name, f.type === "file" ? r.values.get(fieldKey(f)) : val(f)]));
      wire(r.root, { screen: ctx.screen, inputs, hasFields: fields.length > 0, readOnly,
        fire: async (intent, payload) => {
          const sent = new Map(sentFields(payload.item).map(f => [fieldKey(f), r.values.get(fieldKey(f))]));
          const images = [...sent.keys()].map(k => r.images.get(k)).filter(Boolean);
          const reply = await fire(key, intent, { ...payload, ...(images.length ? { images } : {}) });
          if (reply?.keepInputs) return;
          // The host may already have rendered a new page or the user may have typed ahead.
          for (const f of r.root.querySelectorAll("input[name],textarea[name]")) {
            const k = fieldKey(f);
            if (!sent.has(k) || sent.get(k) !== r.values.get(k) || /^(checkbox|radio|range|color)$/.test(f.type)) continue;
            r.images.delete(k); r.values.delete(k);
            f.value = f.type === "file" ? "" : f.defaultValue;
          }
        } });
      if (focus) fields.find(f => fieldKey(f) === focus)?.focus({ preventScroll: true });
      // where each element came from (data-from), shown when the person rests the pointer on it
      r.root.querySelectorAll("[data-from]").forEach(n => { if (!n.title) n.title = T("lvFrom") === "lvFrom" ? "from: " + n.dataset.from : T("lvFrom") + ": " + n.dataset.from });
      // live values the page binds (data-live-*): sensed many times a second; a data-live-when turning true presses once
      LIVE.scan(r.root, r.box, (n, live) => fire(key, n.dataset.intent, { screen: ctx.screen, item: n.__item || null, inputs: { ...plain(n.dataset), live } }), readOnly, T);
      return r.box;
    }

    /* ---------- stage: bodies that move every frame and the reflexes the LLM declared for them ---------- */
    const num = v => Array.isArray(v) ? +v[0] + Math.random() * (+v[1] - +v[0]) : +v || 0;
    const is = (b, sel) => sel != null && (b.id === sel || b.tags.includes(sel));
    function make(b, S) {
      const size = num(b.size) || 24, r = num(b.r ?? (b.shape === "circle" ? b.radius : 0)), text = b.text == null ? null : String(b.text);
      const w = num(b.w) || (r ? r * 2 : b.shape === "text" ? size * Math.max(1, [...(text || "")].length) * 0.9 : 20), h = num(b.h) || (r ? r * 2 : b.shape === "text" ? size * 1.2 : 20);
      const o = { id: b.id || "", tags: [].concat(b.tags || []), shape: b.shape || "rect", x: num(b.x), y: num(b.y), w, h, vx: num(b.vx), vy: num(b.vy), ax: num(b.ax), ay: num(b.ay),
        fill: b.fill || "#8aa", stroke: b.stroke || null, text, size, edges: b.edges || "none", follow: b.follow || null, keys: b.keys || null, life: num(b.life), born: S.t, radius: num(b.radius), on: {} };
      // live: {ax: "tilt.x * 600", ...}: these fields follow live values on every frame (see LIVE above)
      if (b.live && typeof b.live === "object") o.live = Object.entries(b.live).filter(([k]) => ["x", "y", "vx", "vy", "ax", "ay", "w", "h"].includes(k)).flatMap(([k, src]) => { try { return [[k, LIVE.parse(src)]] } catch { return [] } });
      o.base = { vx: o.vx, vy: o.vy }; return o;
    }
    const brief = b => b ? { id: b.id, tags: b.tags, x: Math.round(b.x), y: Math.round(b.y), ...(b.text ? { text: b.text } : {}) } : undefined;
    function start(r, key, def) {
      if (r.sim) stages.delete(r.sim);
      cancelAnimationFrame(r.raf); r.raf = 0; r.sim = null; r.note.textContent = "";
      if (!def || typeof def !== "object") return;
      const W = +def.width || 400, H = +def.height || 300;
      r.canvas.width = W * 2; r.canvas.height = H * 2; r.canvas.style.aspectRatio = W + " / " + H;
      const S = r.sim = { W, H, def, t: 0, bodies: [], counters: { ...(def.counters || {}) }, clock: {}, side: {}, done: new Set(), contacts: new Set(), paused: false, pointer: null, telling: 0, rules: Array.isArray(def.rules) ? def.rules : [] };
      (def.bodies || []).forEach(b => S.bodies.push(make(b, S)));
      S.live = () => r.sim === S && r.box.isConnected;
      const liveSrc = [...(def.bodies || []).flatMap(b => (b && b.live && typeof b.live === "object" ? Object.values(b.live) : [])), ...S.rules.filter(x => x.when === "live").map(x => x.test)].map(String);
      if (liveSrc.length) LIVE.stage(r.box, liveSrc, readOnly, T);
      S.wants = e => S.bodies.some(b => b.keys && Object.keys(b.keys).some(k => sameKey(k, e))) || S.rules.some(x => x.when === "key" && sameKey(x.key, e));
      S.key = e => {
        if (S.paused) return false; let used = false;
        for (const b of S.bodies) if (b.keys) for (const [k, o] of Object.entries(b.keys)) if (o && o.push && sameKey(k, e)) { if (o.push.vx !== undefined) b.vx = num(o.push.vx); if (o.push.vy !== undefined) b.vy = num(o.push.vy); used = true }
        S.rules.forEach(x => { if (x.when === "key" && sameKey(x.key, e)) { act(r, key, S, x, {}); used = true } });
        return used;
      };
      stages.add(S);
      if (def.camera && !readOnly) camera(r); else if (r.stream) { r.stream.getTracks().forEach(t => t.stop()); r.stream = null; r.video.hidden = true }
      let last = performance.now();
      const frame = now => { if (r.sim !== S) return; r.raf = requestAnimationFrame(frame); const dt = Math.min(0.05, (now - last) / 1000); last = now; if (!r.box.isConnected) return; if (!S.paused && !readOnly) step(r, key, S, dt); paint(r, S) };
      r.raf = requestAnimationFrame(frame); paint(r, S);
    }
    async function camera(r) {
      if (r.stream) return;
      try { r.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false }); r.video.srcObject = r.stream; r.video.hidden = false; await r.video.play().catch(() => { }) }
      catch (e) { r.note.textContent = T("error") + ": " + e.message }
    }
    function picture(r) {
      const v = r.video; if (!r.stream || !v.videoWidth) return null;
      const c = el("canvas"), w = Math.min(640, v.videoWidth); c.width = w; c.height = Math.round(w * v.videoHeight / v.videoWidth); c.getContext("2d").drawImage(v, 0, 0, c.width, c.height); return c.toDataURL("image/jpeg", 0.7);
    }
    function act(r, key, S, rule, hit) {
      const who = sel => sel === "a" || sel == null ? (hit.a ? [hit.a] : []) : sel === "b" ? (hit.b ? [hit.b] : []) : S.bodies.filter(b => is(b, sel));
      for (const a of rule.then || []) {
        if (a.do === "remove") who(a.who).forEach(b => b.gone = true);
        else if (a.do === "stop") who(a.who).forEach(b => { b.vx = b.vy = 0; b.base = { vx: 0, vy: 0 } });
        else if (a.do === "set") who(a.who).forEach(b => { for (const [k, v] of Object.entries(a.props || {})) { b[k] = typeof b[k] === "number" ? num(v) : v; if (k === "vx" || k === "vy") b.base[k] = b[k] } });
        else if (a.do === "bounce") who(a.who).forEach(b => {
          const other = b === hit.a ? hit.b : hit.a;
          if (!other) { if (hit.side === "left" || hit.side === "right") b.vx = -b.vx; else b.vy = -b.vy; return }
          const ox = (b.w + other.w) / 2 - Math.abs(b.x - other.x), oy = (b.h + other.h) / 2 - Math.abs(b.y - other.y);
          if (ox < oy) { b.vx = Math.sign(b.x - other.x || 1) * Math.abs(b.vx || other.vx); b.x += Math.sign(b.x - other.x || 1) * ox } else { b.vy = Math.sign(b.y - other.y || 1) * Math.abs(b.vy || other.vy); b.y += Math.sign(b.y - other.y || 1) * oy }
        });
        else if (a.do === "spawn" && a.body && S.bodies.length < 300) S.bodies.push(make(a.body, S));
        else if (a.do === "count") S.counters[a.counter] = (+S.counters[a.counter] || 0) + (a.by === undefined ? 1 : num(a.by));
        else if (a.do === "pause") S.paused = true;
        else if (a.do === "resume") S.paused = false;
        else if (a.do === "tell" && a.intent && (a.pause || S.telling < 1)) {
          // the only way out of the stage: something that means something happened, in the LLM's own words
          const img = a.picture ? picture(r) : null; S.telling++; if (a.pause) S.paused = true;
          fire(key, a.intent, { screen: r.screen, item: null, inputs: { counters: { ...S.counters }, seconds: Math.round(S.t), ...(hit.a ? { a: brief(hit.a) } : {}), ...(hit.b ? { b: brief(hit.b) } : {}), ...(hit.side ? { edge: hit.side } : {}) }, ...(img ? { images: [img] } : {}) })
            .finally(() => { S.telling--; if (a.pause && r.sim === S) S.paused = false });
        }
      }
    }
    function step(r, key, S, dt) {
      S.t += dt;
      const run = (when, test, hit) => S.rules.forEach(x => { if (x.when === when && test(x)) act(r, key, S, x, hit) });
      run("live", x => { try { x.__f ||= LIVE.parse(x.test); const now = !!x.__f(); const go = now && x.__was === false; x.__was = now; return go } catch { return false } }, {});
      for (const b of S.bodies) {
        if (b.keys) for (const ax of ["vx", "vy"]) {
          let set; for (const [k, o] of Object.entries(b.keys)) if (o && o.set && o.set[ax] !== undefined && held.has(k === "Space" ? " " : k)) set = +o.set[ax];
          if (set !== undefined) { b[ax] = set; b.on[ax] = true } else if (b.on[ax]) { b[ax] = b.base[ax]; b.on[ax] = false }
        }
        if (b.follow && S.pointer) { if (b.follow !== "pointer-y") b.x = S.pointer.x; if (b.follow !== "pointer-x") b.y = S.pointer.y }
        if (b.live) for (const [k, f] of b.live) { const x = +f(); if (Number.isFinite(x)) b[k] = x }
        b.vx += b.ax * dt; b.vy += b.ay * dt; b.x += b.vx * dt; b.y += b.vy * dt;
        if (b.life && S.t - b.born > b.life) b.gone = true;
        const L = b.x - b.w / 2, R = b.x + b.w / 2, U = b.y - b.h / 2, D = b.y + b.h / 2;
        // a body that starts outside (something about to fall or flow in) has not left: it leaves once it has been in, or is heading away
        const out = R < 0 ? "left" : L > S.W ? "right" : D < 0 ? "top" : U > S.H ? "bottom" : null; if (!out) b.seen = true;
        const away = out && (b.seen || (out === "left" && b.vx < 0) || (out === "right" && b.vx > 0) || (out === "top" && b.vy < 0) || (out === "bottom" && b.vy > 0));
        const side = b.edges === "leave" ? (away ? out : null) : out && !b.seen ? null : (L <= 0 ? "left" : R >= S.W ? "right" : U <= 0 ? "top" : D >= S.H ? "bottom" : null);
        if (side && b.edges === "bounce") { if (side === "left") { b.x = b.w / 2; b.vx = Math.abs(b.vx) } if (side === "right") { b.x = S.W - b.w / 2; b.vx = -Math.abs(b.vx) } if (side === "top") { b.y = b.h / 2; b.vy = Math.abs(b.vy) } if (side === "bottom") { b.y = S.H - b.h / 2; b.vy = -Math.abs(b.vy) } }
        if (side && b.edges === "stop") { b.x = Math.max(b.w / 2, Math.min(S.W - b.w / 2, b.x)); b.y = Math.max(b.h / 2, Math.min(S.H - b.h / 2, b.y)); if (side === "left" || side === "right") b.vx = 0; else b.vy = 0 }
        if (b.edges === "wrap") { if (R < 0) b.x = S.W + b.w / 2; else if (L > S.W) b.x = -b.w / 2; if (D < 0) b.y = S.H + b.h / 2; else if (U > S.H) b.y = -b.h / 2 }
        if (side && b.edges === "leave") b.gone = true;
        if (side && b.edges !== "wrap" && b.on.edge !== side) run("edge", x => is(b, x.a) && (!x.edge || x.edge === "any" || x.edge === side), { a: b, side });
        b.on.edge = side;
      }
      const touching = new Set();
      for (const x of S.rules) if (x.when === "touch") for (const A of S.bodies) if (!A.gone && is(A, x.a)) for (const B of S.bodies) {
        if (B === A || B.gone || !is(B, x.b) || Math.abs(A.x - B.x) * 2 >= A.w + B.w || Math.abs(A.y - B.y) * 2 >= A.h + B.h) continue;
        const k = S.rules.indexOf(x) + ":" + S.bodies.indexOf(A) + ":" + S.bodies.indexOf(B); touching.add(k + "#" + A.born + "#" + B.born);
        if (!S.contacts.has(k + "#" + A.born + "#" + B.born)) act(r, key, S, x, { a: A, b: B });
      }
      S.contacts = touching;
      S.rules.forEach((x, i) => {
        if (x.when === "every" && +x.seconds > 0) { S.clock[i] = (S.clock[i] || 0) + dt; if (S.clock[i] >= +x.seconds) { S.clock[i] = 0; act(r, key, S, x, {}) } }
        if (x.when === "count" && !S.done.has(i)) {
          // "reaches" from whichever side the counter started on: lives falling to 0 as much as a score rising to 100
          const v = +S.counters[x.counter] || 0, want = +x.reaches; if (!S.side[i]) S.side[i] = Math.sign(want - v);
          if (S.side[i] && (S.side[i] > 0 ? v >= want : v <= want)) { S.done.add(i); act(r, key, S, x, {}) }
        }
      });
      if (S.bodies.some(b => b.gone)) S.bodies = S.bodies.filter(b => !b.gone);
    }
    function paint(r, S) {
      const g = r.canvas.getContext("2d"); g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, S.W, S.H);
      if (S.def.background && !(S.def.camera && r.stream)) { g.fillStyle = S.def.background; g.fillRect(0, 0, S.W, S.H) }
      const words = t => tpl(String(t).replace(/\{([^{}]+)\}/g, (m, k) => S.counters[k.trim()] !== undefined ? S.counters[k.trim()] : m), null);
      for (const b of S.bodies) {
        g.fillStyle = b.fill; g.strokeStyle = b.stroke || "transparent"; g.lineWidth = 3;
        if (b.shape === "circle") { g.beginPath(); g.ellipse(b.x, b.y, b.w / 2, b.h / 2, 0, 0, Math.PI * 2); g.fill(); if (b.stroke) g.stroke() }
        else if (b.shape === "rect") { g.beginPath(); if (g.roundRect) g.roundRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, b.radius || 0); else g.rect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h); if (b.fill !== "none") g.fill(); if (b.stroke) g.stroke() }
        if (b.text != null) { g.fillStyle = b.shape === "text" ? b.fill : (b.textFill || "#fff"); g.font = `${b.size}px system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(words(b.text), b.x, b.y) }
      }
      if (S.paused && S.telling) { g.fillStyle = "rgba(0,0,0,.35)"; g.fillRect(0, 0, S.W, S.H) }
    }
    function stage(c, key, ctx) {
      const r = reg[key] ||= { box: el("div", "stg"), canvas: el("canvas"), video: el("video"), note: el("small", "stg-note") };
      if (!r.built) {
        r.built = true; r.video.muted = true; r.video.playsInline = true; r.video.hidden = true; r.box.append(r.video, r.canvas, r.note);
        const at = e => { const b = r.canvas.getBoundingClientRect(), S = r.sim; return S ? { x: (e.clientX - b.left) / b.width * S.W, y: (e.clientY - b.top) / b.height * S.H } : null };
        r.canvas.style.touchAction = "none";
        r.canvas.addEventListener("pointermove", e => { if (r.sim) r.sim.pointer = at(e) });
        r.canvas.addEventListener("pointerdown", e => {
          const S = r.sim, p = at(e); if (!S || !p || S.paused || readOnly) return; S.pointer = p;
          S.rules.forEach(x => { if (x.when !== "tap") return; if (x.a == null) return act(r, key, S, x, {}); const b = S.bodies.find(b => is(b, x.a) && Math.abs(b.x - p.x) * 2 <= b.w && Math.abs(b.y - p.y) * 2 <= b.h); if (b) act(r, key, S, x, { a: b }) });
        });
      }
      r.screen = ctx.screen;
      const def = (getState() || {})[c.field], json = JSON.stringify(def || null);
      if (json !== r.json || (r.sim && !r.raf)) { r.json = json; start(r, key, def) }
      return r.box;
    }

    /* ---------- scene: a 3D world the LLM declared (set_scene), drawn every frame by ui/scene3d.js ---------- */
    function scene(c, key, ctx) {
      const r = reg[key] ||= { box: el("div", "scn"), canvas: el("canvas"), note: el("small", "stg-note") };
      r.field = c.field;
      if (!r.built) {
        r.built = true;
        r.box.style.cssText = "position:relative;width:100%;aspect-ratio:16/10;background:#021626;border-radius:10px;overflow:hidden";
        r.canvas.style.cssText = "width:100%;height:100%;display:block;cursor:crosshair";
        r.note.style.cssText = "position:absolute;left:8px;bottom:6px;color:#cfe;font:11px system-ui,sans-serif;opacity:.75;pointer-events:none";
        r.box.append(r.canvas, r.note);
        // how the drawing went is told back (onScene), so the designer knows without the person looking
        const tell = (st) => { try { onScene && onScene(r.field, st) } catch { } };
        if (!window.KuronScene3D) { r.note.textContent = "scene3d.js is not loaded"; tell({ ok: false, error: "the 3D renderer (scene3d.js) did not load in this window" }) }
        else window.KuronScene3D.mount(r.canvas, () => (getState() || {})[r.field], { onError: m => { r.note.textContent = m.slice(0, 300); console.warn("scene: " + m); tell({ ok: false, error: m.slice(0, 600) }) } })
          .then(h => {
            r.scene = h; r.note.textContent = readOnly ? "" : (T("scnHint") === "scnHint" ? "WASD · drag to look · Q/E · Shift" : T("scnHint"));
            setTimeout(() => { const V = window.KuronLive ? window.KuronLive.values : {}; if (r.box.isConnected) tell({ ok: true, ms: V["scene.ms"], fps: V["scene.fps"], scale: Math.round(h.scale * 100) / 100, size: [r.canvas.width, r.canvas.height] }) }, 2500);
          })
          .catch(e => { const m = (navigator.gpu ? "" : "WebGPU is not available here. ") + e.message; r.note.textContent = m; console.warn("scene: " + e.message); tell({ ok: false, error: m.slice(0, 600) }) });
      }
      return r.box;
    }

    return {
      page, stage, scene,
      // what can be touched inside pages right now (their shadow roots are not reached from outside)
      candidates() { const out = []; for (const k of Object.keys(reg)) { const r = reg[k]; if (r.root && r.box.isConnected) r.root.querySelectorAll("[data-ahead]").forEach(n => out.push(n.getAttribute("data-ahead"))) } return out },
      reset() { for (const k of Object.keys(reg)) { const r = reg[k]; cancelAnimationFrame(r.raf); if (r.sim) stages.delete(r.sim); if (r.stream) r.stream.getTracks().forEach(t => t.stop()); if (r.root) shadows.delete(r.root); delete reg[k] } },
    };
  };
  window.KuronParts.wire = wire;
  window.KuronParts.stages = stages;   // the running stages, for looking at them while developing
})();
