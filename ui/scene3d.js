/* kuron scene3d (2026-12-11): a generic real-time 3D renderer on WebGPU, driven only by a declaration.
   The designer never writes shader or script code: it declares a scene (JSON) with set_scene, and this renderer draws
   any such scene the same way. Nothing in here knows about a particular idea; it knows water and air, ground, shapes,
   plants, creatures and particles, light and fog, and a camera.

   The declaration (every field optional):
   { medium: { kind: "water"|"air", surface: y, near: color, far: color, deep: color, density, absorb: [r,g,b],
               rays: 0..2, caustics: 0..2, waves: 0..2 },
     sun: { dir: [x,y,z], color, strength },
     ground: { base, height, scale, rough, extent, colors: [low, high, slope],
               canyon: { depth, width, along: [x,z], wander } },
     shapes: [ { type: sphere|ellipsoid|box|capsule|torus|arch|cone|hull, at: [x,y,z], size: [x,y,z], turn, tilt,
                 rough: 0..1, color, float } ],                                  (up to 64)
     plants: [ { kind: kelp|blade|fan|coral|sponge|tuft|boulder, count, at: [x,z], radius, height: [min,max], width,
                 colors: [base, tip], sparkle: color, iridescent: 0..1, sway } ],
     life:   [ { kind: school|manta|bubbles|specks, count, at: [x,y,z], radius, size, color, speed } ],
     camera: { fly: true, at: [x,y,z], yaw, pitch, speed, fov } — yaw/pitch/at may be live expressions ("var.yaw"),
     quality: { scale: 0..1, steps } }
   Live values it gives back to pages: scene.ms (frame time), scene.fps, scene.x/y/z, scene.yaw. */
