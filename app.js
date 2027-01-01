// Toronto Development Map. Metres: x = east, y = up, z = south. Data written by build/3_tiles.py
import * as THREE from 'three';
import { MapControls } from './lib/MapControls.js';

const $ = id => document.getElementById(id), rad = Math.PI / 180;
const phone = matchMedia('(max-width:700px)').matches || matchMedia('(pointer:coarse)').matches;
const STAT = [
  { k: 'permit', n: 'Permit issued', c: '#1d4fa3', note: 'A building permit is out. Construction has started or can start.' },
  { k: 'approved', n: 'Approved', c: '#4fa3e0', note: 'Approved by the City or the Ontario Land Tribunal. No building permit yet.' },
  { k: 'review', n: 'Under review', c: '#e58462', note: 'The City is still reviewing it, or it is under appeal. Not approved.' }];
const DIRS = [['North', 0], ['Northeast', 45], ['East', 90], ['Southeast', 135], ['South', 180], ['Southwest', 225], ['West', 270], ['Northwest', 315]];
const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Toronto' })), YR = now.getFullYear();
const SEAS = [['Spring', 3, 20], ['Summer', 6, 21], ['Fall', 9, 22], ['Winter', 12, 21], ['Today', now.getMonth() + 1, now.getDate()]];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const st = { future: true, on: [true, true, true], area: 'a1', season: 0, min: 14 * 60, addr: null, sel: null, unit: null, shown: 12 };
let D, streets, P = [], dirty = true, shadowDirty = true;

// ---------------------------------------------------------------- helpers
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Math.round(n).toLocaleString('en-CA');
const clock = m => { const h = Math.floor(m / 60), q = m % 60; return `${h % 12 || 12}:${String(q).padStart(2, '0')} ${h < 12 ? 'a.m.' : 'p.m.'}`; };
const dur = m => { const h = Math.floor(m / 60), q = Math.round(m % 60); return m < 5 ? 'none' : [h ? `${h} h` : '', q ? `${q} min` : ''].filter(Boolean).join(' '); };
async function gz(name) {
  const r = await fetch('data/' + name); if (!r.ok) throw Error(name + ' ' + r.status);
  const b = await r.arrayBuffer(), u = new Uint8Array(b);
  if (u[0] !== 31 || u[1] !== 139) return b;               // host already unpacked it
  return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
const js = async n => JSON.parse(new TextDecoder().decode(await gz(n + '.bin')));

// ---------------------------------------------------------------- sun (NOAA approximation), azimuth clockwise from north
function sun(season, min) {
  const [, mo, da] = SEAS[season], doy = Math.round((Date.UTC(YR, mo - 1, da) - Date.UTC(YR, 0, 1)) / 864e5);
  const sunday = (m, n) => { const d = new Date(Date.UTC(YR, m, 1)).getUTCDay(); return Date.UTC(YR, m, 1 + (7 - d) % 7 + 7 * (n - 1)); };
  const t = Date.UTC(YR, mo - 1, da), tz = t >= sunday(2, 2) && t < sunday(10, 1) ? -4 : -5;
  const g = 2 * Math.PI / 365 * (doy + (min / 60 - tz - 12) / 24);
  const eq = 229.18 * (.000075 + .001868 * Math.cos(g) - .032077 * Math.sin(g) - .014615 * Math.cos(2 * g) - .040849 * Math.sin(2 * g));
  const dec = .006918 - .399912 * Math.cos(g) + .070257 * Math.sin(g) - .006758 * Math.cos(2 * g) + .000907 * Math.sin(2 * g) - .002697 * Math.cos(3 * g) + .00148 * Math.sin(3 * g);
  const ha = ((min + eq + 4 * -79.385 - 60 * tz) / 4 - 180) * rad, la = 43.68 * rad;
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.cos(dec) * Math.sin(ha), Math.sin(dec) * Math.cos(la) - Math.cos(dec) * Math.sin(la) * Math.cos(ha));
  return { el: el / rad, az: (az / rad + 360) % 360 };
}

// ---------------------------------------------------------------- scene
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance' }); }
catch (e) { $('loading').textContent = 'This map needs 3D graphics, which this browser has turned off. Try another browser.'; throw e; }
renderer.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.5 : 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(42, 1, 2, 42000);
scene.fog = new THREE.Fog(0xd5e3f0, 5000, 26000);
const hemi = new THREE.HemisphereLight(0xffffff, 0xb9c4d2, 1.5), light = new THREE.DirectionalLight(0xffffff, 2.6);
light.castShadow = true; light.shadow.mapSize.set(phone ? 2048 : 4096, phone ? 2048 : 4096); light.shadow.bias = -.0004; light.shadow.normalBias = .9;
scene.add(hemi, light, light.target);
const ctl = new MapControls(cam, $('gl'));
Object.assign(ctl, { enableDamping: true, dampingFactor: .12, maxPolarAngle: 84 * rad, minDistance: 60, maxDistance: 26000, zoomToCursor: true, screenSpacePanning: false });

const skyU = { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sun: { value: new THREE.Vector3(0, 1, 0) }, glow: { value: new THREE.Color() } };
const sky = new THREE.Mesh(new THREE.SphereGeometry(30000, 32, 20), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
  vertexShader: 'varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform vec3 top,hor,sun,glow;varying vec3 d;void main(){vec3 n=normalize(d);float h=clamp(n.y,0.,1.);vec3 c=mix(hor,top,pow(h,.55));
   float s=max(dot(n,sun),0.);c+=glow*(pow(s,900.)*2.5+pow(s,24.)*.28);gl_FragColor=vec4(c,1.);
   #include <colorspace_fragment>
  }` }));
sky.renderOrder = -30; scene.add(sky);

// ground layers are painted in order without depth, then buildings go on top
const flat = (c, o) => new THREE.MeshLambertMaterial({ color: c, depthTest: false, depthWrite: false, side: THREE.DoubleSide, ...o });
const MAT = { land: flat(0xdfe4ea), green: flat(0xb4d3a0), water: flat(0x93bde0), road: [0xffffff, 0xffffff, 0xfdfdfe, 0xf6f8fa, 0xecf0f4, 0xaeb7c4].map(c => flat(c)) };
const land = new THREE.Mesh(new THREE.PlaneGeometry(120000, 120000).rotateX(-Math.PI / 2), MAT.land);
land.renderOrder = -20; land.receiveShadow = true; scene.add(land);
const groundMesh = (geo, mat, order) => { const m = new THREE.Mesh(geo, mat); m.renderOrder = order; m.receiveShadow = true; m.matrixAutoUpdate = false; return m; };

// building material with floor lines and window rhythm, faded out with distance
function bmat(opts) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide, ...opts });
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wP;varying vec3 wN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nwP=(modelMatrix*vec4(position,1.)).xyz;wN=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 wP;varying vec3 wN;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      if(abs(wN.y)<.5){float d=distance(wP,cameraPosition);float f=clamp(1.-d/900.,0.,1.);
        if(f>0.){float a=dot(wP.xz,normalize(vec2(-wN.z,wN.x)));
          float fy=fract(wP.y/3.05),fa=fract(a/3.2);float wy=fwidth(wP.y/3.05),wa=fwidth(a/3.2);
          float g=smoothstep(.22-wy,.22+wy,fy)*(1.-smoothstep(.86-wy,.86+wy,fy));
          float v=smoothstep(.1-wa,.1+wa,fa)*(1.-smoothstep(.9-wa,.9+wa,fa));
          diffuseColor.rgb*=1.-.2*f*g*v*(1.-smoothstep(.25,.7,max(wy,wa)));}}`);
  };
  return m;
}
const BM = bmat({}), PM = STAT.map(() => bmat({})), HM = bmat({ emissive: 0x335577, emissiveIntensity: .55 });

