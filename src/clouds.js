import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from './noise.js';

// Bulutlar: gerçek bulut türleri, stilize low-poly (yumuşak köşeli top kümeleri, düz tabanlar,
// alttan gri üstten beyaz köşe renkleri). Yükseklikler gezegen ölçeğine göre katmanlıdır:
//  alçak (deniz seviyesinden ~60–120 m): Cumulus, Stratocumulus, Stratus, Nimbostratus
//  orta (~170–240 m): Altocumulus, Altostratus
//  yüksek (~300–400 m): Cirrus, Cirrocumulus, Cirrostratus
//  dikey (60 → 300 m): Cumulonimbus (örs biçimli tepe)
// Nimbostratus ve Cumulonimbus'un altından yağmur yağar. Tüm bulutlar 3 çizim çağrısında birleştirilir
// (opak, yarı saydam, yağmur).

const WHITE = new THREE.Color(0xf4f6f8), SHADE = new THREE.Color(0xb9c2cc);
const DARK_TOP = new THREE.Color(0x9aa3ad), DARK_BASE = new THREE.Color(0x5f6872);

/** Taban düzleştirilmiş, hafif yuvarlak low-poly top (bulut "pofu"). */
let puffSeed = 0;
function puff(r, x, y, z, sx = 1, sy = 1, sz = 1, flat = 0.35) {
  const g = new THREE.IcosahedronGeometry(1, r < 2.6 ? 0 : 1);
  g.deleteAttribute('uv');
  const p = g.attributes.position, nr = g.attributes.normal;
  const seed = (puffSeed = (puffSeed + 1.618) % 97);
  for (let i = 0; i < p.count; i++) {
    const dx = p.getX(i), dy = p.getY(i), dz = p.getZ(i);
    // Aynı köşe (yön) her üçgende aynı pürüzü alır: çatlak olmaz
    const h = Math.sin(dx * 12.9898 + dy * 78.233 + dz * 37.719 + seed) * 43758.5453;
    const rr = r * (0.9 + (h - Math.floor(h)) * 0.2);
    let px = dx * rr, py = dy * rr, pz = dz * rr;
    let nx = dx / sx, ny = dy / sy, nz = dz / sz;
    if (py < -r * flat) { py = -r * flat; ny -= 1.5; } // düz taban, normal aşağı döner
    const l = Math.hypot(nx, ny, nz);
    p.setXYZ(i, px * sx + x, py * sy + y, pz * sz + z);
    nr.setXYZ(i, nx / l, ny / l, nz / l);
  }
  return g;
}