(() => {
  const SHAPES = ["sphere", "ellipsoid", "box", "capsule", "torus", "arch", "cone", "hull"];
  const PLANTS = { kelp: 0, blade: 0, tuft: 0, fan: 1, coral: 1, sponge: 2, boulder: 3 };
  const LIFE = { school: 0, manta: 1, bubbles: 2, specks: 3 };
  const MAX_SHAPES = 64, MAX_GROUPS = 32;
  const col = (c, d) => {
    const s = String(c || d || "#888").trim(), m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
    if (!m) return col(d || "#888");
    const h = m[1].length === 3 ? m[1].replace(/./g, x => x + x) : m[1];
    return [0, 2, 4].map(i => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2)); // to linear
  };
  const n = (v, d) => (Number.isFinite(+v) ? +v : d);
  const v3 = (v, d) => (Array.isArray(v) ? [n(v[0], d[0]), n(v[1], d[1]), n(v[2], d[2])] : d);
  const range = (v, d) => (Array.isArray(v) ? [n(v[0], d[0]), n(v[1], v[0] ?? d[1])] : [n(v, d[0]), n(v, d[1])]);
  function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) }

  const WGSL_COMMON = /* wgsl */`
struct U {
  vp: mat4x4f, ivp: mat4x4f,
  cam: vec4f, res: vec4f,
  fogNear: vec4f, fogFar: vec4f, absorb: vec4f, sunDir: vec4f, sunCol: vec4f,
  terr: vec4f, canyon: vec4f, canyon2: vec4f, tc0: vec4f, tc1: vec4f, tc2: vec4f, deep: vec4f,
};
struct Shape { a: vec4f, b: vec4f, c: vec4f, d: vec4f };
struct Group { base: vec4f, tip: vec4f, spark: vec4f, misc: vec4f };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> shapes: array<Shape>;
@group(0) @binding(2) var<storage, read> groups: array<Group>;
@group(0) @binding(3) var<storage, read> inst: array<vec4f>;
fn hash2(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn hash3(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(127.1, 311.7, 74.7))) * 43758.5453); }
fn noise2(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2f(1.0, 0.0)), w.x), mix(hash2(i + vec2f(0.0, 1.0)), hash2(i + vec2f(1.0, 1.0)), w.x), w.y);
}
fn noise3(p: vec3f) -> f32 {
  let i = floor(p); let f = fract(p); let w = f * f * (3.0 - 2.0 * f);
  let a = mix(mix(hash3(i), hash3(i + vec3f(1, 0, 0)), w.x), mix(hash3(i + vec3f(0, 1, 0)), hash3(i + vec3f(1, 1, 0)), w.x), w.y);
  let b = mix(mix(hash3(i + vec3f(0, 0, 1)), hash3(i + vec3f(1, 0, 1)), w.x), mix(hash3(i + vec3f(0, 1, 1)), hash3(i + vec3f(1, 1, 1)), w.x), w.y);
  return mix(a, b, w.z);
}
fn fbm2n(p0: vec2f, oct: i32) -> f32 {
  var p = p0; var s = 0.0; var a = 0.5;
  for (var i = 0; i < oct; i++) { s += a * noise2(p); p = mat2x2f(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
  return s;
}
fn fbm2(p: vec2f) -> f32 { return fbm2n(p, 6); }
fn fbm3(p0: vec3f) -> f32 {
  var p = p0; var s = 0.0; var a = 0.5;
  for (var i = 0; i < 4; i++) { s += a * noise3(p); p = p * 2.03 + vec3f(1.7, 9.2, 3.1); a *= 0.5; }
  return s;
}
// the ground: rolling noise, ridges, a wandering canyon, and walls far out that fog hides
fn groundHn(xz: vec2f, oct: i32) -> f32 {
  let sc = u.terr.z;
  let n = fbm2n(xz * sc, oct);
  let r = 1.0 - abs(fbm2n(xz * sc * 1.9 + vec2f(13.0, 7.0), max(oct - 2, 2)) * 2.0 - 1.0);
  var h = u.terr.x + u.terr.y * (n * 1.2 - 0.6 + u.terr.w * 0.5 * r * r);
  let d = normalize(vec2f(u.canyon.z, u.canyon.w) + vec2f(1e-4, 0.0));
  let along = dot(xz, d);
  let side = dot(xz, vec2f(-d.y, d.x)) + sin(along * 0.012) * 40.0 * u.canyon2.x + sin(along * 0.031 + 2.0) * 12.0 * u.canyon2.x;
  let w = max(u.canyon.y, 1.0);
  let carve = 1.0 - smoothstep(w * 0.35, w, abs(side));
  let lip = smoothstep(w * 0.6, w * 1.1, abs(side)) * (1.0 - smoothstep(w * 1.1, w * 2.2, abs(side)));
  h = h - u.canyon.x * carve + u.canyon.x * 0.45 * lip * (0.6 + 0.4 * n);
  let far = length(xz) / max(u.canyon2.y, 10.0);
  h = h + smoothstep(0.82, 1.0, far) * 90.0;
  return h;
}
fn groundH(xz: vec2f) -> f32 { return groundHn(xz, 6); }
// caustics: the bright net of light under waves, from two drifting cell patterns (cell edges = where light gathers)
fn cellEdge(p: vec2f, t: f32) -> f32 {
  let i = floor(p); let f = fract(p);
  var d1 = 8.0; var d2 = 8.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let g = vec2f(f32(x), f32(y));
    let h = vec2f(hash2(i + g), hash2(i + g + vec2f(19.1, 7.3)));
    let o = 0.5 + 0.45 * sin(t * 0.6 + 6.2831 * h);
    let d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
  } }
  return d2 - d1;
}
fn caustic(xz: vec2f, t: f32) -> f32 {
  let p = xz * 0.16 + vec2f(noise2(xz * 0.05 + t * 0.05), noise2(xz * 0.05 - t * 0.04)) * 1.2;
  let a = 1.0 - smoothstep(0.0, 0.22, cellEdge(p, t));
  let b = 1.0 - smoothstep(0.0, 0.22, cellEdge(p * 1.37 + vec2f(3.1, 1.7), t * 1.3));
  return (a * a + b * b * 0.6) * 0.9;
}
fn waterFog(col: vec3f, dist: f32, rd: vec3f, py: f32) -> vec3f {
  let k = u.fogNear.w;
  let ext = vec3f(1.55, 1.0, 0.72) * k * (0.6 + u.absorb.xyz * 0.9);
  let T = exp(-ext * dist);
  let up = clamp(rd.y * 0.5 + 0.5, 0.0, 1.0);
  let depthFade = clamp((u.fogFar.w - py) / 160.0, 0.0, 1.0);
  var fc = mix(u.fogNear.xyz, u.fogFar.xyz, smoothstep(0.0, 1.0, 1.0 - exp(-dist * k * 0.5)) * 0.8);
  fc = mix(fc, u.deep.xyz, smoothstep(0.55, 0.0, up) * 0.6 + depthFade * 0.25);
  fc = fc * (0.85 + 0.35 * smoothstep(0.4, 1.0, up));
  fc = fc + u.sunCol.xyz * pow(max(dot(rd, u.sunDir.xyz), 0.0), 6.0) * 0.22 * u.sunCol.w;
  return col * T + fc * (1.0 - T);
}
fn lightAt(p: vec3f, nrm: vec3f) -> vec3f {
  let below = max(u.fogFar.w - p.y, 0.0);
  let att = exp(-u.absorb.xyz * below * 0.035);
  let proj = p.xz + u.sunDir.xz / max(u.sunDir.y, 0.2) * below;
  let ca = caustic(proj, u.cam.w) * u.sunDir.w * smoothstep(-0.2, 0.6, nrm.y);
  let diff = max(dot(nrm, u.sunDir.xyz), 0.0);
  let amb = mix(u.deep.xyz * 1.2, u.fogNear.xyz * 0.85, nrm.y * 0.5 + 0.5);
  return u.sunCol.xyz * att * (diff * (0.5 + ca * 1.4)) + amb * 0.27;
}
`;

  const WGSL_RAY = WGSL_COMMON + /* wgsl */`
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> VO {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  var o: VO; o.pos = vec4f(p, 0.0, 1.0); o.uv = p; return o;
}
fn rotY(p: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }
fn rotX(p: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }
fn sdEll(p: vec3f, r: vec3f) -> f32 { let k0 = length(p / r); let k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / max(k1, 1e-4); }
fn shapeD(i: i32, p: vec3f) -> f32 {
  let s = shapes[i];
  let bob = sin(u.cam.w * 0.35 + f32(i) * 1.7) * s.d.y;
  var q = rotX(rotY(p - s.a.xyz - vec3f(0.0, bob, 0.0), -s.c.w), -s.d.x);
  let z = s.b.xyz; let t = i32(s.a.w + 0.5);
  var d = 1e9;
  if (t == 0) { d = length(q) - z.x; }
  else if (t == 1) { d = sdEll(q, z); }
  else if (t == 2) { let r = min(min(z.x, z.y), z.z) * 0.18; let b = abs(q) - z + r; d = length(max(b, vec3f(0.0))) + min(max(b.x, max(b.y, b.z)), 0.0) - r; }
  else if (t == 3) { let y = clamp(q.y, -z.y, z.y); d = length(q - vec3f(0.0, y, 0.0)) - z.x; }
  else if (t == 4) { d = length(vec2f(length(q.xz) - z.x, q.y)) - z.y; }
  else if (t == 5) {
    d = length(vec2f(length(q.xy) - z.x, q.z)) - z.y;
    d = max(d, -q.y);
    if (q.y < 0.0) { let leg = length(vec2f(abs(q.x) - z.x, q.z)) - z.y; d = max(leg, -(q.y + z.z)); }
  }
  else if (t == 6) { let h = clamp(q.y / max(z.y, 1e-3), 0.0, 1.0); d = max(length(q.xz) - z.x * (1.0 - h), max(-q.y, q.y - z.y)); }
  else if (t == 7) { let e = sdEll(q, z); d = max(abs(e) - max(z.x, 1.0) * 0.08, q.y - z.y * 0.35); }
  let rough = s.b.w;
  // the rough surface costs noise: only near the shape
  let reach = max(max(z.x, z.y), z.z) * 0.5 + 3.0;
  if (rough > 0.0 && d < reach) { d = d + (fbm3(p * 0.35) - 0.5) * rough * min(min(z.x, z.y), max(z.z, 0.5)) * 0.9 * (1.0 - smoothstep(reach * 0.6, reach, d)); }
  return d;
}
var<private> hitMat: i32;
var<private> lod: i32 = 5;
fn sceneD(p: vec3f) -> f32 {
  // rock: the ground height, roughened in three dimensions so walls get ledges and overhangs
  var rock = (noise3(p * 0.07) - 0.5) * 7.0;
  if (lod > 3) { rock = rock + (noise3(p * 0.21) - 0.5) * 2.2; }
  var d = (p.y - groundHn(p.xz, lod) + rock * u.terr.w * smoothstep(-1.0, 6.0, groundHn(p.xz, 2) - u.terr.x + 4.0)) * 0.5;
  hitMat = 0;
  let ns = i32(u.canyon2.z);
  for (var i = 0; i < ns; i++) {
    let sd = shapeD(i, p);
    if (sd < d) { d = sd; hitMat = i + 1; }
  }
  return d;
}
fn normalAt(p: vec3f, e: f32) -> vec3f {
  let k = vec2f(1.0, -1.0);
  return normalize(k.xyy * sceneD(p + k.xyy * e) + k.yyx * sceneD(p + k.yyx * e) + k.yxy * sceneD(p + k.yxy * e) + k.xxx * sceneD(p + k.xxx * e));
}
struct FO { @location(0) color: vec4f, @location(1) dist: vec4f, @builtin(frag_depth) depth: f32 };
@fragment fn fs(v: VO) -> FO {
  let ndc = vec2f(v.uv.x, v.uv.y);
  let a = u.ivp * vec4f(ndc, 0.0, 1.0); let b = u.ivp * vec4f(ndc, 1.0, 1.0);
  let ro = u.cam.xyz; let rd = normalize(b.xyz / b.w - a.xyz / a.w);
  let farD = u.canyon2.y * 1.15;
  var t = 0.2; var hit = false;
  let steps = i32(u.canyon2.w);
  let jit = hash2(v.pos.xy + fract(u.cam.w) * 91.0);
  t = t + jit * 0.3;
  for (var i = 0; i < steps; i++) {
    let p = ro + rd * t;
    lod = select(3, 5, t < 40.0);
    let d = sceneD(p);
    if (d < 0.0015 * t + 0.002) { hit = true; break; }
    t = t + max(d, 0.02 + t * 0.002);
    if (t > farD) { break; }
  }
  var o: FO;
  if (hit) {
    let p = ro + rd * t;
    lod = select(3, 5, t < 40.0);
    let _d = sceneD(p); let mat = hitMat;
    let nr = normalAt(p, 0.004 * t + 0.01);
    var alb: vec3f;
    if (mat == 0) {
      let slope = 1.0 - nr.y;
      let hn = clamp((p.y - u.terr.x + u.terr.y * 0.5) / max(u.terr.y * 1.6, 1.0), 0.0, 1.0);
      let grain = fbm2(p.xz * 0.35) * 0.5 + noise2(p.xz * 3.1) * 0.25 + noise3(p * 1.7) * 0.2;
      alb = mix(u.tc0.xyz, u.tc1.xyz, hn) * (0.65 + grain);
      let patchy = smoothstep(0.45, 0.7, fbm2(p.xz * 0.05 + vec2f(40.0)));
      alb = mix(alb, alb * vec3f(0.75, 1.05, 0.8), patchy * 0.6);
      alb = mix(alb, u.tc2.xyz * (0.6 + grain * 0.8), smoothstep(0.22, 0.6, slope));
    } else {
      let s = shapes[mat - 1];
      let grain = fbm3(p * 0.8);
      alb = s.c.xyz * (0.65 + grain * 0.7);
    }
    var ao = 1.0;
    for (var k = 1; k < 4; k++) { let h = f32(k) * 0.6; ao = ao - (h - sceneD(p + nr * h)) * 0.16 / f32(k); }
    ao = clamp(ao, 0.2, 1.0);
    var sh = 1.0;
    if (t < 70.0) {
      lod = 3; var st = 0.3 + hash2(v.pos.xy + fract(u.cam.w) * 37.0) * 0.6;
      for (var k = 0; k < 18; k++) { let h = sceneD(p + nr * 0.15 + u.sunDir.xyz * st); sh = min(sh, 6.0 * h / st); st = st + clamp(h, 0.25, 3.0); if (sh < 0.02 || st > 40.0) { break; } }
      sh = mix(clamp(sh, 0.0, 1.0), 1.0, smoothstep(40.0, 70.0, t));
    }
    let L = lightAt(p, nr);
    let amb = mix(u.deep.xyz * 1.2, u.fogNear.xyz * 0.85, nr.y * 0.5 + 0.5) * 0.27;
    var c = alb * (amb + (L - amb) * (0.25 + 0.75 * sh)) * ao;
    c = waterFog(c, t, rd, p.y);
    o.color = vec4f(c, 1.0); o.dist = vec4f(t, 0.0, 0.0, 1.0);
    let clip = u.vp * vec4f(p, 1.0); o.depth = clamp(clip.z / clip.w, 0.0, 1.0);
  } else {
    // open water; looking up, the wavy surface and the bright window above
    var c = waterFog(vec3f(0.0), 1e4, rd, ro.y);
    if (rd.y > 0.0) {
      let ts = (u.fogFar.w - ro.y) / rd.y;
      if (ts > 0.0) {
        let sp = ro + rd * ts;
        let w = noise2(sp.xz * 0.06 + vec2f(u.cam.w * 0.05, u.cam.w * 0.03)) + noise2(sp.xz * 0.15 - vec2f(u.cam.w * 0.07, 0.0)) * 0.5;
        let win = smoothstep(0.35, 0.85, rd.y);
        let sky = mix(u.fogNear.xyz * 1.6, u.sunCol.xyz * 1.4, win) * (0.75 + 0.5 * pow(w * 0.67, 2.0) * u.sunCol.w);
        let glint = pow(max(dot(rd, u.sunDir.xyz), 0.0), 64.0) * 3.0;
        c = mix(c, waterFog(sky + glint, ts, rd, ro.y), smoothstep(0.12, 0.6, rd.y));
      }
    }
    o.color = vec4f(c, 1.0); o.dist = vec4f(farD, 0.0, 0.0, 1.0); o.depth = 0.9999999;
  }
  return o;
}
`;

  // plants: one draw for every group, the mesh made from the vertex number; instances say where and how big
  const WGSL_PLANT = WGSL_COMMON + /* wgsl */`
struct VO { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) nrm: vec3f, @location(2) uvk: vec4f, @location(3) @interpolate(flat) gi: u32 };
const SEG: u32 = 64u;
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  let i0 = inst[ii * 2u]; let i1 = inst[ii * 2u + 1u];
  let gi = u32(i1.z); let g = groups[gi]; let kind = u32(g.misc.x);
  let base = vec3f(i0.x, groundH(i0.xy) - 0.3, i0.y);
  let h = i0.z; let ph = i0.w; let w = i1.x; let sway = i1.y;
  var lp = vec3f(0.0); var nrm = vec3f(0.0, 0.0, 1.0); var uv = vec2f(0.0);
  if (kind == 0u) {
    // two crossed ribbons, SEG segments high
    let q = vi % (SEG * 6u); let plane = vi / (SEG * 6u);
    let tri = q % 6u; let seg = q / 6u;
    let side = select(0.0, 1.0, tri == 1u || tri == 2u || tri == 4u);
    let up = select(0.0, 1.0, tri == 2u || tri == 4u || tri == 5u);
    let y = (f32(seg) + up) / f32(SEG);
    // leaves along a thin stipe: each leaf swells and narrows again
    let leafN = max(h / 4.5, 2.0);
    let lf = fract(y * leafN + ph * 3.0);
    let leaf = pow(sin(lf * 3.14159), 0.7);
    let width = w * (0.12 + 0.88 * leaf * smoothstep(0.0, 0.08, y)) * (1.0 - y * 0.35);
    let li = floor(y * leafN + ph * 3.0);
    let dir = select(-1.0, 1.0, fract(li * 0.5) < 0.25);
    let x = select((side - 0.5) * w * 0.12, side * width * dir, leaf > 0.05);
    let ang = ph * 6.28 + f32(plane) * 1.5708 + li * 0.9;
    lp = vec3f(cos(ang) * x, y * h - side * leaf * 0.5, sin(ang) * x);
    nrm = normalize(vec3f(-sin(ang), 0.35, cos(ang)));
    uv = vec2f(side, y);
  } else if (kind == 1u) {
    // three crossed cards: fans, corals, foliage (the shape is cut in the fragment)
    let q = vi % 6u; let plane = min(vi / 6u, 2u);
    let side = select(0.0, 1.0, q == 1u || q == 2u || q == 4u);
    let up = select(0.0, 1.0, q == 2u || q == 4u || q == 5u);
    let ang = ph * 6.28 + f32(plane) * 1.047;
    let x = (side - 0.5) * w;
    lp = vec3f(cos(ang) * x, up * h, sin(ang) * x);
    nrm = normalize(vec3f(-sin(ang), 0.3, cos(ang)));
    uv = vec2f(side, up);
  } else if (kind == 2u) {
    // a barrel: 14 sides, 5 rings, open at the top
    let q = vi % 6u; let quad = vi / 6u; let side = quad % 14u; let ring = min(quad / 14u, 4u);
    let a0 = f32(side + select(0u, 1u, q == 1u || q == 2u || q == 4u)) / 14.0 * 6.28318;
    let yy = (f32(ring) + select(0.0, 1.0, q == 2u || q == 4u || q == 5u)) / 5.0;
    let r = w * (0.8 + 0.35 * sin(yy * 3.14159)) * (1.0 + 0.08 * sin(a0 * 5.0 + ph * 9.0));
    lp = vec3f(cos(a0) * r, yy * h, sin(a0) * r);
    nrm = normalize(vec3f(cos(a0), 0.2, sin(a0)));
    uv = vec2f(a0 / 6.28318, yy);
  } else {
    // a lumpy boulder: a latitude-longitude ball
    let q = vi % 6u; let quad = vi / 6u; let lo = quad % 12u; let la = min(quad / 12u, 7u);
    let ua = f32(lo + select(0u, 1u, q == 1u || q == 2u || q == 4u)) / 12.0 * 6.28318;
    let va = (f32(la) + select(0.0, 1.0, q == 2u || q == 4u || q == 5u)) / 8.0 * 3.14159;
    var d = vec3f(sin(va) * cos(ua), cos(va), sin(va) * sin(ua));
    let lump = 0.75 + 0.5 * noise3(d * 2.3 + vec3f(ph * 17.0));
    lp = d * vec3f(w, h * 0.5, w) * lump + vec3f(0.0, h * 0.25, 0.0);
    nrm = d;
    uv = vec2f(ua, va);
  }
  // sway with the water, more at the top
  let k = pow(clamp(lp.y / max(h, 0.01), 0.0, 1.0), 1.4) * sway;
  let t = u.cam.w;
  lp = lp + vec3f(sin(t * 0.7 + ph * 6.0 + lp.y * 0.08), 0.0, cos(t * 0.55 + ph * 4.0 + lp.y * 0.06)) * k * (0.6 + h * 0.06);
  let wp = base + lp;
  var o: VO; o.pos = u.vp * vec4f(wp, 1.0); o.wp = wp; o.nrm = nrm; o.uvk = vec4f(uv, ph, f32(kind)); o.gi = gi;
  return o;
}
struct FO { @location(0) color: vec4f, @location(1) dist: vec4f };
@fragment fn fs(v: VO, @builtin(front_facing) ff: bool) -> FO {
  let g = groups[v.gi]; let kind = u32(v.uvk.w + 0.5); let uv = v.uvk.xy;
  var nr = normalize(v.nrm); if (!ff) { nr = -nr; }
  var alb = mix(g.base.xyz, g.tip.xyz, clamp(uv.y, 0.0, 1.0));
  if (kind == 1u) {
    // a branching silhouette from noise: fans, corals and leaves
    let x = (uv.x - 0.5) * 2.0;
    let br = abs(x) - (1.0 - uv.y) * 0.9 - 0.05;
    let n = noise2(vec2f(x * 4.0 + v.uvk.z * 30.0, uv.y * 7.0));
    let fan = n - 0.35 - uv.y * 0.15 - abs(x) * 0.35;
    if (max(-br, fan) < 0.0 && fan < 0.0) { discard; }
    if (uv.y < 0.03) { discard; }
  }
  if (kind == 0u) {
    if (abs(uv.x - 0.5) > 0.49) { discard; }
  }
  let vd = normalize(u.cam.xyz - v.wp);
  if (g.misc.y > 0.0) {
    // iridescence: the hue turns with the angle it is seen from
    let f = 1.0 - abs(dot(vd, nr));
    let hue = vec3f(0.5 + 0.5 * cos(6.28 * (f * 1.2 + vec3f(0.0, 0.33, 0.67) + v.uvk.z)));
    alb = mix(alb, alb * 0.5 + hue * 0.6, g.misc.y * f);
  }
  var c = alb * lightAt(v.wp, nr);
  // translucency: light through thin leaves
  c = c + alb * u.sunCol.xyz * max(dot(-nr, u.sunDir.xyz), 0.0) * 0.35;
  if (g.spark.w > 0.0) {
    let cell = floor(v.wp * 2.5);
    let r = hash3(cell + vec3f(v.uvk.z * 13.0));
    let tw = 0.5 + 0.5 * sin(u.cam.w * 2.5 + r * 60.0);
    let dd = length(fract(v.wp * 2.5) - 0.5);
    if (r > 0.97) { c = c + g.spark.xyz * g.spark.w * tw * smoothstep(0.35, 0.0, dd) * 2.5; }
  }
  let dist = length(v.wp - u.cam.xyz);
  var o: FO; o.color = vec4f(waterFog(c, dist, -vd, v.wp.y), 1.0); o.dist = vec4f(dist, 0.0, 0.0, 1.0);
  return o;
}
`;

  // life: schools of fish, mantas, bubbles and specks, moved by time alone (no simulation state to keep)
  const WGSL_LIFE = WGSL_COMMON + /* wgsl */`
struct VO { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) nrm: vec3f, @location(2) uvk: vec4f, @location(3) @interpolate(flat) gi: u32 };
fn schoolCenter(c: vec3f, r: f32, sp: f32, k: f32, t: f32) -> vec3f {
  let a = t * sp * 0.05 + k * 6.28;
  return c + vec3f(cos(a) * r, sin(a * 1.7 + k) * r * 0.15, sin(a * 1.3) * r);
}
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  let i0 = inst[ii * 2u]; let i1 = inst[ii * 2u + 1u];
  let gi = u32(i1.z); let g = groups[gi]; let kind = u32(g.misc.x);
  let t = u.cam.w; let sp = g.misc.z; let size = i1.x;
  var wp = vec3f(0.0); var nrm = vec3f(0.0, 1.0, 0.0); var uv = vec2f(0.0);
  if (kind == 0u || kind == 1u) {
    // a body seen from its path: forward along the path, wings or a tail that beat
    var c: vec3f; var fwd: vec3f;
    if (kind == 0u) {
      let k = i0.w; let c0 = schoolCenter(i0.xyz, i1.y, sp, floor(k * 3.0), t);
      let c1 = schoolCenter(i0.xyz, i1.y, sp, floor(k * 3.0), t + 0.2);
      let off = vec3f(sin(k * 91.0 + t * 0.4), sin(k * 37.0) * 0.4, cos(k * 53.0 + t * 0.3)) * (2.0 + 6.0 * fract(k * 13.0));
      c = c0 + off; fwd = normalize(c1 - c0 + vec3f(1e-4));
    } else {
      let k = i0.w; let a = t * sp * 0.02 + k * 6.28;
      c = i0.xyz + vec3f(cos(a) * i1.y, sin(a * 2.0) * 4.0, sin(a) * i1.y);
      let a1 = a + 0.01; let c1 = i0.xyz + vec3f(cos(a1) * i1.y, sin(a1 * 2.0) * 4.0, sin(a1) * i1.y);
      fwd = normalize(c1 - c + vec3f(1e-5));
    }
    let side = normalize(cross(vec3f(0.0, 1.0, 0.0), fwd)); let up = cross(fwd, side);
    // the mesh: a 6x4 grid over the body, x across, z along
    let q = vi % 6u; let cell = vi / 6u; let cx = cell % 6u; let cz = min(cell / 6u, 3u);
    let gx = (f32(cx + select(0u, 1u, q == 1u || q == 2u || q == 4u)) / 6.0) * 2.0 - 1.0;
    let gz = (f32(cz + select(0u, 1u, q == 2u || q == 4u || q == 5u)) / 4.0) * 2.0 - 1.0;
    var lx: f32; var ly: f32; var lz: f32;
    if (kind == 0u) {
      let body = 1.0 - gz * gz;
      lx = gx * 0.18 * body; ly = gx * 0.0 + (1.0 - abs(gx)) * 0.22 * body; lz = gz * 0.6;
      lx = lx + sin(t * 9.0 + i0.w * 50.0 + gz * 3.0) * 0.08 * (gz + 1.0) * 0.5;
    } else {
      let span = 1.0 - abs(gz) * 0.6;
      lx = gx * 1.6 * span; lz = gz * 0.8 - abs(gx) * 0.35;
      ly = sin(t * 1.4 + i0.w * 5.0 - abs(gx) * 1.2) * pow(abs(gx), 1.6) * 0.45 + (1.0 - abs(gx)) * 0.08;
    }
    wp = c + (side * lx + up * ly - fwd * lz) * size;
    nrm = normalize(up + side * gx * 0.3);
    uv = vec2f(gx, gz);
  } else {
    // bubbles and specks: camera-facing quads
    let q = vi % 6u;
    let cx = select(-1.0, 1.0, q == 1u || q == 2u || q == 4u); let cy = select(-1.0, 1.0, q == 2u || q == 4u || q == 5u);
    var p: vec3f;
    if (kind == 2u) {
      let hgt = max(u.fogFar.w - i0.y, 1.0);
      let yy = fract(i0.w + t * sp * 0.02 / hgt * 10.0) * hgt;
      p = vec3f(i0.x + sin(t * 2.0 + i0.w * 30.0) * 0.3, i0.y + yy, i0.z + cos(t * 1.7 + i0.w * 20.0) * 0.3);
    } else {
      // specks live in a box around the camera, so there are always some near
      let box = i1.y * 2.0;
      let drift = vec3f(sin(t * 0.1 + i0.w * 9.0), cos(t * 0.07 + i0.w * 7.0) * 0.3 + 0.1, cos(t * 0.09 + i0.w * 5.0)) * t * sp * 0.05;
      p = i0.xyz + drift;
      p = u.cam.xyz + (fract((p - u.cam.xyz) / box + 0.5) - 0.5) * box;
    }
    let toCam = normalize(u.cam.xyz - p);
    let sd = normalize(cross(vec3f(0.0, 1.0, 0.0), toCam)); let upv = cross(toCam, sd);
    wp = p + (sd * cx + upv * cy) * size;
    nrm = toCam; uv = vec2f(cx, cy);
  }
  var o: VO; o.pos = u.vp * vec4f(wp, 1.0); o.wp = wp; o.nrm = nrm; o.uvk = vec4f(uv, i0.w, f32(kind)); o.gi = gi;
  return o;
}
struct FO { @location(0) color: vec4f, @location(1) dist: vec4f };
@fragment fn fsSolid(v: VO, @builtin(front_facing) ff: bool) -> FO {
  let g = groups[v.gi]; var nr = normalize(v.nrm); if (!ff) { nr = -nr; }
  let vd = normalize(u.cam.xyz - v.wp);
  var alb = mix(g.base.xyz, g.tip.xyz, clamp(v.uvk.y * 0.5 + 0.5, 0.0, 1.0));
  if (u32(v.uvk.w + 0.5) == 1u) { alb = mix(alb, g.tip.xyz, smoothstep(0.2, 0.9, abs(v.uvk.x))); }
  var c = alb * lightAt(v.wp, nr);
  let h = normalize(u.sunDir.xyz + vd);
  c = c + u.sunCol.xyz * pow(max(dot(nr, h), 0.0), 40.0) * 0.6 * g.misc.y;
  let dist = length(v.wp - u.cam.xyz);
  var o: FO; o.color = vec4f(waterFog(c, dist, -vd, v.wp.y), 1.0); o.dist = vec4f(dist, 0.0, 0.0, 1.0);
  return o;
}
@fragment fn fsGlow(v: VO) -> @location(0) vec4f {
  let g = groups[v.gi]; let r = length(v.uvk.xy);
  if (r > 1.0) { discard; }
  let dist = length(v.wp - u.cam.xyz);
  var a: f32; var c: vec3f;
  if (u32(v.uvk.w + 0.5) == 2u) {
    let rim = smoothstep(0.6, 0.95, r) * (1.0 - smoothstep(0.95, 1.0, r));
    let hl = smoothstep(0.35, 0.0, length(v.uvk.xy - vec2f(-0.35, 0.4)));
    c = g.base.xyz * 1.4 + vec3f(hl * 1.5); a = rim * 0.6 + hl * 0.8;
  } else {
    a = (1.0 - r * r) * 0.55; c = g.base.xyz * 1.6;
  }
  let fade = exp(-dist * u.fogNear.w * 1.2);
  return vec4f(c * a * fade, a * fade);
}
`;

  const WGSL_POST = WGSL_COMMON + /* wgsl */`
@group(1) @binding(0) var colTex: texture_2d<f32>;
@group(1) @binding(1) var distTex: texture_2d<f32>;
@group(1) @binding(2) var samp: sampler;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> VO {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  var o: VO; o.pos = vec4f(p, 0.0, 1.0); o.uv = vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); return o;
}
fn shaft(p: vec3f, t: f32) -> f32 {
  let below = max(u.fogFar.w - p.y, 0.0);
  let proj = p.xz + u.sunDir.xz / max(u.sunDir.y, 0.2) * below;
  let n = noise2(proj * 0.045 + vec2f(t * 0.03, t * 0.02)) * 0.65 + noise2(proj * 0.11 - vec2f(t * 0.05, 0.0)) * 0.35;
  return pow(smoothstep(0.42, 0.95, n), 2.0) * exp(-below * 0.012);
}
@fragment fn fs(v: VO) -> @location(0) vec4f {
  var c = textureSampleLevel(colTex, samp, v.uv, 0.0).xyz;
  let dist = textureSampleLevel(distTex, samp, v.uv, 0.0).x;
  // god rays: light shafts gathered along the view ray, up to what it hits
  let ndc = vec2f(v.uv.x * 2.0 - 1.0, 1.0 - v.uv.y * 2.0);
  let a = u.ivp * vec4f(ndc, 0.0, 1.0); let b = u.ivp * vec4f(ndc, 1.0, 1.0);
  let rd = normalize(b.xyz / b.w - a.xyz / a.w);
  let maxT = min(dist, 160.0);
  let N = 14;
  let jit = fract(hash2(v.pos.xy) + fract(u.cam.w * 7.13));
  var acc = 0.0;
  for (var i = 0; i < N; i++) {
    let tt = (f32(i) + jit) / f32(N) * maxT;
    let p = u.cam.xyz + rd * tt;
    acc = acc + shaft(p, u.cam.w) * exp(-tt * u.fogNear.w * 1.1);
  }
  let phase = 0.35 + 0.65 * pow(max(dot(rd, u.sunDir.xyz), 0.0), 3.0);
  c = c + u.sunCol.xyz * acc / f32(N) * maxT * 0.012 * u.absorb.w * phase;
  // tone map (filmic), a soft vignette, and dither so the deep gradients do not band
  c = c * 0.95;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  let q = v.uv - 0.5; c = c * (1.0 - dot(q, q) * 0.55);
  c = pow(clamp(c, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
  let dn = (hash2(v.pos.xy + fract(u.cam.w) * 17.0) + hash2(v.pos.yx * 1.3) - 1.0) / 255.0;
  return vec4f(c + dn, 1.0);
}
`;

  /* ---------- the declaration, read into numbers ---------- */
  function read(def) {
    const d = def && typeof def === "object" ? def : {};
    const m = d.medium || {}, s = d.sun || {}, gr = d.ground || {}, cy = gr.canyon || {}, cam = d.camera || {}, ql = d.quality || {};
    const shapes = (Array.isArray(d.shapes) ? d.shapes : []).slice(0, MAX_SHAPES).map(x => ({
      type: Math.max(0, SHAPES.indexOf(x.type)), at: v3(x.at, [0, 0, 0]), size: v3(Array.isArray(x.size) ? x.size : [n(x.size, 3), n(x.size, 3), n(x.size, 3)], [3, 3, 3]),
      turn: n(x.turn, 0) * Math.PI / 180, tilt: n(x.tilt, 0) * Math.PI / 180, rough: Math.min(1, Math.max(0, n(x.rough, 0.3))), color: col(x.color, "#5a6a6a"), float: n(x.float, 0),
    }));
    const groups = [], plants = [], life = [];
    for (const p of (Array.isArray(d.plants) ? d.plants : [])) {
      if (groups.length >= MAX_GROUPS || !(p.kind in PLANTS)) continue;
      const c = p.colors || [], gi = groups.length, kind = PLANTS[p.kind];
      groups.push({ base: col(c[0], "#2f6b35"), tip: col(c[1] || c[0], "#9ab845"), spark: [...col(p.sparkle, "#000"), p.sparkle ? 1 : 0], misc: [kind, Math.min(1, n(p.iridescent, 0)), 0, 0] });
      plants.push({ gi, kind: p.kind, count: Math.min(20000, Math.max(0, Math.round(n(p.count, 50)))), at: Array.isArray(p.at) ? [n(p.at[0], 0), n(p.at[p.at.length === 3 ? 2 : 1], 0)] : [0, 0], radius: n(p.radius, 60), height: range(p.height, p.kind === "kelp" ? [25, 55] : p.kind === "tuft" ? [0.6, 1.4] : [1.5, 4]), width: n(p.width, p.kind === "kelp" ? 1.6 : p.kind === "tuft" ? 0.25 : 1.6), sway: n(p.sway, p.kind === "boulder" || p.kind === "sponge" ? 0 : 1) });
    }
    for (const l of (Array.isArray(d.life) ? d.life : [])) {
      if (groups.length >= MAX_GROUPS || !(l.kind in LIFE)) continue;
      const gi = groups.length, kind = LIFE[l.kind], c = Array.isArray(l.color) ? l.color : [l.color];
      groups.push({ base: col(c[0], kind === 2 ? "#cfefff" : kind === 3 ? "#e8f0c0" : "#9ab0c0"), tip: col(c[1] || c[0], "#e8f4ff"), spark: [0, 0, 0, 0], misc: [kind, kind === 0 ? 1 : 0.3, n(l.speed, 1), 0] });
      life.push({ gi, kind: l.kind, count: Math.min(20000, Math.max(0, Math.round(n(l.count, kind === 1 ? 2 : 100)))), at: v3(l.at, [0, 0, 0]), radius: n(l.radius, kind === 3 ? 30 : 40), size: n(l.size, kind === 1 ? 4 : kind === 0 ? 0.8 : kind === 2 ? 0.12 : 0.05) });
    }
    return {
      water: m.kind !== "air", surface: n(m.surface, 40), near: col(m.near, "#45c8d8"), far: col(m.far, "#0b3f78"), deep: col(m.deep, "#041a36"),
      density: n(m.density, 0.012), absorb: v3(m.absorb, [0.45, 0.12, 0.06]), rays: n(m.rays, 1), caustics: n(m.caustics, 1), waves: n(m.waves, 1),
      sunDir: (() => { const v = v3(s.dir, [0.25, 1, 0.2]), l = Math.hypot(...v) || 1; return v.map(x => x / l) })(), sunCol: col(s.color, "#eafff6").map(x => x * n(s.strength, 1.3)),
      ground: { base: n(gr.base, -10), height: n(gr.height, 16), scale: n(gr.scale, 0.012), rough: n(gr.rough, 1), extent: n(gr.extent, 320), colors: [col((gr.colors || [])[0], "#2f5e58"), col((gr.colors || [])[1], "#857a62"), col((gr.colors || [])[2], "#3b5f66")] },
      canyon: { depth: n(cy.depth, 0), width: n(cy.width, 30), along: Array.isArray(cy.along) ? [n(cy.along[0], 1), n(cy.along[1], 0)] : [1, 0.3], wander: n(cy.wander, 1) },
      shapes, groups, plants, life,
      camera: { fly: cam.fly !== false, at: Array.isArray(cam.at) ? cam.at : [0, 5, 0], yaw: cam.yaw ?? 0, pitch: cam.pitch ?? 0, speed: n(cam.speed, 8), fov: n(cam.fov, 62) },
      quality: { scale: Math.min(1, Math.max(0.3, n(ql.scale, 0.75))), steps: Math.min(256, Math.max(32, Math.round(n(ql.steps, 140)))), msaa: ql.msaa === 1 ? 1 : 4 },
    };
  }

  // the same ground height as the shaders, for placing the camera above it (and nothing else)
  function groundJS(S, x, z) {
    return S.ground.base; // the shaders keep the exact surface; the camera only needs a floor guess
  }

  /* ---------- small matrix helpers that write into arrays made once ---------- */
  function perspective(o, fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2); o.fill(0);
    o[0] = f / aspect; o[5] = f; o[10] = far / (near - far); o[11] = -1; o[14] = far * near / (near - far);
  }
  function lookDir(o, eye, fwd) {
    const up = [0, 1, 0];
    let zx = -fwd[0], zy = -fwd[1], zz = -fwd[2];
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    const xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    o[0] = xx; o[1] = yx; o[2] = zx; o[3] = 0; o[4] = xy; o[5] = yy; o[6] = zy; o[7] = 0; o[8] = xz; o[9] = yz; o[10] = zz; o[11] = 0;
    o[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]); o[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]); o[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]); o[15] = 1;
  }
  function mul(o, a, b) {
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s }
  }
  function invert(o, m) {
    const a = m, b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6],
      b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
    const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06; if (!det) return; const id = 1 / det;
    o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * id; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * id; o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * id; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * id;
    o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * id; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * id; o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * id; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * id;
    o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * id; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * id; o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * id; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * id;
    o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * id; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * id; o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * id; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * id;
  }

  /* ---------- the renderer ---------- */
  let devP = null;
  function device() {
    if (!navigator.gpu) return Promise.reject(Error("this browser has no WebGPU"));
    return devP ||= navigator.gpu.requestAdapter({ powerPreference: "high-performance" }).then(a => { if (!a) throw Error("no WebGPU adapter"); return a.requestDevice() });
  }

  async function mount(canvas, getDef, opts = {}) {
    const live = window.KuronLive, V = live ? live.values : {};
    const dev = await device();
    const ctx = canvas.getContext("webgpu"), fmt = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({ device: dev, format: fmt, alphaMode: "opaque" });
    const errors = [];
    dev.addEventListener?.("uncapturederror", e => { if (errors.length < 5) errors.push(e.error.message) });
    const mod = code => dev.createShaderModule({ code });
    const mRay = mod(WGSL_RAY), mPlant = mod(WGSL_PLANT), mLife = mod(WGSL_LIFE), mPost = mod(WGSL_POST);
    for (const [name, m] of [["ray", mRay], ["plant", mPlant], ["life", mLife], ["post", mPost]]) {
      const info = await m.getCompilationInfo?.(); const bad = info && info.messages.filter(x => x.type === "error");
      if (bad && bad.length) throw Error(name + " shader: " + bad.slice(0, 3).map(x => x.lineNum + ": " + x.message).join(" | "));
    }
    const U_FLOATS = 32 + 16 * 4, ubuf = dev.createBuffer({ size: U_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const uf = new Float32Array(U_FLOATS);
    const sbuf = dev.createBuffer({ size: MAX_SHAPES * 64, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const gbuf = dev.createBuffer({ size: MAX_GROUPS * 64, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    let plantBuf = null, lifeBuf = null, plantN = [], lifeN = [];
    const bgl = dev.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
      { binding: 2, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
      { binding: 3, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } } ] });
    const bglPost = dev.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } } ] });
    const lay = dev.createPipelineLayout({ bindGroupLayouts: [bgl] }), layPost = dev.createPipelineLayout({ bindGroupLayouts: [bgl, bglPost] });
    let S = read(getDef()), msaa = S.quality.msaa;
    const targets = (blendGlow) => [
      { format: "rgba16float", ...(blendGlow ? { blend: { color: { srcFactor: "one", dstFactor: "one-minus-src-alpha" }, alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" } } } : {}) },
      { format: "r16float", ...(blendGlow ? { writeMask: 0 } : {}) }];
    const depthS = (write) => ({ format: "depth32float", depthWriteEnabled: write, depthCompare: "less" });
    const ms = () => ({ count: msaa });
    let pipes = null;
    function makePipes() {
      pipes = {
        ray: dev.createRenderPipeline({ layout: lay, vertex: { module: mRay, entryPoint: "vs" }, fragment: { module: mRay, entryPoint: "fs", targets: targets(false) }, primitive: { topology: "triangle-list" }, depthStencil: depthS(true), multisample: ms() }),
        plant: dev.createRenderPipeline({ layout: lay, vertex: { module: mPlant, entryPoint: "vs" }, fragment: { module: mPlant, entryPoint: "fs", targets: targets(false) }, primitive: { topology: "triangle-list", cullMode: "none" }, depthStencil: depthS(true), multisample: { ...ms(), alphaToCoverageEnabled: false } }),
        life: dev.createRenderPipeline({ layout: lay, vertex: { module: mLife, entryPoint: "vs" }, fragment: { module: mLife, entryPoint: "fsSolid", targets: targets(false) }, primitive: { topology: "triangle-list", cullMode: "none" }, depthStencil: depthS(true), multisample: ms() }),
        glow: dev.createRenderPipeline({ layout: lay, vertex: { module: mLife, entryPoint: "vs" }, fragment: { module: mLife, entryPoint: "fsGlow", targets: targets(true) }, primitive: { topology: "triangle-list" }, depthStencil: depthS(false), multisample: ms() }),
        post: dev.createRenderPipeline({ layout: layPost, vertex: { module: mPost, entryPoint: "vs" }, fragment: { module: mPost, entryPoint: "fs", targets: [{ format: fmt }] }, primitive: { topology: "triangle-list" } }),
      };
    }
    makePipes();
    let bg0 = null;
    function upload() {
      const sh = new Float32Array(MAX_SHAPES * 16);
      S.shapes.forEach((x, i) => sh.set([...x.at, x.type, ...x.size, x.rough, ...x.color, x.turn, x.tilt, x.float, 0, 0], i * 16));
      dev.queue.writeBuffer(sbuf, 0, sh);
      const gr = new Float32Array(MAX_GROUPS * 16);
      S.groups.forEach((g, i) => gr.set([...g.base, 1, ...g.tip, 1, ...g.spark, ...g.misc], i * 16));
      dev.queue.writeBuffer(gbuf, 0, gr);
      // instances, placed once per declaration
      const R = rng(7), pl = [], lf = [];
      plantN = []; lifeN = [];
      for (const p of S.plants) {
        const first = pl.length / 8;
        for (let k = 0; k < p.count; k++) {
          const a = R() * Math.PI * 2, r = Math.sqrt(R()) * p.radius;
          const h = p.height[0] + R() * (p.height[1] - p.height[0]);
          pl.push(p.at[0] + Math.cos(a) * r, p.at[1] + Math.sin(a) * r, h, R(), p.width * (0.7 + R() * 0.6), p.sway, p.gi, 0);
        }
        const verts = { kelp: 768, blade: 384, tuft: 384, fan: 18, coral: 18, sponge: 14 * 5 * 6, boulder: 12 * 8 * 6 }[p.kind];
        plantN.push([verts, p.count, first]);
      }
      for (const l of S.life) {
        const first = lf.length / 8, kind = LIFE[l.kind];
        for (let k = 0; k < l.count; k++) {
          const a = R() * Math.PI * 2, r = Math.sqrt(R()) * l.radius;
          const at = kind === 3 ? [(R() - 0.5) * l.radius * 2, (R() - 0.5) * l.radius * 2, (R() - 0.5) * l.radius * 2] : kind === 2 ? [l.at[0] + Math.cos(a) * r * 0.2, l.at[1], l.at[2] + Math.sin(a) * r * 0.2] : l.at;
          lf.push(at[0], at[1], at[2], R(), l.size * (0.7 + R() * 0.6), l.radius, l.gi, 0);
        }
        lifeN.push([kind <= 1 ? 6 * 4 * 6 : 6, l.count, first, kind >= 2]);
      }
      const mk = (arr) => { const b = dev.createBuffer({ size: Math.max(32, arr.length * 4), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }); if (arr.length) dev.queue.writeBuffer(b, 0, new Float32Array(arr)); return b };
      plantBuf?.destroy(); lifeBuf?.destroy(); plantBuf = mk(pl); lifeBuf = mk(lf);
      const bind = (b) => dev.createBindGroup({ layout: bgl, entries: [{ binding: 0, resource: { buffer: ubuf } }, { binding: 1, resource: { buffer: sbuf } }, { binding: 2, resource: { buffer: gbuf } }, { binding: 3, resource: { buffer: b } }] });
      bg0 = { plant: bind(plantBuf), life: bind(lifeBuf) };
      cam.pos = [...camAt()]; cam.yaw = num(S.camera.yaw) * Math.PI / 180; cam.pitch = num(S.camera.pitch) * Math.PI / 180;
    }
    // render targets at the render scale; remade only when the size or the scale changes
    let tex = null, scale = S.quality.scale, W = 0, H = 0, bgPost = null;
    const samp = dev.createSampler({ magFilter: "linear", minFilter: "linear" });
    function sizeTargets() {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const cw = Math.max(2, Math.round(canvas.clientWidth * dpr)), ch = Math.max(2, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch }
      const w = Math.max(2, Math.round(cw * scale)), h = Math.max(2, Math.round(ch * scale));
      if (tex && w === W && h === H) return;
      W = w; H = h;
      if (tex) for (const t of Object.values(tex)) t.destroy();
      const T = (format, sample, usage) => dev.createTexture({ size: [w, h], format, sampleCount: sample, usage });
      const RA = GPUTextureUsage.RENDER_ATTACHMENT, TB = GPUTextureUsage.TEXTURE_BINDING;
      tex = { colorMS: T("rgba16float", msaa, RA), color: T("rgba16float", 1, RA | TB), distMS: T("r16float", msaa, RA), dist: T("r16float", 1, RA | TB), depth: T("depth32float", msaa, RA) };
      bgPost = dev.createBindGroup({ layout: bglPost, entries: [{ binding: 0, resource: tex.color.createView() }, { binding: 1, resource: tex.dist.createView() }, { binding: 2, resource: samp }] });
      views = { colorMS: tex.colorMS.createView(), color: tex.color.createView(), distMS: tex.distMS.createView(), dist: tex.dist.createView(), depth: tex.depth.createView() };
    }
    let views = null;
    // the camera: flown with held keys and the mouse (pointer lock on the canvas), or following live expressions
    const cam = { pos: [0, 5, 0], yaw: 0, pitch: 0 };
    const exprs = {};
    const num = (x) => {
      if (typeof x === "number") return x;
      if (typeof x === "string" && live) { try { return +((exprs[x] ||= live.parse(x))()) || 0 } catch { return 0 } }
      return +x || 0;
    };
    const camAt = () => (Array.isArray(S.camera.at) ? S.camera.at.map(num) : [0, 5, 0]);
    let mdx = 0, mdy = 0;
    const onMove = e => { if (document.pointerLockElement === canvas) { mdx += e.movementX || 0; mdy += e.movementY || 0 } };
    const onClick = () => { if (S.camera.fly && document.pointerLockElement !== canvas) canvas.requestPointerLock?.() };
    window.addEventListener("mousemove", onMove); canvas.addEventListener("click", onClick);
    for (const k of ["scene.ms", "scene.fps", "scene.x", "scene.y", "scene.z", "scene.yaw"]) if (!(k in V)) V[k] = 0;
    const proj = new Float32Array(16), view = new Float32Array(16), vp = new Float32Array(16), ivp = new Float32Array(16), fwd = [0, 0, 1];
    let last = performance.now(), t0 = last, avg = 16, raf = 0, dead = false, json = "";
    function frame(now) {
      if (dead) return;
      raf = requestAnimationFrame(frame);
      if (!canvas.isConnected) { stop(); return }
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      avg = avg * 0.95 + dt * 1000 * 0.05;
      const j = JSON.stringify(getDef() || null);
      if (j !== json) { json = j; S = read(getDef()); if (S.quality.msaa !== msaa) { msaa = S.quality.msaa; makePipes(); tex = null } scale = S.quality.scale; upload() }
      // keep the frame inside the budget: lower the render scale when slow, raise it back when there is room
      const target = opts.targetMs || 16.7;
      if (avg > target * 1.08 && scale > 0.45) { scale = Math.max(0.45, scale - 0.05); avg = target }
      else if (avg < target * 0.7 && scale < S.quality.scale) { scale = Math.min(S.quality.scale, scale + 0.05); avg = target }
      sizeTargets();
      if (S.camera.fly) {
        cam.yaw += mdx * 0.0025; cam.pitch = Math.max(-1.45, Math.min(1.45, cam.pitch - mdy * 0.0025)); mdx = 0; mdy = 0;
        const turn = (V["key.right"] || 0) - (V["key.left"] || 0), tilt = (V["key.up"] || 0) - (V["key.down"] || 0);
        cam.yaw += turn * dt * 1.4; cam.pitch = Math.max(-1.45, Math.min(1.45, cam.pitch + tilt * dt * 1.0));
        const sp = S.camera.speed * ((V["key.shift"] || 0) ? 4 : 1) * dt;
        const fx = Math.sin(cam.yaw) * Math.cos(cam.pitch), fy = Math.sin(cam.pitch), fz = -Math.cos(cam.yaw) * Math.cos(cam.pitch);
        const rx = Math.cos(cam.yaw), rz = Math.sin(cam.yaw);
        const f = (V["key.w"] || 0) - (V["key.s"] || 0), r = (V["key.d"] || 0) - (V["key.a"] || 0), u = (V["key.e"] || 0) - (V["key.q"] || 0);
        cam.pos[0] += (fx * f + rx * r) * sp; cam.pos[1] += (fy * f + u) * sp; cam.pos[2] += (fz * f + rz * r) * sp;
        const lim = S.ground.extent * 0.8, len = Math.hypot(cam.pos[0], cam.pos[2]);
        if (len > lim) { cam.pos[0] *= lim / len; cam.pos[2] *= lim / len }
        if (S.water) cam.pos[1] = Math.min(cam.pos[1], S.surface - 1.5);
      } else {
        const a = camAt(); cam.pos[0] = a[0]; cam.pos[1] = a[1]; cam.pos[2] = a[2];
        cam.yaw = num(S.camera.yaw) * Math.PI / 180; cam.pitch = num(S.camera.pitch) * Math.PI / 180;
      }
      fwd[0] = Math.sin(cam.yaw) * Math.cos(cam.pitch); fwd[1] = Math.sin(cam.pitch); fwd[2] = -Math.cos(cam.yaw) * Math.cos(cam.pitch);
      perspective(proj, S.camera.fov * Math.PI / 180, canvas.width / canvas.height, 0.1, S.ground.extent * 1.4);
      lookDir(view, cam.pos, fwd); mul(vp, proj, view); invert(ivp, vp);
      const t = (now - t0) / 1000;
      uf.set(vp, 0); uf.set(ivp, 16);
      let o = 32;
      const put = (a, b, c, d) => { uf[o++] = a; uf[o++] = b; uf[o++] = c; uf[o++] = d };
      put(cam.pos[0], cam.pos[1], cam.pos[2], t);
      put(W, H, 1 / W, 1 / H);
      put(S.near[0], S.near[1], S.near[2], S.density);
      put(S.far[0], S.far[1], S.far[2], S.water ? S.surface : 1e4);
      put(S.absorb[0], S.absorb[1], S.absorb[2], S.rays);
      put(S.sunDir[0], S.sunDir[1], S.sunDir[2], S.caustics);
      put(S.sunCol[0], S.sunCol[1], S.sunCol[2], S.waves);
      put(S.ground.base, S.ground.height, S.ground.scale, S.ground.rough);
      const al = Math.hypot(...S.canyon.along) || 1;
      put(S.canyon.depth, S.canyon.width, S.canyon.along[0] / al, S.canyon.along[1] / al);
      put(S.canyon.wander, S.ground.extent, S.shapes.length, S.quality.steps);
      for (const c of S.ground.colors) put(c[0], c[1], c[2], 1);
      put(S.deep[0], S.deep[1], S.deep[2], 1);
      dev.queue.writeBuffer(ubuf, 0, uf);
      const enc = dev.createCommandEncoder();
      const scenePass = (load) => enc.beginRenderPass({
        colorAttachments: [
          { view: msaa > 1 ? views.colorMS : views.color, resolveTarget: msaa > 1 ? views.color : undefined, loadOp: load ? "load" : "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 1 } },
          { view: msaa > 1 ? views.distMS : views.dist, resolveTarget: msaa > 1 ? views.dist : undefined, loadOp: load ? "load" : "clear", storeOp: "store", clearValue: { r: 6e4, g: 0, b: 0, a: 1 } }],
        depthStencilAttachment: { view: views.depth, depthLoadOp: load ? "load" : "clear", depthStoreOp: "store", depthClearValue: 1 } });
      const p = scenePass(false);
      p.setBindGroup(0, bg0.plant);
      p.setPipeline(pipes.ray); p.draw(3);
      p.setPipeline(pipes.plant);
      for (const [verts, count, first] of plantN) if (count) p.draw(verts, count, 0, first);
      p.setBindGroup(0, bg0.life);
      p.setPipeline(pipes.life);
      for (const [verts, count, first, glow] of lifeN) if (count && !glow) p.draw(verts, count, 0, first);
      p.setPipeline(pipes.glow);
      for (const [verts, count, first, glow] of lifeN) if (count && glow) p.draw(verts, count, 0, first);
      p.end();
      const post = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
      post.setPipeline(pipes.post); post.setBindGroup(0, bg0.plant); post.setBindGroup(1, bgPost); post.draw(3); post.end();
      dev.queue.submit([enc.finish()]);
      V["scene.ms"] = Math.round(avg * 10) / 10; V["scene.fps"] = Math.round(1000 / Math.max(avg, 1)); V["scene.x"] = Math.round(cam.pos[0] * 10) / 10; V["scene.y"] = Math.round(cam.pos[1] * 10) / 10; V["scene.z"] = Math.round(cam.pos[2] * 10) / 10; V["scene.yaw"] = Math.round(cam.yaw * 180 / Math.PI);
      if (errors.length && opts.onError) { opts.onError(errors.join(" | ")); errors.length = 0 }
    }
    function stop() { dead = true; cancelAnimationFrame(raf); window.removeEventListener("mousemove", onMove); canvas.removeEventListener("click", onClick) }
    raf = requestAnimationFrame(frame);
    return { stop, camera: cam, get scale() { return scale } };
  }
  window.KuronScene3D = { mount, read, WGSL: { ray: WGSL_RAY, plant: WGSL_PLANT, life: WGSL_LIFE, post: WGSL_POST } };
})();