// ---------------------------------------------------------------- geometry
class Mesher {
  constructor() { this.p = []; this.n = []; this.c = []; }
  tri(a, b, c, y, col) { this.p.push(a.x, y, -a.y, b.x, y, -b.y, c.x, y, -c.y); for (let i = 0; i < 3; i++) { this.n.push(0, 1, 0); this.c.push(...col); } }
  // rings: [outer, hole, ...] of Vector2; y0..y1
  prism(rings, y0, y1, wall, roof) {
    for (const [ri, r] of rings.entries()) {
      const cw = THREE.ShapeUtils.area(r) < 0, flip = ri === 0 ? cw : !cw;
      for (let i = 0; i < r.length; i++) {
        let a = r[i], b = r[(i + 1) % r.length]; if (flip) [a, b] = [b, a];
        const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy); if (l < .05) continue;
        const nx = dy / l, nz = dx / l;
        this.p.push(a.x, y0, -a.y, b.x, y0, -b.y, b.x, y1, -b.y, a.x, y0, -a.y, b.x, y1, -b.y, a.x, y1, -a.y);
        for (let k = 0; k < 6; k++) { this.n.push(nx, 0, nz); this.c.push(...wall); }
      }
    }
    this.cap(rings, y1, roof);
  }
  cap(rings, y, col) {
    let f; try { f = THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1)); } catch { return; }
    const v = rings.flat(); for (const t of f) this.tri(v[t[0]], v[t[1]], v[t[2]], y, col);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from(this.n, v => v * 127), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(this.c, v => v * 255), 3, true)); return g;
  }
}
function rd(a, i, ox, oy, s) { // read polygon rings
  const n = a[i++], o = [];
  for (let k = 0; k < n; k++) { const m = a[i++], r = []; for (let j = 0; j < m; j++) { r.push(new THREE.Vector2(ox + a[i] * s, oy + a[i + 1] * s)); i += 2; } o.push(r); }
  return [o, i];
}
const org = (a, i) => [(a[i] << 8) + a[i + 1], (a[i + 2] << 8) + a[i + 3]];
const T0 = [.93, .94, .955], shade = (k, r) => T0.map(v => v * k * (r ? 1.03 : 1)).map(v => Math.min(1, v));

// a block of buildings: one merged mesh, plus one small mesh per building a project would replace
class Block {
  constructor() { this.group = new THREE.Group(); this.recs = []; this.swap = []; }
  build(a, n, ox0, oy0, own) {
    const all = new Mesher(); let i = 0;
    for (let b = 0; b < n; b++) {
      let ox = ox0, oy = oy0; if (own) { [ox, oy] = org(a, i); i += 4; }
      const nh = a[i++], hs = []; for (let k = 0; k < nh; k++) hs.push(a[i++] - 1);
      const nt = a[i++], M = nh ? new Mesher() : all, k = .955 + .045 * ((b * 7919 % 13) / 13), w = shade(k), rf = shade(k, 1);
      const rec = { t: [], hs, x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9, h: 0 };
      for (let t = 0; t < nt; t++) {
        const z0 = a[i++] / 10, z1 = a[i++] / 10; let r; [r, i] = rd(a, i, ox, oy, .1); M.prism(r, z0, z1, w, rf); rec.t.push([z0, z1, r]);
        for (const p of r[0]) { if (p.x < rec.x0) rec.x0 = p.x; if (p.x > rec.x1) rec.x1 = p.x; if (p.y < rec.y0) rec.y0 = p.y; if (p.y > rec.y1) rec.y1 = p.y; }
        if (z1 > rec.h) rec.h = z1;
      }
      this.recs.push(rec);
      if (nh) { const m = this.mesh(M); this.swap.push([m, rec]); }
    }
    this.mesh(all); this.apply();
  }
  mesh(M) { const m = new THREE.Mesh(M.geo(), BM); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; this.group.add(m); return m; }
  apply() { for (const [m, r] of this.swap) m.visible = !gone(r); }
  dispose() { this.group.traverse(o => o.geometry?.dispose()); scene.remove(this.group); }
}
// is this existing building out of the picture right now?
function gone(r, future = st.future) { return r.hs.some(h => P[h].k || (future && st.on[P[h].s])); }

// ---------------------------------------------------------------- roads, parks, water
function ribbons(a, n, ox0, oy0, own, out) {
  let i = 0;
  for (let k = 0; k < n; k++) {
    let ox = ox0, oy = oy0; if (own) { [ox, oy] = org(a, i); i += 4; }
    const c = a[i++], w = a[i++] / 20, m = a[i++], pt = []; for (let j = 0; j < m; j++, i += 2) pt.push([ox + a[i] / 10, oy + a[i + 1] / 10]);
    const L = [], R = [];
    for (let j = 0; j < m; j++) {
      const p = pt[Math.max(0, j - 1)], q = pt[Math.min(m - 1, j + 1)], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = -(q[1] - p[1]) / l * w, ny = (q[0] - p[0]) / l * w;
      L.push([pt[j][0] + nx, pt[j][1] + ny]); R.push([pt[j][0] - nx, pt[j][1] - ny]);
    }
    const o = out[c]; for (let j = 0; j + 1 < m; j++) for (const v of [L[j], R[j], L[j + 1], R[j], R[j + 1], L[j + 1]]) o.push(v[0], 0, -v[1]);
  }
}
const flatGeo = p => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); const n = new Int8Array(p.length); for (let i = 1; i < n.length; i += 3) n[i] = 127; g.setAttribute('normal', new THREE.BufferAttribute(n, 3, true)); return g; };
function areas(a, n, ox0, oy0, own, s) {
  const M = new Mesher(); let i = 0;
  for (let k = 0; k < n; k++) { let ox = ox0, oy = oy0; if (own) { [ox, oy] = org(a, i); i += 4; } let r; [r, i] = rd(a, i, ox, oy, s); M.cap(r, 0, [1, 1, 1]); }
  return flatGeo(M.p);
}
const addRoads = (g, out) => out.forEach((p, c) => { if (p.length) g.add(groundMesh(flatGeo(p), MAT.road[c], [-10, -11, -12, -13, -14, -9][c])); });

// ---------------------------------------------------------------- tiles
const tiles = new Map(), blocks = () => [tall, ...[...tiles.values()].filter(t => t.b).map(t => t.b)]; let tall, have, busy = 0;
async function loadTile(k, tx, ty) {
  const t = { b: null, labels: [], ok: false }; tiles.set(k, t); busy++;
  try {
    const buf = await gz(`t_${tx}_${ty}.bin`), h = new Uint32Array(buf, 0, 7), cx = (tx + .5) * D.T, cy = (ty + .5) * D.T; let o = 28;
    const cut = n => { const r = new Int16Array(buf, o, n); o += n * 2; return r; };
    const b = cut(h[1]), r = cut(h[3]), g = cut(h[5]); t.labels = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, o, h[6])));
    if (!tiles.has(k)) return;
    t.b = new Block(); t.b.build(b, h[0], cx, cy, false);
    const out = [[], [], [], [], [], []]; ribbons(r, h[2], cx, cy, false, out); addRoads(t.b.group, out);
    if (h[4]) t.b.group.add(groundMesh(areas(g, h[4], cx, cy, false, .1), MAT.green, -18));
    scene.add(t.b.group); t.ok = true; dirty = shadowDirty = true; labT = 0;
  } catch (e) { console.warn(e); tiles.delete(k); fail.set(k, performance.now()); } finally { busy--; }
}
const fail = new Map();
function wantTiles() {
  if (!have) return; const u = st.unit, c = u ? cam.position : ctl.target, dist = u ? 0 : cam.position.distanceTo(ctl.target);
  const R = u ? (phone ? 2200 : 3600) : dist > 11000 ? 0 : Math.min(phone ? 2100 : 4200, Math.max(1700, dist * 1.25)), T = D.T, L = [];
  if (R) for (let x = Math.floor((c.x - R) / T); x <= Math.floor((c.x + R) / T); x++) for (let y = Math.floor((-c.z - R) / T); y <= Math.floor((-c.z + R) / T); y++) {
    const k = x + '_' + y; if (!have.has(k)) continue; const d = Math.hypot(Math.max(0, Math.abs(c.x - (x + .5) * T) - T / 2), Math.max(0, Math.abs(-c.z - (y + .5) * T) - T / 2)); if (d < R) L.push([d, k, x, y]);
  }
  L.sort((a, b) => a[0] - b[0]);
  for (const [, k, x, y] of L) if (!tiles.has(k) && busy < 3 && !(performance.now() - (fail.get(k) || -1e9) < 8000)) loadTile(k, x, y);
  const keep = new Set(L.map(l => l[1])), max = phone ? 8 : 22;
  if (tiles.size > max) for (const [k, t] of tiles) if (!keep.has(k) && t.ok && tiles.size > max) { t.b.dispose(); tiles.delete(k); dirty = true; }
}