/** Geometriye yükseklikle değişen renk: alt koyu (lo), üst açık (hi). */
function tint(g, lo, hi, y0, y1) {
  const n = g.attributes.position.count, c = new Float32Array(n * 3), col = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const k = Math.min(1, Math.max(0, (g.attributes.position.getY(i) - y0) / (y1 - y0)));
    col.copy(lo).lerp(hi, k * k * (3 - 2 * k));
    c.set([col.r, col.g, col.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

const merge = (parts) => {
  const nonIdx = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of nonIdx) if (g.attributes.uv) g.deleteAttribute('uv');
  return mergeGeometries(nonIdx); // top normalleri korunur: yumuşak, pamuk gibi gölgeleme
};

// ---------------- Bulut türleri (yerel: +Y yukarı, taban y≈0) ----------------

function cumulus(rand, s = 1) {
  const parts = [];
  const W = (7 + rand() * 6) * s, D = W * (0.55 + rand() * 0.35), H = (5 + rand() * 6) * s;
  const nb = 6 + Math.floor(rand() * 4);
  for (let i = 0; i < nb; i++) { // geniş düz taban
    const r = (2.4 + rand() * 1.8) * s;
    parts.push(puff(r, (rand() - 0.5) * W * 1.5, r * 0.3, (rand() - 0.5) * D * 1.5, 1.35, 0.7, 1.3, 0.3));
  }
  const nt = 8 + Math.floor(rand() * 6);
  for (let i = 0; i < nt; i++) { // kubbe: merkeze yakın toplar daha yüksek
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand());
    const r = (2.2 + rand() * 2.6) * s * (1 - 0.35 * d);
    parts.push(puff(r, Math.cos(a) * d * W * 0.7, (1 - d * d) * H + r * 0.5, Math.sin(a) * d * D * 0.7, 1, 0.95, 1, 0.45));
  }
  return tint(merge(parts), SHADE, WHITE, 0, H + 3 * s);
}

function stratocumulus(rand) {
  const parts = [];
  const L = 50 + rand() * 30;
  for (let x = -L / 2; x < L / 2; x += 5 + rand() * 3) {
    const r = 4 + rand() * 2.5;
    parts.push(puff(r, x, r * 0.3, (rand() - 0.5) * 8, 1.4, 0.55, 1.1, 0.25));
  }
  return tint(merge(parts), SHADE, WHITE, 0, 5);
}

function stratus(rand) {
  const parts = [];
  for (let i = 0; i < 4; i++) parts.push(puff(10 + rand() * 4, (rand() - 0.5) * 50, 0.5, (rand() - 0.5) * 14, 3.2, 0.12, 1.2, 0.6));
  return tint(merge(parts), new THREE.Color(0xd5dbe1), WHITE, -1, 2);
}

function altocumulus(rand) {
  // "Koyun sürüsü": düzenli ama düzensiz aralıklı küçük toplar
  const parts = [];
  const nx = 6 + Math.floor(rand() * 3), nz = 4 + Math.floor(rand() * 2);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    if (rand() < 0.15) continue;
    const r = 1.6 + rand() * 0.9;
    parts.push(puff(r, (i - nx / 2) * 5.2 + (rand() - 0.5) * 1.6, r * 0.4, (j - nz / 2) * 5.2 + (rand() - 0.5) * 1.6, 1.15, 0.75, 1.15));
  }
  return tint(merge(parts), SHADE, WHITE, 0, 2.5);
}

function altostratus(rand) {
  // Geniş, ince, yarı saydam örtü: alana dağılmış yassı loblar (yandan bakınca ince bir tabaka)
  const parts = [];
  const L = 110 + rand() * 50, W = 50 + rand() * 30;
  for (let i = 0; i < 12; i++) {
    parts.push(puff(13 + rand() * 7, (rand() - 0.5) * L, 1 + rand() * 2.5, (rand() - 0.5) * W, 1.5, 0.12, 1.3, 0.6));
  }
  return tint(merge(parts), new THREE.Color(0xc9d1d9), WHITE, 0, 7);
}

function cirrocumulus(rand) {
  const parts = [];
  const nx = 9 + Math.floor(rand() * 4), nz = 4;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    if (rand() < 0.2) continue;
    const r = 0.9 + rand() * 0.5;
    parts.push(puff(r, (i - nx / 2) * 3 + (j % 2) * 1.5, 0, (j - nz / 2) * 3, 1, 0.7, 1));
  }
  return tint(merge(parts), new THREE.Color(0xdde3e8), WHITE, -0.5, 1);
}

/** Yarı saydam ince şerit (cirrostratus) ya da kavisli tüy (cirrus): yatay düzlemde bükülmüş, uçları incelen bant. */
function ribbon(points, width, out) {
  const pos = [];
  const n = points.length;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0, z0] = points[i], [x1, y1, z1] = points[i + 1];
    const t0 = i / (n - 1), t1 = (i + 1) / (n - 1);
    const w0 = width * Math.sin(Math.PI * t0) ** 0.6 + 0.05, w1 = width * Math.sin(Math.PI * t1) ** 0.6 + 0.05;
    // yatay dik yön
    const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, px = -dz / l, pz = dx / l;
    const a = [x0 + px * w0, y0, z0 + pz * w0], b = [x0 - px * w0, y0, z0 - pz * w0];
    const c = [x1 + px * w1, y1, z1 + pz * w1], d = [x1 - px * w1, y1, z1 - pz * w1];
    pos.push(...a, ...b, ...c, ...b, ...d, ...c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.push(g);
}