// ---------------------------------------------------------------- projects
const pm = []; let selMesh = null;
function parseProject(p) {
  p.t0 = p.t; p.pr = p.g.map(a => { const [r] = rd(a, 2, p.x, p.y, .1); return [a[0] / 10, a[1] / 10, r]; }); delete p.g;
  const X = p.pr.flatMap(q => q[2][0]); p.rec = { t: p.pr, hs: [], p, h: p.h, x0: Math.min(...X.map(v => v.x)), x1: Math.max(...X.map(v => v.x)), y0: Math.min(...X.map(v => v.y)), y1: Math.max(...X.map(v => v.y)) };
}
function projMesh(list, col, mat) {
  const M = new Mesher(), c = new THREE.Color(col), w = [c.r, c.g, c.b], r = w.map(v => v + (1 - v) * .16);
  for (const p of list) for (const [a, b, g] of p.pr) M.prism(g, a, b, w, r);
  const m = new THREE.Mesh(M.geo(), mat); m.castShadow = m.receiveShadow = true; return m;
}
const live = p => st.future && st.on[p.s];
function refresh() { // visibility after any toggle
  pm.forEach((m, i) => m.visible = st.future && st.on[i]); blocks().forEach(b => b?.apply());
  if (selMesh) { scene.remove(selMesh); selMesh.geometry.dispose(); selMesh = null; }
  if (st.sel && live(st.sel) && !st.unit) { selMesh = projMesh([st.sel], STAT[st.sel.s].c, HM); selMesh.scale.setScalar(1); selMesh.renderOrder = 2; HM.polygonOffset = true; HM.polygonOffsetFactor = -2; HM.polygonOffsetUnits = -2; scene.add(selMesh); }
  dirty = shadowDirty = true;
}
const ring = new THREE.Group(); scene.add(ring);
function drawRing() {
  ring.children.slice().forEach(c => { c.geometry.dispose(); ring.remove(c); });
  const a = st.addr; if (!a) return;
  const m = new THREE.Mesh(new THREE.RingGeometry(494, 500, 128).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x142548, depthTest: false, transparent: true, opacity: .55, fog: false })); m.position.set(a.x, 0, -a.y); m.renderOrder = -5; ring.add(m);
}

// ---------------------------------------------------------------- light
function setSun() {
  const s = sun(st.season, st.min), e = s.el * rad, z = s.az * rad, up = Math.max(0, Math.min(1, (s.el + 1) / 14)), dir = new THREE.Vector3(Math.sin(z) * Math.cos(e), Math.sin(e), -Math.cos(z) * Math.cos(e));
  st.sun = s; st.dir = dir; const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t);
  light.color.copy(mix('#ffb070', '#fff8ec', Math.min(1, up * 1.2))); light.intensity = s.el > .3 ? .9 + 1.15 * up : 0;
  hemi.intensity = .62 + .92 * Math.max(0, Math.min(1, (s.el + 8) / 20)); hemi.color.copy(mix('#8fa6d8', '#ffffff', up));
  skyU.top.value.copy(mix('#24375f', '#6ea6de', Math.max(0, Math.min(1, (s.el + 6) / 16)))); skyU.hor.value.copy(mix('#5d6f97', '#dbe8f4', Math.max(0, Math.min(1, (s.el + 6) / 14)))); if (s.el > -6 && s.el < 9) skyU.hor.value.lerp(new THREE.Color('#f2b98f'), .6 * (1 - Math.abs(s.el - 1.5) / 7.5));
  skyU.sun.value.copy(dir); skyU.glow.value.copy(s.el > -1 ? light.color : new THREE.Color(0)); scene.fog.color.copy(skyU.hor.value);
  dirty = shadowDirty = true;
  const c = DIRS[Math.round(s.az / 45) % 8][0].toLowerCase(), [, mo, da] = SEAS[st.season], txt = s.el < 0 ? `${MON[mo - 1]} ${da}. The sun is down.` : `${MON[mo - 1]} ${da}. The sun is ${Math.round(s.el)}\u00b0 up, in the ${c}.`;
  $('sunp').textContent = txt; $('tm').textContent = $('uto').textContent = clock(st.min); $('time').value = $('ut').value = st.min; $('use').value = st.season;
  $('time').setAttribute('aria-valuetext', clock(st.min)); $('ut').setAttribute('aria-valuetext', clock(st.min)); press($('season'), st.season);
}
function fitShadow() {
  let c, r; const u = st.unit;
  if (u) { r = 850; c = new THREE.Vector3(u.x + Math.sin(u.yaw) * 600, 0, -u.y - Math.cos(u.yaw) * 600); } else { const d = cam.position.distanceTo(ctl.target); r = Math.max(260, Math.min(3200, d * .85)); c = ctl.target.clone(); c.y = 0; }
  const k = light.shadow.camera; if (light.userData.r !== r) { k.left = k.bottom = -r; k.right = k.top = r; light.userData.r = r; }
  light.shadow.normalBias = r / 2200 * (phone ? 2.2 : 1.3); light.target.position.copy(c); light.target.updateMatrixWorld(); light.position.copy(c).addScaledVector(st.dir, 6000); k.near = 500; k.far = 12000; k.updateProjectionMatrix();
  renderer.shadowMap.needsUpdate = true;
}

// ---------------------------------------------------------------- street names on the ground, labels in HTML
const labG = new THREE.Group(), texC = new Map(); scene.add(labG); let labT = 0;
function text(s) {
  let t = texC.get(s); if (t) return t; const c = document.createElement('canvas'), x = c.getContext('2d'), f = '600 44px Inter,system-ui,sans-serif'; x.font = f; c.width = Math.ceil(x.measureText(s).width) + 20; c.height = 60;
  x.font = f; x.lineWidth = 9; x.lineJoin = 'round'; x.strokeStyle = 'rgba(255,255,255,.95)'; x.fillStyle = '#4a5875'; x.textBaseline = 'middle'; x.strokeText(s, 10, 32); x.fillText(s, 10, 32);
  const tx = new THREE.CanvasTexture(c); tx.anisotropy = 8; tx.colorSpace = THREE.SRGBColorSpace; t = { m: new THREE.MeshBasicMaterial({ map: tx, transparent: true, depthTest: false, depthWrite: false, fog: false }), r: c.width / c.height }; texC.set(s, t); return t;
}
const PG = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
function streetLabels() {
  labG.clear(); if (st.unit) return; const u = null, d = u ? 300 : cam.position.distanceTo(ctl.target); if (d > 4200) return; const c = u ? cam.position : ctl.target, L = [], R = u ? 700 : d * 1.1 + 150, h = Math.max(5, Math.min(34, d / 48)), az = u ? u.yaw : Math.atan2(ctl.target.x - cam.position.x, -(ctl.target.z - cam.position.z));
  for (const t of tiles.values()) for (const l of t.labels) { if (l[4] === 3 && d > 1500 || l[4] === 2 && d > 2600) continue; const q = Math.hypot(l[1] - c.x, l[2] + c.z); if (q < R) L.push([q + l[4] * 60, l]); }
  L.sort((a, b) => a[0] - b[0]); const used = [], per = {};
  for (const [, l] of L) {
    if (used.length > 70) break; const t = text(l[0]), w = t.r * h; if ((per[l[0]] || []).some(o => Math.hypot(o[1] - l[1], o[2] - l[2]) < w * 2.4) || used.some(o => Math.hypot(o[1] - l[1], o[2] - l[2]) < (w + o.w) * .36)) continue;
    l.w = w; used.push(l); (per[l[0]] ||= []).push(l); const m = new THREE.Mesh(PG, t.m); m.scale.set(w, 1, h); m.position.set(l[1], 0, -l[2]); let a = l[3] * rad; if (Math.cos(a + az) < 0) a += Math.PI; m.rotation.y = a; m.renderOrder = -4; labG.add(m);
  }
}
const lab = $('labels'), v3 = new THREE.Vector3();
function htmlLabels() {
  const W = $('map').clientWidth, H = $('map').clientHeight, o = [], u = st.unit;
  const put = (x, y, z, h, c, cls = '', pri = 0, go = '') => { v3.set(x, y, -z); const d = v3.distanceTo(cam.position); v3.project(cam); if (v3.z > 1 || Math.abs(v3.x) > .97 || Math.abs(v3.y) > .95) return; o.push({ x: (v3.x + 1) / 2 * W, y: (1 - v3.y) / 2 * H, h, c, cls, go, d: d - pri }); };
  if (st.addr && !u) put(st.addr.x, (st.addr.h || 4) + 6, st.addr.y, esc(st.addr.n), '', 'here', 1e6);
  if (st.future) {
    if (u) for (const p of P) { const d = Math.hypot(p.x - u.x, p.y - u.y); if (live(p) && d < 900 && d > 15 && p !== u.src && p.h > 14) put(p.x, Math.min(p.h + 4, Math.max(cam.position.y + d * .2, 12)), p.y, `${esc(p.n || p.a)} <span>${p.t[0]} storeys, ${num(d)} m away</span>`, STAT[p.s].c); }
    else if (cam.position.distanceTo(ctl.target) < 2600) { for (const p of near) if (live(p)) put(p.x, p.h + 6, p.y, `${esc(p.n || p.a)} <span>${p.t[0]} storeys</span>`, STAT[p.s].c, '', p === st.sel ? 9e5 : p.h * 4); }
    else { const s = st.sel; if (s && live(s)) put(s.x, s.h + 6, s.y, esc(s.n || s.a), STAT[s.s].c, '', 9e5); if (cam.position.distanceTo(ctl.target) > 7000) D.areas.forEach((a, i) => { a[2] ||= P.filter(p => a[1].includes(p.q)); const L = a[2].filter(live), n = a[2].length; if (L.length) put(a[2].reduce((t, p) => t + p.x, 0) / n, 80, a[2].reduce((t, p) => t + p.y, 0) / n, `${esc(a[0])} <span>${num(L.length)}</span>`, '', 'area', L.length, 'a' + i); }); }
  }
  o.sort((a, b) => a.d - b.d); const kept = [], max = phone ? 6 : 14;
  for (const l of o) { if (kept.length >= max) break; l.w = l.h.replace(/<[^>]+>/g, '').length * 7.4 + 22; if (kept.some(k => Math.abs(k.x - l.x) < (k.w + l.w) / 2 && Math.abs(k.y - l.y) < 36)) continue; kept.push(l); }
  while (lab.children.length < kept.length) lab.append(document.createElement('div')); while (lab.children.length > kept.length) lab.lastChild.remove();
  kept.forEach((l, i) => { const e = lab.children[i]; if (e.dataset.h !== l.h) { e.innerHTML = l.h; e.dataset.h = l.h; } e.className = l.cls; e.dataset.go = l.go; e.style.setProperty('--c', l.c || '#a7c7e7'); e.style.transform = `translate(${l.x}px,${l.y}px) translate(-50%,-100%)`; });
}

// ---------------------------------------------------------------- rays through building outlines
const inside = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i].y > y) !== (r[j].y > y) && x < (r[j].x - r[i].x) * (y - r[i].y) / (r[j].y - r[i].y) + r[i].x) c = !c; return c; };
function hits(r, x, y, dx, dy) { const o = []; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const ax = r[j].x - x, ay = r[j].y - y, ex = r[i].x - r[j].x, ey = r[i].y - r[j].y, k = dx * ey - dy * ex; if (Math.abs(k) < 1e-9) continue; const t = (ax * ey - ay * ex) / k, s = (ax * dy - ay * dx) / k; if (s >= 0 && s < 1 && t > 0) o.push(t); } return o.sort((a, b) => a - b); }
function around(x, y, R, future) {
  const o = []; for (const b of blocks()) if (b) for (const r of b.recs) if (r.x0 < x + R && r.x1 > x - R && r.y0 < y + R && r.y1 > y - R && !gone(r, future)) o.push(r);
  if (future) for (const p of P) if (st.on[p.s] && Math.hypot(p.x - x, p.y - y) < R + 80) o.push(p.rec); return o;
}
function blocked(list, x, y, z, az, el, skip) { // is the sun hidden from this window?
  const dx = Math.sin(az), dy = Math.cos(az), tn = Math.tan(el);
  for (const r of list) {
    if (r === skip) continue; const reach = (r.h - z) / tn; if (reach <= 0) continue;
    const a = dx ? (r.x0 - x) / dx : -1e9, b = dx ? (r.x1 - x) / dx : 1e9, c = dy ? (r.y0 - y) / dy : -1e9, d = dy ? (r.y1 - y) / dy : 1e9; const lo = Math.max(Math.min(a, b), Math.min(c, d), 0), hi = Math.min(Math.max(a, b), Math.max(c, d)); if (lo > hi || lo > reach) continue;
    for (const [z0, z1, g] of r.t) { if (z1 <= z) continue; const h = hits(g[0], x, y, dx, dy); for (let i = h.length % 2; i < h.length; i += 2) if (z + h[i] * tn < z1 && z + (h[i + 1] ?? h[i]) * tn > z0) return true; }
  } return false;
}
function sunMinutes(u, future) {
  const L = around(u.x, u.y, 1500, future).filter(r => r.h > u.z); let n = 0; const S = 10;
  for (let m = 300; m <= 1320; m += S) { const s = sun(st.season, m); if (s.el < 1.5) continue; const d = Math.abs((s.az - u.face + 540) % 360 - 180); if (d > 88) continue; if (!blocked(L, u.x, u.y, u.z, s.az * rad, s.el * rad, u.rec)) n += S; }
  return n;
}