function cirrus(rand) {
  // Rüzgârla taranmış tüyler: aynı yönde kıvrılan birkaç uzun ince iz
  const parts = [];
  const strands = 4 + Math.floor(rand() * 4);
  for (let k = 0; k < strands; k++) {
    const pts = [], L = 30 + rand() * 30, bend = (rand() * 0.5 + 0.4) * (rand() < 0.5 ? 1 : -1);
    const ox = (rand() - 0.5) * 16, oz = (rand() - 0.5) * 16;
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      pts.push([ox + t * L, Math.sin(t * Math.PI) * 1.5, oz + bend * L * t * t * 0.6]);
    }
    ribbon(pts, 1.2 + rand() * 1.6, parts);
    // tüyün ucundaki aşağı kıvrık "kanca"
    const e = pts[pts.length - 1];
    ribbon([[e[0], e[1], e[2]], [e[0] + 3, e[1] - 1.5, e[2] + bend * 4], [e[0] + 4, e[1] - 4, e[2] + bend * 6]], 0.8, parts);
  }
  return mergeGeometries(parts);
}

function cirrostratus(rand) {
  const parts = [];
  for (let k = 0; k < 3; k++) {
    const pts = [], L = 80 + rand() * 40, oz = (k - 1) * 9 + (rand() - 0.5) * 4;
    for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push([(t - 0.5) * L, 0, oz + Math.sin(t * Math.PI * 2) * 3]); }
    ribbon(pts, 3 + rand() * 3, parts);
  }
  return mergeGeometries(parts);
}

/** Cumulonimbus: koyu tabanlı dikey kule, üstte geniş düz örs. Yükseklik ~H m. */
function cumulonimbus(rand, H) {
  const parts = [];
  const levels = 13;
  for (let i = 0; i < levels; i++) {
    const t = i / (levels - 1), y = t * H * 0.84;
    const R = 30 * (1 - t * 0.4) * (0.9 + rand() * 0.2);
    const n = 7;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rand() * 0.9;
      const r = R * (0.45 + rand() * 0.3);
      const d = R * (0.35 + rand() * 0.3);
      parts.push(puff(r, Math.cos(a) * d, y + r * 0.2, Math.sin(a) * d, 1, 1, 1, i === 0 ? 0.3 : 0.7));
    }
  }
  // Yanlardan taşan küçük kabarcıklar (karnabahar dokusu)
  for (let k = 0; k < 18; k++) {
    const t = rand() * 0.85, a = rand() * Math.PI * 2, R = 30 * (1 - t * 0.4);
    const r = 5 + rand() * 6;
    parts.push(puff(r, Math.cos(a) * R * 0.75, t * H * 0.84, Math.sin(a) * R * 0.75));
  }
  // Örs: rüzgâr yönünde (+x) uzayan, kenarı incelen yassı tepe
  for (let k = 0; k < 14; k++) {
    const u = rand(), x = -20 + u * 90, w = 26 * (1 - u * 0.4);
    parts.push(puff(14 + rand() * 8, x, H * 0.88 + rand() * 6 - u * 4, (rand() - 0.5) * w * 2, 1.5, 0.3, 1.3, 0.6));
  }
  return tint(merge(parts), DARK_BASE, WHITE, 0, H * 0.5);
}

function nimbostratus(rand) {
  const parts = [];
  for (let i = 0; i < 9; i++) {
    const a = rand() * Math.PI * 2, d = rand() * 35;
    parts.push(puff(16 + rand() * 8, Math.cos(a) * d, 6 + rand() * 6, Math.sin(a) * d, 1.5, 0.55, 1.5, 0.4));
  }
  return tint(merge(parts), DARK_BASE, DARK_TOP, 0, 22);
}