// ---------------------------------------------------------------- unit view
const ey = f => f <= 1 ? 2.2 : 4.5 + (f - 2) * 3 + 1.6;
function hostBuilding(x, y) { // the building this address belongs to: the one it sits in, or the closest
  let best = null, bs = 1e9;
  for (const b of blocks()) if (b) for (const r of b.recs) {
    if (r.x0 > x + 45 || r.x1 < x - 45 || r.y0 > y + 45 || r.y1 < y - 45) continue; let d = 1e9;
    if (r.t.some(t => inside(t[2][0], x, y))) d = 0; else for (const p of ringPts(r.t[0][2][0])) d = Math.min(d, Math.hypot(p.x - x, p.y - y));
    if (d > 45) continue; const s = d - Math.min(12, r.h / 8); if (s < bs) { bs = s; best = r; }
  } return best;
}
const ringPts = r => r.flatMap((p, i) => { const q = r[(i + 1) % r.length], n = Math.max(1, Math.ceil(p.distanceTo(q) / 4)); return Array.from({ length: n }, (_, k) => new THREE.Vector2(p.x + (q.x - p.x) * k / n, p.y + (q.y - p.y) * k / n)); });
const floors = h => Math.max(1, Math.floor((h - 4.5) / 3) + 1);
function placeUnit(u) {
  const z = Math.min(ey(u.floor), u.rec ? Math.max(2.2, u.rec.h - 1) : 999); u.z = z; let x = u.ax, y = u.ay; const dx = Math.sin(u.face * rad), dy = Math.cos(u.face * rad);
  if (u.rec) {
    const t = u.rec.t.filter(t => t[0] <= z && t[1] > z).sort((a, b) => Math.abs(THREE.ShapeUtils.area(b[2][0])) - Math.abs(THREE.ShapeUtils.area(a[2][0])))[0] || u.rec.t.at(-1), r = t[2][0];
    let cx = 0, cy = 0; const q = ringPts(r); q.forEach(p => { cx += p.x / q.length; cy += p.y / q.length; }); if (!inside(r, cx, cy)) { const f = THREE.ShapeUtils.triangulateShape(r, [])[0]; cx = (r[f[0]].x + r[f[1]].x + r[f[2]].x) / 3; cy = (r[f[0]].y + r[f[1]].y + r[f[2]].y) / 3; }
    const h = hits(r, cx, cy, dx, dy), d = (h.at(-1) || 0) + 1.2; x = cx + dx * d; y = cy + dy * d;
  } u.x = x; u.y = y; cam.position.set(x, z, -y); dirty = shadowDirty = true;
}
let keepCam = null, sunJob = 0;
function enterUnit(o) { // {rec, ax, ay, name, src, floor, face}
  if (fly) { cam.position.copy(fly.C1); ctl.target.copy(fly.T1); fly = null; }
  if (!st.unit) keepCam = [cam.position.clone(), ctl.target.clone()];
  const max = o.src ? o.src.t[0] : o.rec ? floors(o.rec.h) : 3; st.unit = { ...o, max, floor: Math.min(o.floor, max), pitch: -.05, yaw: o.face * rad }; if (o.src && !st.future) st.future = true;
  document.body.classList.add('inunit'); $('unit').hidden = false; $('ufl').max = max; $('ufl').value = st.unit.floor; $('udir').value = o.face; $('uaddr').textContent = o.name;
  ctl.enabled = false; cam.fov = innerWidth < innerHeight ? 78 : 62; cam.near = .3; cam.updateProjectionMatrix(); placeUnit(st.unit); syncWhen(); refresh(); unitText(); wantTiles(); $('uexit').focus({ preventScroll: true });
}
function exitUnit() { st.unit = null; document.body.classList.remove('inunit'); $('unit').hidden = true; ctl.enabled = true; cam.fov = 42; cam.near = 2; cam.updateProjectionMatrix(); cam.up.set(0, 1, 0); cam.position.copy(keepCam[0]); ctl.target.copy(keepCam[1]); ctl.update(); refresh(); labT = 0; }
function unitText() {
  const u = st.unit; if (!u) return; $('ufo').textContent = u.src ? `${u.floor} of ${u.max}` : `${u.floor} of about ${u.max}`; const dir = DIRS.find(d => d[1] === u.face)[0].toLowerCase(); $('uinfo').textContent = `Floor ${u.floor}, facing ${dir}. Estimated view.`;
  clearTimeout(sunJob); $('usun').textContent = 'Working out the sun...'; sunJob = setTimeout(() => {
    if (st.unit !== u) return; if (busy || !tilesReady()) { unitText(); return; } const a = sunMinutes(u, false), b = sunMinutes(u, true), [, mo, da] = SEAS[st.season];
    $('usun').innerHTML = `Direct sun at this window on ${MON[mo - 1]} ${da}: ` + (u.src ? `<b>${dur(b)}</b>, counting the new buildings.` : a === b ? `<b>${dur(a)}</b>, today and with the new buildings.` : `<b>${dur(a)}</b> today, <b>${dur(b)}</b> with the new buildings.`);
  }, 250);
}
const tilesReady = () => { const u = st.unit, k = Math.floor(u.x / D.T) + '_' + Math.floor(u.y / D.T); return !have.has(k) || tiles.get(k)?.ok; };

// ---------------------------------------------------------------- UI
const press = (g, v) => [...g.children].forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === String(+v))));
const syncWhen = () => { press($('when'), st.future); press($('uwhen'), st.future); };
function setFuture(v) { st.future = v; syncWhen(); refresh(); }
function scope() { // which projects the list and counts cover
  if (st.addr) return P.filter(p => (p.dist = Math.hypot(p.x - st.addr.x, p.y - st.addr.y)) <= 500).sort((a, b) => a.dist - b.dist);
  const a = st.area; let L = P; if (a !== 'all') { const s = new Set(a[0] === 'a' ? D.areas[+a.slice(1)][1] : [+a.slice(1)]); L = P.filter(p => s.has(p.q)); } return [...L].sort((x, y) => y.t[0] - x.t[0] || y.h - x.h);
}
let near = [];
function side() {
  const S = scope(); near = S.slice(0, 400);
  STAT.forEach((s, i) => $('n' + i).textContent = num(S.filter(p => p.s === i).length));
  const L = S.filter(p => st.on[p.s]), where = st.addr ? `within 500 m of ${st.addr.n}` : st.area === 'all' ? 'across Toronto' : `in ${$('area').selectedOptions[0].textContent}`;
  $('lh').innerHTML = `${num(L.length)} project${L.length === 1 ? '' : 's'}<span class="lg"> ${esc(where)}</span>`;
  $('list').innerHTML = L.slice(0, st.shown).map(p => `<li><button data-i="${p.i}" style="--c:${STAT[p.s].c}"><span class="dot"></span><b>${esc(p.n || p.a)}</b><i>${p.t[0]} storeys</i><small>${STAT[p.s].n}${p.n && nk(p.n) !== nk(p.a) ? ', ' + esc(p.a) : ''}${st.addr ? `, ${num(p.dist)} m away` : ''}</small></button></li>`).join('') || (st.on.some(Boolean) ? '<li class="note">No projects of 5 storeys or more here.</li>' : '<li class="note">Turn on a status above to see projects.</li>');
  $('more').hidden = L.length <= st.shown;
}
const dirOpts = v => DIRS.map(d => `<option value="${d[1]}"${d[1] === v ? ' selected' : ''}>${d[0]}</option>`).join('');
const pickUI = max => `<div class="pick"><label class="w" for="cf">Floor <output id="cfo"></output><input id="cf" type="range" min="1" max="${max}" value="${Math.max(1, Math.round(max * .6))}"></label><label class="w" for="cd">Facing<select id="cd">${dirOpts(135)}</select></label></div><div class="acts"><button class="btn" id="go">Show the view</button></div>`;
function wirePick(open) { const f = $('cf'), o = () => $('cfo').textContent = f.value; o(); f.oninput = o; $('go').onclick = () => open(+f.value, +$('cd').value); }
function card() {
  const c = $('card'), p = st.sel, a = st.addr; c.hidden = !p && !a; if (c.hidden) return;
  if (p) {
    const s = STAT[p.s];
    c.innerHTML = `<button class="x" aria-label="Close">&times;</button><h2>${esc(p.n || p.a)}</h2>${p.n && nk(p.n) !== nk(p.a) ? `<p>${esc(p.a)}</p>` : ''}<p class="pill" style="--c:${s.c}">${s.n}</p><p class="note">${s.note}</p>
    <dl><div><dt>${p.t.length > 1 ? 'Storeys, tallest' : 'Storeys'}</dt><dd>${p.t[0]}</dd></div><div><dt>Homes</dt><dd>${p.u ? num(p.u) : 'Not stated'}</dd></div><div><dt>${p.k ? 'Height' : 'Height, est.'}</dt><dd>${Math.round(p.h)} m</dd></div></dl>
    ${p.t.length > 1 ? `<p>${p.t.length} buildings: ${p.t.join(', ')} storeys.</p>` : ''}${p.o >= now.getFullYear() && p.s !== 2 ? `<p>Occupancy listed on the project page: ${p.o}. This can change.</p>` : ''}
    <div class="acts">${p.w ? `<a class="btn" target="_blank" rel="noopener" href="https://www.antonymalfara.com${esc(p.w)}">See the project page</a>` : ''}<a class="btn alt" target="_blank" rel="noopener" href="https://www.antonymalfara.com/contact">Ask Antony about it</a></div>
    <details><summary>View from a future unit here</summary>${pickUI(p.t[0])}</details>
    <details><summary>City records</summary><p class="note">As written in the City's records.</p><p>${esc(p.m)}</p><ul>${p.r.map(r => `<li>${esc(r[0])} ${esc(r[1])}: ${esc(r[2])}</li>`).join('')}</ul></details>`;
    wirePick((floor, face) => enterUnit({ rec: p.rec, ax: p.x, ay: p.y, name: p.n || p.a, src: p, floor, face })); c.querySelector('.x').onclick = () => { st.sel = null; card(); refresh(); };
  } else {
    const S = scope(), n = i => S.filter(q => q.s === i).length, max = a.rec ? floors(a.rec.h) : 3;
    c.innerHTML = `<button class="x" aria-label="Clear the address">&times;</button><h2>${esc(a.n)}</h2><p>${S.length ? `Within 500 m: ${n(0)} with a permit, ${n(1)} approved, ${n(2)} under review.` : 'No projects of 5 storeys or more within 500 m.'}</p><p><b>See the view from a unit</b></p>${pickUI(max)}<p class="note">${a.rec ? `The building here is about ${Math.round(a.rec.h)} m tall. The floor is an estimate.` : 'The City model shows no building here, so the view is from the lot.'}</p>`;
    wirePick((floor, face) => enterUnit({ rec: a.rec, ax: a.x, ay: a.y, name: a.n, floor, face })); c.querySelector('.x').onclick = () => { st.addr = null; $('q').value = ''; drawRing(); card(); side(); dirty = true; };
  }
}
function select(p, fly) { st.sel = p; if (!st.on[p.s]) { st.on[p.s] = true; $('c' + p.s).checked = true; side(); } if (!st.future) setFuture(true); card(); refresh(); if (fly) flyTo(p.x, p.y, Math.max(420, p.h * 3.2)); window.__opts(true); $('drop').scrollTo({ top: 0 }); $('body').scrollTo({ top: $('card').offsetTop - $('body').offsetTop - (innerWidth <= 700 ? 56 : 8) }); }
let fly = null;
function flyTo(x, y, d, az = 25, tilt = 52) {
  const pad = phone ? 0 : d * .0; const T1 = new THREE.Vector3(x - pad, 0, -y), a = az * rad, t = tilt * rad, C1 = new THREE.Vector3(x - Math.sin(a) * Math.sin(t) * d, Math.cos(t) * d, -y + Math.cos(a) * Math.sin(t) * d);
  if (matchMedia('(prefers-reduced-motion:reduce)').matches || document.hidden) { cam.position.copy(C1); ctl.target.copy(T1); ctl.update(); dirty = shadowDirty = true; return; }
  fly = { t: performance.now(), c: cam.position.clone(), g: ctl.target.clone(), C1, T1, ms: 1300 };
}
function setArea(v) {
  st.area = v; st.addr = null; st.sel = null; st.shown = 12; $('q').value = ''; drawRing(); card(); side(); refresh(); $('body').scrollTo({ top: 0 }); if (v === 'all') return flyTo(0, 5500, 24000, 0, 35);
  const ids = v[0] === 'a' ? D.areas[+v.slice(1)][1] : [+v.slice(1)], h = ids.map(i => D.hoods[i]), S = scope().slice(0, 25), x = S.length ? S.reduce((s, p) => s + p.x, 0) / S.length : h[0][1], y = S.length ? S.reduce((s, p) => s + p.y, 0) / S.length : h[0][2];
  flyTo(x, y, Math.min(3400, Math.max(1500, Math.max(...h.map(q => q[3])) * .75)));
}
async function setAddr(n, x, y) {
  st.sel = null; st.shown = 12; st.addr = { n, x, y, rec: null, h: 0 }; drawRing(); side(); flyTo(x, y, 1050); const a = st.addr;
  const k = Math.floor(x / D.T) + '_' + Math.floor(y / D.T); for (let i = 0; i < 80 && have.has(k) && !tiles.get(k)?.ok; i++) { if (!tiles.has(k)) loadTile(k, ...k.split('_').map(Number)); await new Promise(r => setTimeout(r, 100)); }
  if (st.addr !== a) return; a.rec = hostBuilding(x, y); a.h = a.rec?.h || 0; card(); dirty = true; $('drop').scrollTo({ top: 0 }); $('body').scrollTo({ top: $('card').offsetTop - $('body').offsetTop - (innerWidth <= 700 ? 56 : 8) });
}
// address search
const AB = { avenue: 'ave', street: 'st', road: 'rd', boulevard: 'blvd', drive: 'dr', crescent: 'cres', court: 'crt', ct: 'crt', place: 'pl', square: 'sq', terrace: 'ter', circle: 'crcl', gardens: 'gdns', parkway: 'pkwy', trail: 'trl', east: 'e', west: 'w', north: 'n', south: 's', saint: 'st' };
const nk = s => s.toLowerCase().replace(/[.,']/g, '').replace(/\b(toronto|on|ontario)\b.*$/, '').split(/[\s-]+/).filter(Boolean).map(w => AB[w] || w).join(' ');
const shard = new Map(), getShard = i => { const s = i % D.NS; if (!shard.has(s)) shard.set(s, js(`a_${s}`).catch(e => { shard.delete(s); throw e; })); return shard.get(s).then(a => a.find(r => r[0] === i)); };
let sugs = [], cur = -1, tok = 0;
async function suggest() { // when a street name exists in two former cities, the old City of Toronto one is listed first
  const raw = $('q').value.trim(), m = raw.match(/^(?:(?:unit|suite|apt|#)?\s*\w+\s*-\s*)?(\d+[a-z]?)\s+(.+)$/i), my = ++tok; if (raw.length < 3) return showSug([]);
  const q = nk(raw), pj = P.filter(p => p.n && nk(p.n).includes(q)).slice(0, 3).map(p => ({ t: p.n, p })); if (!m) return showSug(pj, pj.length ? '' : 'Start with the street number, then the street name');
  const n = m[1].toUpperCase(), w = nk(m[2]), hit = []; streets ||= (await js('streets')).map(s => [s, nk(s.split('|')[0])]); streets.forEach(([s, k], i) => { if (k.startsWith(w)) hit.push([k === w ? 0 : k.split(' ')[0] === w.split(' ')[0] ? 1 : 2, k.length, i, s]); });
  const old = s => /Toronto/.test(s.split('|')[1] || '') ? 0 : 1; hit.sort((a, b) => a[0] - b[0] || a[1] - b[1] || old(a[3]) - old(b[3])); const out = (await Promise.all(hit.slice(0, 14).map(async ([, , i, s]) => { const r = await getShard(i), j = r ? r.findIndex((v, z) => z % 3 === 1 && String(v).toUpperCase() === n) : -1; return j > 0 ? { t: `${n} ${s.split('|')[0]}`, s: s.split('|')[1], x: r[j + 1], y: r[j + 2] } : null; }))).filter(Boolean);
  if (my === tok) showSug([...out.slice(0, 7), ...pj], out.length || pj.length ? '' : 'No match in the City address list');
}
function showSug(L, msg = '') { sugs = L; cur = L.length ? 0 : -1; const u = $('sug'); u.hidden = !L.length && !msg; $('q').setAttribute('aria-expanded', String(!u.hidden)); u.innerHTML = L.map((s, i) => `<li role="option" id="s${i}" data-i="${i}" aria-selected="${i === cur}">${esc(s.t)}${s.s ? `, ${esc(s.s)}` : ''}</li>`).join('') || (msg ? `<li class="no">${esc(msg)}</li>` : ''); }
function choose(i) { const s = sugs[i]; if (!s) return; $('q').value = s.t; showSug([]); $('q').blur(); if (s.p) { st.addr = null; drawRing(); side(); select(s.p, true); } else setAddr(s.t, s.x, s.y); }

function wire() {
  $('stat').insertAdjacentHTML('beforeend', STAT.map((s, i) => `<label style="--c:${s.c}" title="${s.note}"><input type="checkbox" id="c${i}" checked><b>${s.n.replace(" issued", `<span class="lg"> issued</span>`)}</b><i id="n${i}"></i></label>`).join(''));
  STAT.forEach((_, i) => $('c' + i).onchange = e => { st.on[i] = e.target.checked; side(); refresh(); });
  for (const id of ['when', 'uwhen']) $(id).onclick = e => e.target.dataset.v && setFuture(e.target.dataset.v === '1');
  $('season').innerHTML = SEAS.map((s, i) => `<button data-v="${i}">${s[0]}</button>`).join(''); $('season').onclick = e => { if (e.target.dataset.v) { st.season = +e.target.dataset.v; setSun(); } };
  $('use').innerHTML = SEAS.map((s, i) => `<option value="${i}">${s[0]}</option>`).join(''); $('use').onchange = e => { st.season = +e.target.value; setSun(); unitText(); };
  for (const id of ['time', 'ut']) $(id).oninput = e => { st.min = +e.target.value; setSun(); };
  const PL = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M7 4l13 8-13 8z"/></svg>', PA = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>'; let tick = 0;
  $('play').innerHTML = PL; $('play').onclick = () => { if (tick) { clearInterval(tick); tick = 0; } else { if (st.min >= 1275) st.min = 330; tick = setInterval(() => { st.min += 15; if (st.min >= 1290) { clearInterval(tick); tick = 0; $('play').innerHTML = PL; } setSun(); }, 180); } $('play').innerHTML = tick ? PA : PL; $('play').setAttribute('aria-label', tick ? 'Pause' : 'Play the day'); };
  const opt = (v, n) => `<option value="${v}">${esc(n)}</option>`; $('area').innerHTML = opt('all', 'All of Toronto') + '<optgroup label="Popular areas">' + D.areas.map((a, i) => opt('a' + i, a[0])).join('') + '</optgroup><optgroup label="City neighbourhoods">' + D.hoods.map((h, i) => [h[0], i]).sort((a, b) => a[0].localeCompare(b[0])).map(([n, i]) => opt('h' + i, n)).join('') + '</optgroup>'; $('area').value = st.area; $('area').onchange = e => setArea(e.target.value);
  $('list').onclick = e => { const b = e.target.closest('button'); if (b) select(P[+b.dataset.i], true); }; $('more').onclick = () => { st.shown += 30; side(); };
  let deb; $('q').oninput = () => { clearTimeout(deb); deb = setTimeout(() => suggest().catch(() => showSug([], 'Address search did not load. Try again.')), 140); };
  $('q').onkeydown = async e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (sugs.length) { cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + sugs.length) % sugs.length; [...$('sug').children].forEach((l, i) => l.setAttribute('aria-selected', String(i === cur))); $('q').setAttribute('aria-activedescendant', 's' + cur); } } else if (e.key === 'Enter') { e.preventDefault(); clearTimeout(deb); await suggest().catch(() => { }); choose(Math.max(0, cur)); } else if (e.key === 'Escape') showSug([]); };
  $('sug').onpointerdown = e => { const l = e.target.closest('li[data-i]'); if (l) { e.preventDefault(); choose(+l.dataset.i); } }; $('q').onblur = () => setTimeout(() => showSug([]), 150);
  lab.onclick = e => { const v = e.target.closest('.area')?.dataset.go; if (v) { $('area').value = v; setArea(v); } };
  $('zin').onclick = () => zoom(.62); $('zout').onclick = () => zoom(1.6); $('north').onclick = () => { const d = cam.position.distanceTo(ctl.target); flyTo(ctl.target.x, -ctl.target.z, d, 0, ctl.getPolarAngle() / rad); };
  const listOpen = v => { $('lb').hidden = !v; $('lt').setAttribute('aria-expanded', String(v)); }; $('lt').onclick = () => listOpen($('lb').hidden); listOpen(false);
  const showOpts = v => { $('panel').classList.toggle('shut', !v); $('grab').setAttribute('aria-expanded', String(v)); $('grab').textContent = v ? 'Hide' : 'Options'; resize(); }; $('grab').onclick = () => showOpts($('panel').classList.contains('shut')); window.__opts = showOpts;
  $('udir').innerHTML = dirOpts(135); $('udir').onchange = e => { const u = st.unit; u.face = +e.target.value; u.yaw = u.face * rad; u.pitch = -.05; placeUnit(u); unitText(); }; $('ufl').oninput = e => { st.unit.floor = +e.target.value; placeUnit(st.unit); unitText(); }; $('uexit').onclick = exitUnit; addEventListener('keydown', e => { if (e.key === 'Escape' && st.unit) exitUnit(); });
  // canvas: click a project, or drag to look around in the unit view
  let dn = null; const cv = $('gl');
  cv.addEventListener('pointerdown', e => { dn = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, m: 0 }; fly = null; if (st.unit) cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => { if (!dn) return; dn.m = Math.max(dn.m, Math.hypot(e.clientX - dn.x, e.clientY - dn.y)); const u = st.unit; if (u) { const k = cam.fov * rad / $('map').clientHeight; u.yaw -= (e.clientX - dn.lx) * k; u.pitch = Math.max(-1.3, Math.min(1.2, u.pitch + (e.clientY - dn.ly) * k)); dirty = shadowDirty = true; } dn.lx = e.clientX; dn.ly = e.clientY; });
  cv.addEventListener('pointerup', e => { const d = dn; dn = null; if (!d || d.m > 6 || st.unit) return; const p = pickAt(e.clientX, e.clientY); if (p) select(p, false); else if (st.sel) { st.sel = null; card(); refresh(); } });
  cv.addEventListener('pointercancel', () => dn = null);
  cv.addEventListener('wheel', e => { if (st.unit) { cam.fov = Math.max(20, Math.min(85, cam.fov + e.deltaY * .03)); cam.updateProjectionMatrix(); dirty = true; e.preventDefault(); } else fly = null; }, { passive: false });
  cv.addEventListener('keydown', e => { const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], u = st.unit; if (!k) { if (!u && (e.key === '+' || e.key === '=')) zoom(.75); if (!u && e.key === '-') zoom(1.33); return; } e.preventDefault(); if (u) { u.yaw += k[0] * .08; u.pitch = Math.max(-1.3, Math.min(1.2, u.pitch + k[1] * .06)); } else { const d = cam.position.distanceTo(ctl.target) * .08, a = Math.atan2(ctl.target.x - cam.position.x, -(ctl.target.z - cam.position.z)), mv = new THREE.Vector3(Math.cos(a) * k[0] + Math.sin(a) * k[1], 0, Math.sin(a) * k[0] - Math.cos(a) * k[1]).multiplyScalar(d); cam.position.add(mv); ctl.target.add(mv); } dirty = shadowDirty = true; });
}
function zoom(f) { const d = Math.max(ctl.minDistance, Math.min(ctl.maxDistance, cam.position.distanceTo(ctl.target) * f)), v = cam.position.clone().sub(ctl.target).setLength(d); fly = { t: performance.now(), c: cam.position.clone(), g: ctl.target.clone(), C1: ctl.target.clone().add(v), T1: ctl.target.clone(), ms: 260 }; }
const rc = new THREE.Raycaster();
function pickAt(x, y) { // nearest project under the pointer, unless an existing building is in front
  if (!st.future) return null; const B = $('gl').getBoundingClientRect(); rc.setFromCamera(new THREE.Vector2((x - B.left) / B.width * 2 - 1, 1 - (y - B.top) / B.height * 2), cam); const o = rc.ray.origin, d = rc.ray.direction, hl = Math.hypot(d.x, d.z); if (hl < 1e-4) return null; const ox = o.x, oy = -o.z, dx = d.x / hl, dy = -d.z / hl, s = d.y / hl;
  const cast = r => { let b = 1e9; for (const [z0, z1, g] of r.t) { const h = hits(g[0], ox, oy, dx, dy); if (inside(g[0], ox, oy)) h.unshift(0); for (let i = 0; i + 1 < h.length; i += 2) { const a = o.y + h[i] * s; if (a >= z0 && a <= z1) b = Math.min(b, h[i]); else if (a > z1 && o.y + h[i + 1] * s <= z1) b = Math.min(b, (z1 - o.y) / s); } } return b; };
  let best = null, bd = 1e9; for (const p of P) if (live(p)) { const t = cast(p.rec); if (t < bd) { bd = t; best = p; } } if (!best) return null;
  for (const b of blocks()) if (b) for (const r of b.recs) { const t = (Math.max(r.x0, Math.min(r.x1, ox + dx * bd)) - ox) * dx + (Math.max(r.y0, Math.min(r.y1, oy + dy * bd)) - oy) * dy; if (t < -60 || r.h < 3) continue; const cx = (r.x0 + r.x1) / 2 - ox, cy = (r.y0 + r.y1) / 2 - oy, al = cx * dx + cy * dy, off = Math.abs(cx * dy - cy * dx), rr = Math.hypot(r.x1 - r.x0, r.y1 - r.y0) / 2; if (al < 0 || al - rr > bd || off > rr) continue; if (!gone(r) && cast(r) < bd - 1) return null; }
  return best;
}

// ---------------------------------------------------------------- loop: draws only when something changed
let lastT = 0, moveT = 0; const lastC = new THREE.Vector3(), lastG = new THREE.Vector3();
function resize() {
  // The map sits between the controls. The view from a unit fills the frame.
  const out = !st.unit, m = $('map').style, f = $('area').parentElement, bar = $('sunbox').offsetHeight;
  m.top = !out ? '' : (innerWidth > 700 ? $('panel').offsetHeight : $('panel').classList.contains('shut') ? $('q').parentElement.offsetHeight : f.offsetTop + f.offsetHeight + 8) + 'px'; m.height = 'auto'; m.bottom = out ? bar + 'px' : '';
  if (out) { document.body.style.setProperty('--bar', bar + 'px'); document.body.style.setProperty('--top', m.top); }
  const w = $('map').clientWidth, h = $('map').clientHeight; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); dirty = true; resize.u = st.unit; }