// ---------------- Yağmur (kayan ince çizgiler) ----------------
const rainVert = /* glsl */ `
attribute vec3 aDown; attribute float aLen; attribute float aOff; attribute float aEnd;
uniform float uTime;
varying float vA;
void main() {
  float d = mod(uTime * 22.0 + aOff, aLen);
  vec3 p = position + aDown * (d + aEnd * 3.5);
  vA = 1.0 - d / aLen;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const rainFrag = /* glsl */ `
uniform vec3 uColor; varying float vA;
void main() { gl_FragColor = vec4(uColor, 0.45 * (0.35 + 0.65 * vA)); }`;

export function makeClouds(radius, seed) {
  const rand = mulberry32(seed);
  const group = new THREE.Group();
  const opaque = [[], [], [], [], [], []], soft = [[], [], [], [], [], []];
  const rain = { pos: [], down: [], len: [], off: [], end: [] };
  const FACE_DIRS = [
    new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1),
  ];
  const faceOf = (v) => {
    const ax = Math.abs(v.x), ay = Math.abs(v.y), az = Math.abs(v.z);
    if (ax >= ay && ax >= az) return v.x >= 0 ? 0 : 1;
    if (ay >= az) return v.y >= 0 ? 2 : 3;
    return v.z >= 0 ? 4 : 5;
  };
  const d = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), qy = new THREE.Quaternion();
  const m = new THREE.Matrix4(), sv = new THREE.Vector3(1, 1, 1);

  const randDir = (out) => {
    const u = rand() * 2 - 1, th = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    return out.set(s * Math.cos(th), u, s * Math.sin(th));
  };
  const near = new THREE.Vector3(), tmp = new THREE.Vector3();
  let nearSpread = 0; // >0 ise bir sonraki bulut 'near' yönünün çevresine konur
  const place = (geo, alt, buckets, scale = 1) => {
    randDir(d);
    if (nearSpread > 0) d.copy(near).addScaledVector(randDir(tmp), nearSpread).normalize();
    q.setFromUnitVectors(Y, d).multiply(qy.setFromAxisAngle(Y, rand() * Math.PI * 2));
    m.compose(d.clone().multiplyScalar(radius + alt), q, sv.setScalar(scale));
    const g = geo.clone();
    g.applyMatrix4(m);
    buckets[faceOf(d)].push(g);
    return { d: d.clone(), q: q.clone(), r: radius + alt };
  };
  const addRain = (at, area, count) => {
    const down = at.d.clone().negate();
    const tx = new THREE.Vector3(1, 0, 0).applyQuaternion(at.q), tz = new THREE.Vector3(0, 0, 1).applyQuaternion(at.q);
    const L = at.r - radius + 5; // buluttan yere kadar
    for (let i = 0; i < count; i++) {
      const p = at.d.clone().multiplyScalar(at.r).addScaledVector(tx, (rand() - 0.5) * area).addScaledVector(tz, (rand() - 0.5) * area);
      const off = rand() * L;
      for (const e of [0, 1]) {
        rain.pos.push(p.x, p.y, p.z); rain.down.push(down.x, down.y, down.z);
        rain.len.push(L); rain.off.push(off); rain.end.push(e);
      }
    }
  };

  const k = Math.min(3, (radius / 400) ** 2); // gezegen büyüklüğüne göre miktar
  const N = (n) => Math.round(n * k / 3);
  // Kümeler: bir merkez çevresinde farklı boyda bulutlar (açık gök ile bulutlu bölgeler karışık)
  const cluster = (count, per, spread, fn) => {
    for (let c = 0; c < count; c++) {
      randDir(near); nearSpread = 0;
      const n = per[0] + Math.floor(rand() * (per[1] - per[0] + 1));
      for (let i = 0; i < n; i++) { nearSpread = spread * Math.sqrt(rand()); fn(); }
      nearSpread = 0;
    }
  };
  const cu = () => place(cumulus(rand, 0.9 + rand() ** 2 * 1.4), 70 + rand() * 35, opaque);
  cluster(N(46), [5, 11], 0.16, cu);
  for (let i = 0; i < N(70); i++) cu();
  cluster(N(14), [3, 6], 0.18, () => place(stratocumulus(rand), 95 + rand() * 25, opaque));
  for (let i = 0; i < N(30); i++) place(stratus(rand), 60 + rand() * 15, soft);
  for (let i = 0; i < N(28); i++) place(altostratus(rand), 200 + rand() * 40, soft);
  for (let i = 0; i < N(9); i++) addRain(place(cumulonimbus(rand, 150 + rand() * 50), 55 + rand() * 10, opaque, 0.8), 30, 180);
  for (let i = 0; i < N(8); i++) addRain(place(nimbostratus(rand), 70 + rand() * 15, opaque), 60, 260);

  const opaqueMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, emissive: 0x30363e });
  const softMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, emissive: 0x585e66, transparent: true, opacity: 0.5,
    depthWrite: false, side: THREE.DoubleSide,
  });
  const faceGroups = FACE_DIRS.map((dir) => ({ dir, meshes: [] }));
  for (let fi = 0; fi < 6; fi++) {
    if (opaque[fi].length) {
      const mo = new THREE.Mesh(mergeGeometries(opaque[fi]), opaqueMat);
      mo.frustumCulled = false;
      group.add(mo);
      faceGroups[fi].meshes.push(mo);
    }
    if (soft[fi].length) {
      for (const g of soft[fi]) if (!g.attributes.color) tint(g, WHITE, WHITE, 0, 1);
      const softGeo = mergeGeometries(soft[fi].map((g) => {
        const n = g.index ? g.toNonIndexed() : g;
        if (n.attributes.uv) n.deleteAttribute('uv');
        if (!n.attributes.normal) n.computeVertexNormals();
        return n;
      }));
      const ms = new THREE.Mesh(softGeo, softMat);
      ms.renderOrder = 2;
      ms.frustumCulled = false;
      group.add(ms);
      faceGroups[fi].meshes.push(ms);
    }
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(rain.pos, 3));
  rg.setAttribute('aDown', new THREE.Float32BufferAttribute(rain.down, 3));
  rg.setAttribute('aLen', new THREE.Float32BufferAttribute(rain.len, 1));
  rg.setAttribute('aOff', new THREE.Float32BufferAttribute(rain.off, 1));
  rg.setAttribute('aEnd', new THREE.Float32BufferAttribute(rain.end, 1));
  const rainMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0xc8d4e0) } },
    vertexShader: rainVert, fragmentShader: rainFrag, transparent: true, depthWrite: false,
  });
  const mRain = new THREE.LineSegments(rg, rainMat);
  mRain.frustumCulled = false;
  group.add(mRain);
  group.userData.update = (dt) => { rainMat.uniforms.uTime.value += dt; };
  group.userData.updateVisibility = (viewDir, alt = 0) => {
    const horizon = Math.acos(Math.min(1, radius / (radius + Math.max(alt, 220))));
    const minDot = Math.cos(Math.min(Math.PI, horizon + 1.1));
    for (const fg of faceGroups) {
      const vis = fg.dir.dot(viewDir) >= minDot;
      for (const ms of fg.meshes) ms.visible = vis;
    }
  };
  return group;
}

/** Hata ayıklama / önizleme: tek tek bulut türü geometrileri (rand, ...) */
export const CLOUD_TYPES = { cumulus, stratocumulus, stratus, altocumulus, altostratus, cirrocumulus, cirrostratus, cirrus, cumulonimbus, nimbostratus };