function frame(t) {
  requestAnimationFrame(frame); if (!!resize.u !== !!st.unit) resize();
  if (fly) { const k = Math.min(1, (t - fly.t) / fly.ms), e = k < .5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; cam.position.lerpVectors(fly.c, fly.C1, Math.max(0, e)); ctl.target.lerpVectors(fly.g, fly.T1, Math.max(0, e)); if (k >= 1) fly = null; }
  ring.visible = labG.visible = !st.unit; { const far = !st.unit && cam.position.distanceTo(ctl.target) > 11000; for (const t of tiles.values()) if (t.b) t.b.group.visible = !far; } if (st.unit) { const u = st.unit, c = Math.cos(u.pitch); cam.lookAt(cam.position.x + Math.sin(u.yaw) * c, cam.position.y + Math.sin(u.pitch), cam.position.z - Math.cos(u.yaw) * c); } else { ctl.update(); if (ctl.target.y) { cam.position.y -= ctl.target.y; ctl.target.y = 0; } if (cam.position.y < 3) cam.position.y = 3; }
  if (cam.position.distanceToSquared(lastC) > .01 || ctl.target.distanceToSquared(lastG) > .01) { lastC.copy(cam.position); lastG.copy(ctl.target); dirty = true; moveT = t; shadowDirty = true; }
  if (t - lastT > 220) { lastT = t; wantTiles(); if (t - labT > 600 && (labT === 0 || moveT > labT - 600)) { streetLabels(); labT = t; dirty = true; } }
  if (!dirty) return; dirty = false; sky.position.copy(cam.position); const dist = st.unit ? 0 : cam.position.distanceTo(ctl.target); scene.fog.near = Math.max(4500, dist * 1.4); scene.fog.far = Math.max(24000, dist * 4);
  if (shadowDirty) { fitShadow(); shadowDirty = false; } renderer.render(scene, cam); htmlLabels();
  const a = st.unit ? st.unit.yaw : Math.atan2(ctl.target.x - cam.position.x, -(ctl.target.z - cam.position.z)); $('north').firstElementChild.style.transform = `rotate(${-a}rad)`;
}

// ---------------------------------------------------------------- start
async function start() {
  const [m, b, tl] = await Promise.all([js('main'), gz('base.bin'), gz('tall.bin')]); D = m; P = D.projects; P.forEach((p, i) => { p.i = i; parseProject(p); }); have = new Set(D.tiles.map(t => t.join('_')));
  const [y, mo, d] = D.updated.split('-'); $('upd').textContent = `We update this map with City records every month. Last update: ${MON[mo - 1]} ${+d}, ${y}.`;
  const h = new Uint32Array(b, 0, 6); let o = 24; const cut = n => { const r = new Int16Array(b, o, n); o += n * 2; return r; }, r = cut(h[1]), g = cut(h[3]), w = cut(h[5]), G = new THREE.Group(), out = [[], [], [], [], [], []];
  ribbons(r, h[0], 0, 0, true, out); addRoads(G, out); G.add(groundMesh(areas(g, h[2], 0, 0, true, 1), MAT.green, -19), groundMesh(areas(w, h[4], 0, 0, true, 1), MAT.water, -17)); scene.add(G);
  tall = new Block(); tall.build(new Int16Array(tl, 4), new Uint32Array(tl, 0, 1)[0], 0, 0, true); scene.add(tall.group);
  STAT.forEach((s, i) => { pm[i] = projMesh(P.filter(p => p.s === i), s.c, PM[i]); scene.add(pm[i]); });
  wire(); syncWhen(); setSun(); resize(); addEventListener('resize', resize); new ResizeObserver(() => { const k = $('panel').offsetHeight + '|' + $('sunbox').offsetHeight; if (innerWidth > 700 && !st.unit && k !== resize.k) { resize.k = k; resize(); } }).observe($('panel')); document.fonts?.ready.then(resize); cam.position.set(-1500, 2600, -4200); setArea(st.area); fly && (cam.position.copy(fly.C1), ctl.target.copy(fly.T1), fly = null); refresh(); $('loading').remove(); requestAnimationFrame(frame);
  const a = new URLSearchParams(location.search).get('address'); window.__map = { st, cam, ctl, tiles, P, D, enterUnit, sun, sunMinutes, renderer, setAddr };
  if (a) { $('q').value = a; await suggest(); choose(0); }
}
start().catch(e => { console.error(e); const l = $('loading'); if (l) l.textContent = 'The map did not load. Refresh the page to try again.'; });
