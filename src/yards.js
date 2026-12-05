import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Hangarlar arasındaki avlular (süs): 1) kargo ve yakıt köşesi, 2) maden yükleme alanı.
// Stil: stilize low-poly, düz gölgeleme, köşe renkleri. Her avlu birkaç birleştirilmiş mesh'ten oluşur (az çizim çağrısı).
// Yerel çerçeve: y yukarı, z pistten uzağa (eksi z = apron tarafı), x hangar sırası boyunca.

const WOOD = 0x9a6a3c, WOOD_D = 0x5e3b1f, STEEL = 0x6b7076, FRAME = 0x3d444b, ACCENT = 0xb8743a, TIRE = 0x23262a;
const STONE = 0x8d8b85, COPPER = 0xb5713f, IRON = 0x8e5c4b, CRYSTAL = 0x6fe3f0;

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
const BOX = new THREE.BoxGeometry(1, 1, 1);
const cylCache = new Map();
const CYL = (seg) => { if (!cylCache.has(seg)) cylCache.set(seg, new THREE.CylinderGeometry(1, 1, 1, seg)); return cylCache.get(seg); };
const ROCK = new THREE.DodecahedronGeometry(1, 0);
const BUSH = new THREE.IcosahedronGeometry(1, 0);
const SHARD = new THREE.OctahedronGeometry(1, 0);

/** Basit sözde rastgele (aynı tohum → aynı yerleşim) */
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

class Kit {
  constructor() { this.parts = { solid: [], glow: [], bulb: [] }; }
  add(geo, color, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0, layer = 'solid') {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
    g.applyMatrix4(_m);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const c = new THREE.Color(color), n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.parts[layer].push(g);
  }
  /** kutu: (x, z) tabanın merkezi, y alt yüz */
  box(c, x, y, z, sx, sy, sz, ry = 0, rx = 0, rz = 0, layer) { this.add(BOX, c, x, y + sy / 2, z, sx, sy, sz, rx, ry, rz, layer); }
  /** kutu, merkezden */
  boxC(c, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0, layer) { this.add(BOX, c, x, y, z, sx, sy, sz, rx, ry, rz, layer); }
  cyl(c, x, y, z, r, h, seg = 8, rx = 0, ry = 0, rz = 0, layer) { this.add(CYL(seg), c, x, y, z, r, h, r, rx, ry, rz, layer); }
  rock(c, x, y, z, sx, sy, sz, seed = 0, layer) { this.add(ROCK, c, x, y, z, sx, sy, sz, seed * 1.3, seed * 2.1, seed * 0.7, layer); }

  build(mats) {
    const g = new THREE.Group();
    for (const k of Object.keys(this.parts)) {
      if (!this.parts[k].length) continue;
      const geo = mergeGeometries(this.parts[k]);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mats[k]);
      m.castShadow = k === 'solid'; m.receiveShadow = true;
      g.add(m);
    }
    return g;
  }
}

// ---------------- Parçalar ----------------
function crate(k, x, y, z, s, ry = 0) {
  k.box(WOOD, x, y, z, s, s, s, ry);
  const b = s + 0.06;
  for (const yy of [y + 0.04, y + s - 0.16]) k.box(WOOD_D, x, yy, z, b, 0.12, b, ry); // çerçeve bantları
  k.box(WOOD_D, x, y + 0.04, z, 0.14, s - 0.08, b, ry);                            // orta çıta
}

function barrel(k, x, z, color, fallen = false, ry = 0) {
  const r = 0.42, h = 1.15, dark = new THREE.Color(color).multiplyScalar(0.6).getHex();
  if (!fallen) {
    k.cyl(color, x, h / 2, z, r, h, 9);
    for (const yy of [0.28, 0.87]) k.cyl(dark, x, yy, z, r + 0.025, 0.06, 9);
    k.cyl(dark, x + 0.18, h + 0.01, z + 0.1, 0.07, 0.04, 6); // tıpa
  } else {
    const dx = Math.cos(ry), dz = -Math.sin(ry);
    k.cyl(color, x, r, z, r, h, 9, 0, ry, Math.PI / 2);
    for (const o of [-0.3, 0.3]) k.cyl(dark, x + dx * o, r, z + dz * o, r + 0.025, 0.06, 9, 0, ry, Math.PI / 2);
  }
}

function stain(k, x, z, r, sx = 1, ry = 0) { k.cyl(0x2b2723, x, 0.03, z, r, 0.02, 9, 0, ry, 0); k.add(CYL(7), 0x34302a, x + r * 0.5, 0.035, z + r * 0.2, r * 0.5 * sx, 0.02, r * 0.4, 0, ry, 0); }

function bush(k, x, z, s, seed) {
  const greens = [0x4c7a36, 0x5f8a3c, 0x456d31];
  for (let i = 0; i < 3; i++) {
    const a = seed + i * 2.1, rr = s * 0.45;
    k.add(BUSH, greens[(seed + i) % 3], x + Math.cos(a) * rr, s * 0.55, z + Math.sin(a) * rr, s * (0.8 + rnd(seed + i) * 0.4), s * 0.75, s * (0.8 + rnd(seed + i + 5) * 0.4), a, a * 0.7, 0);
  }
}

function container(k, x, y, z, color, ry = 0) {
  const L = 6, H = 2.6, D = 2.4, dark = new THREE.Color(color).multiplyScalar(0.72).getHex();
  const c = Math.cos(ry), s = Math.sin(ry);
  const P = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  k.box(color, x, y, z, L, H, D, ry);
  for (let i = -4; i <= 4; i++) { // oluklar (uzun yüzlerde)
    const [px, pz] = P(i * 0.62, 0);
    k.box(dark, px, y + 0.15, pz, 0.14, H - 0.3, D + 0.08, ry);
  }
  k.box(dark, x, y + H - 0.12, z, L + 0.06, 0.14, D + 0.06, ry); // üst kenar
  const [ex, ez] = P(L / 2 + 0.02, 0); // kapı ucu: kollar
  for (const o of [-0.5, 0.5]) { const [hx, hz] = P(L / 2 + 0.05, o); k.box(FRAME, hx, y + 0.2, hz, 0.08, H - 0.4, 0.08, ry); }
  k.box(dark, ex, y + 0.05, ez, 0.06, H - 0.1, 0.05, ry);
}

function ladder(k, x, z, h, lean, ry = 0) {
  // taban (x, 0, z), tepe +z yönünde lean kadar ileride (ry ile döner)
  const a = Math.atan2(lean, h), len = Math.hypot(h, lean);
  const c = Math.cos(ry), s = Math.sin(ry);
  const at = (lx, t) => { const lz = lean * t; return [x + lx * c + lz * s, h * t, z - lx * s + lz * c]; };
  for (const lx of [-0.26, 0.26]) { const [px, py, pz] = at(lx, 0.5); k.boxC(WOOD_D, px, py, pz, 0.08, len, 0.08, a, ry, 0); }
  for (let t = 0.1; t < 0.98; t += 0.12) { const [px, py, pz] = at(0, t); k.boxC(WOOD, px, py, pz, 0.52, 0.06, 0.07, a, ry, 0); }
}

function lampPost(k, x, z, armDir = 1) {
  k.cyl(FRAME, x, 3, z, 0.09, 6, 6);
  k.cyl(FRAME, x, 0.15, z, 0.25, 0.3, 6);
  k.boxC(FRAME, x + armDir * 0.6, 5.95, z, 1.3, 0.1, 0.1);
  k.boxC(0x2b3238, x + armDir * 1.15, 5.8, z, 0.6, 0.22, 0.45);
  k.boxC(0xffffff, x + armDir * 1.15, 5.66, z, 0.45, 0.06, 0.3, 0, 0, 0, 'bulb');
  return new THREE.Vector3(x + armDir * 1.15, 5.3, z);
}

function signPost(k, x, z) {
  for (const o of [-1.7, 1.7]) k.cyl(FRAME, x + o, 1.2, z, 0.07, 2.4, 6);
  k.box(0x2b3238, x, 1.55, z, 4.2, 0.95, 0.1);
}

// ---------------- Avlu 1: kargo ve yakıt ----------------
function cargoYard(k, obs) {
  // Konteynerler: biri yerde, ikincisi üstünde hafif çapraz
  container(k, -5, 0, 7, 0xa85a32, 0);
  container(k, -4.6, 2.6, 7.1, 0x3f6f7a, 0.09);
  obs(-5, 7, 3.2, 5.2, 'konteynere'); obs(-8, 7, 1.4, 5.2, 'konteynere'); obs(-2, 7, 1.4, 5.2, 'konteynere');
  ladder(k, -3, 5.0, 2.9, 0.85, Math.PI);
  // Sandık yığını
  const S = [[-13, 4, 0, 1.5, 0.1], [-11.4, 4.2, 0, 1.5, -0.08], [-12.3, 2.5, 0, 1.4, 0.3], [-12.2, 4.1, 1.5, 1.4, 0.05], [-14.6, 5.6, 0, 1.2, 0.5]];
  for (const [x, z, y, s, r] of S) crate(k, x, y, z, s, r);
  crate(k, -12.4, 2.9, 3.6, 1.0, 0.6); // en üstte küçük
  obs(-12.5, 3.8, 2.2, 3.2, 'sandıklara');
  // Brandalı yığın
  k.box(WOOD_D, -15.5, 0, -1.5, 2.8, 0.25, 2.0, 0.2);
  k.add(ROCK, 0x5d6b45, -15.5, 1.0, -1.5, 1.6, 1.0, 1.15, 0.1, 0.2, 0);
  k.add(ROCK, 0x56633f, -15.0, 1.3, -1.3, 0.9, 0.6, 0.8, 0.4, 0.9, 0.1);
  for (const o of [-0.7, 0.7]) k.boxC(0xc9b98a, -15.5 + o, 0.95, -1.5, 0.05, 1.9, 2.36, 0, 0.2, 0); // bağ ipleri
  obs(-15.5, -1.5, 1.7, 2.0, 'yığına');
  // Variller ve yağ lekesi
  const B = [[4, 5, 0x9c3a2a], [5, 5.3, 0xc9a23a], [4.5, 6.2, 0x9c3a2a], [5.6, 6.3, 0x7a4a2a], [3.4, 6.1, 0xc9a23a], [5.2, 4.1, 0x2f5f6a]];
  for (const [x, z, c] of B) barrel(k, x, z, c);
  barrel(k, 6.8, 3.2, 0x9c3a2a, true, 0.7);
  stain(k, 7.3, 2.6, 1.0, 1.4, 0.4);
  obs(4.7, 5.5, 1.7, 1.2, 'varillere');
  // Yakıt tankeri (kamyon)
  const tx = 11, tz = -1.5;
  k.box(0x3a3f44, tx, 0.55, tz, 7, 0.4, 1.9);
  k.box(ACCENT, tx + 2.75, 0.95, tz, 1.5, 1.7, 2.1);
  k.box(0x24303a, tx + 3.52, 1.75, tz, 0.06, 0.65, 1.8);           // ön cam
  for (const o of [-1.07, 1.07]) k.box(0x24303a, tx + 2.9, 1.8, tz + o, 0.8, 0.55, 0.04);
  k.cyl(0xdcd6c8, tx - 0.8, 2.05, tz, 1.05, 4.6, 10, 0, 0, Math.PI / 2);
  for (const o of [-1.6, 0.0, 1.6]) k.cyl(ACCENT, tx - 0.8 + o, 2.05, tz, 1.08, 0.18, 10, 0, 0, Math.PI / 2);
  k.box(FRAME, tx - 0.8, 3.05, tz, 0.7, 0.18, 0.7);                // dolum kapağı
  k.cyl(FRAME, tx - 3.2, 1.6, tz + 0.6, 0.08, 0.6, 6);              // vana
  for (const wx of [2.6, -0.6, -2.4]) for (const o of [-0.95, 0.95]) k.cyl(TIRE, tx + wx, 0.48, tz + o, 0.48, 0.38, 9, Math.PI / 2, 0, 0);
  obs(tx - 1.5, tz, 1.5, 3.2, 'tankere'); obs(tx + 1.5, tz, 1.5, 3.2, 'tankere'); obs(tx + 3, tz, 1.2, 3.2, 'tankere');
  // Alet tezgâhı
  const wx = 1, wz = 9.2;
  k.box(WOOD, wx, 0.9, wz, 2.6, 0.12, 0.9);
  for (const [lx, lz] of [[-1.2, -0.35], [1.2, -0.35], [-1.2, 0.35], [1.2, 0.35]]) k.box(WOOD_D, wx + lx, 0, wz + lz, 0.1, 0.9, 0.1);
  k.box(WOOD_D, wx, 0.25, wz, 2.4, 0.06, 0.8);                      // alt raf
  k.box(0x9c2f2a, wx - 0.7, 1.02, wz, 0.7, 0.32, 0.35);             // alet kutusu
  k.box(STEEL, wx + 0.8, 1.02, wz + 0.1, 0.25, 0.28, 0.35);         // mengene
  k.box(0x9c2f2a, wx + 1.9, 0, wz - 0.3, 0.6, 0.4, 0.35, 0.3);      // yerde alet kutusu
  obs(wx, wz, 1.4, 1.1, 'tezgâha');
  // Çalılar ve taşlar (kenarlarda)
  bush(k, -18.5, 9.5, 1.0, 1); bush(k, 18.2, 9.0, 1.1, 4); bush(k, -18.8, -7.5, 0.8, 7); bush(k, 17.5, -8.5, 0.9, 2);
  k.rock(STONE, 16.8, 0.25, 8.0, 0.7, 0.5, 0.6, 3); k.rock(STONE, -17.6, 0.2, -6.4, 0.5, 0.35, 0.5, 5);
  // Lamba direği ve tabela
  const lamp = lampPost(k, 0, -5, 1);
  obs(0, -5, 0.3, 6, 'direğe');
  signPost(k, -9, -7.5);
  obs(-9, -7.5, 1.9, 2, 'tabelaya');
  return { lamp, light: 0xffd9a0, sign: { text: 'KARGO · YAKIT', x: -9, z: -7.5 } };
}

// ---------------- Avlu 2: maden yükleme ----------------
function oreYard(k, obs) {
  // Raylar ve traversler
  const rz = -2.5;
  for (let x = -16.5; x <= 6.5; x += 0.9) k.box(WOOD_D, x, 0, rz, 0.28, 0.1, 1.4);
  for (const o of [-0.45, 0.45]) k.box(STEEL, -5, 0.1, rz + o, 23.5, 0.1, 0.09);
  k.box(FRAME, -16.9, 0, rz, 0.3, 0.7, 1.4); // tampon
  // Maden arabaları
  const cart = (x, ore, seed) => {
    k.box(0x7a5236, x, 0.45, rz, 1.9, 0.85, 1.25);
    k.box(0x4f3524, x, 1.25, rz, 2.0, 0.1, 1.35);
    for (const wx of [-0.6, 0.6]) for (const o of [-0.45, 0.45]) k.cyl(TIRE, x + wx, 0.33, rz + o, 0.28, 0.14, 8, Math.PI / 2, 0, 0);
    for (let i = 0; i < 5; i++) k.rock(ore, x - 0.6 + i * 0.3, 1.35 + rnd(seed + i) * 0.15, rz - 0.25 + rnd(seed + i + 9) * 0.5, 0.32, 0.25, 0.3, seed + i);
    obs(x, rz, 1.1, 1.5, 'maden arabasına');
  };
  cart(-7, COPPER, 11); cart(-2.6, STONE, 23);
  // Cevher kutuları (açık üstlü), önlerinde renkli plaka
  const bins = [[-14, STONE], [-10.6, COPPER], [-7.2, IRON], [-3.8, CRYSTAL]];
  bins.forEach(([x, ore], i) => {
    const z = 5.5;
    k.box(WOOD_D, x, 0, z, 3.0, 0.2, 2.4);
    k.box(WOOD, x, 0, z - 1.15, 3.0, 1.1, 0.14); k.box(WOOD, x, 0, z + 1.15, 3.0, 1.1, 0.14);
    k.box(WOOD, x - 1.45, 0, z, 0.14, 1.1, 2.4); k.box(WOOD, x + 1.45, 0, z, 0.14, 1.1, 2.4);
    for (const [cx, cz] of [[-1.45, -1.15], [1.45, -1.15], [-1.45, 1.15], [1.45, 1.15]]) k.box(WOOD_D, x + cx, 0, z + cz, 0.2, 1.2, 0.2);
    k.box(ore, x, 0.45, z - 1.24, 0.8, 0.28, 0.04); // plaka
    for (let j = 0; j < 7; j++) {
      const px = x - 1.0 + rnd(i * 10 + j) * 2.0, pz = z - 0.8 + rnd(i * 10 + j + 4) * 1.6;
      if (ore === CRYSTAL) k.add(SHARD, CRYSTAL, px, 1.0, pz, 0.22, 0.55 + rnd(j) * 0.3, 0.22, rnd(j + 2) * 0.6 - 0.3, j, rnd(j + 3) * 0.6 - 0.3, 'glow');
      else k.rock(ore, px, 0.95 + rnd(j + i) * 0.15, pz, 0.42, 0.32, 0.38, i * 7 + j);
    }
    if (ore === CRYSTAL) k.box(0x6a6863, x, 0.2, z, 2.7, 0.55, 2.1); // kristaller taş yatağında
    obs(x, z, 1.7, 1.2, 'cevher kutusuna');
  });
  // Kazma (kutuya yaslı) ve el arabası
  k.boxC(WOOD, -12.3, 0.62, 4.05, 0.07, 1.3, 0.07, -0.35, 0, 0);
  k.boxC(STEEL, -12.3, 1.2, 3.85, 0.9, 0.09, 0.12, -0.35, 0, 0.15);
  const bx = -0.6, bz = 3.6;
  k.boxC(0x5c6b72, bx, 0.62, bz, 1.0, 0.35, 0.75, 0, 0.5, 0.12);
  k.cyl(TIRE, bx + 0.55, 0.22, bz - 0.3, 0.22, 0.1, 8, Math.PI / 2, 0.5, 0);
  for (const o of [-0.25, 0.25]) k.boxC(WOOD_D, bx - 0.55 - 0.15, 0.5, bz + o + 0.35, 1.0, 0.05, 0.05, 0, 0.5, 0.25);
  for (let i = 0; i < 3; i++) k.rock(COPPER, bx - 0.15 + i * 0.25, 0.86, bz + 0.05, 0.22, 0.16, 0.2, 40 + i);
  // Vinç: kule, kol, karşı ağırlık, halat ve asılı yük
  const cx = 4, cz = 6.5;
  k.box(FRAME, cx, 0, cz, 2.2, 0.9, 2.2);
  k.box(ACCENT, cx, 0.9, cz, 0.6, 7.3, 0.6);
  for (let y = 1.6; y < 7.8; y += 1.2) k.boxC(0x8a4f22, cx, y, cz, 0.7, 0.1, 0.7);
  k.box(0x2b3238, cx - 0.2, 8.2, cz, 1.2, 1.0, 1.1);                 // kabin
  k.box(0x6fb6c8, cx + 0.41, 8.5, cz, 0.04, 0.5, 0.8);               // kabin camı
  k.box(ACCENT, cx + 1.35, 9.2, cz, 9.5, 0.4, 0.45);                 // kol (karşı ağırlığa kadar)
  k.box(0x8a8781, cx - 2.7, 8.45, cz, 1.3, 1.0, 1.0);                // karşı ağırlık (kolun altında asılı)
  const hx = cx + 5.6, hy = 3.0;
  k.boxC(0x2a2a2a, hx, (9.2 + hy) / 2, cz, 0.05, 9.2 - hy, 0.05);    // halat
  k.box(FRAME, hx, hy - 0.3, cz, 0.3, 0.3, 0.3);                     // kanca
  k.box(WOOD_D, hx, hy - 1.0, cz, 1.6, 0.15, 1.6);                   // palet
  for (let i = 0; i < 4; i++) k.rock(IRON, hx - 0.4 + (i % 2) * 0.8, hy - 0.65, cz - 0.35 + (i >> 1) * 0.7, 0.45, 0.35, 0.4, 60 + i);
  obs(cx, cz, 1.5, 9.5, 'vince');
  // Büyük kristal kümesi (parlar) ve cevher yığınları
  const kx = 13, kz = 4.5;
  k.rock(0x6a6863, kx, 0.4, kz, 1.9, 0.9, 1.6, 70);
  const shards = [[0, 0, 2.6, 0], [0.7, 0.3, 1.9, 0.35], [-0.6, 0.4, 1.7, -0.4], [0.2, -0.7, 1.5, 0.3], [-0.4, -0.5, 1.2, -0.25], [0.9, -0.4, 1.1, 0.55], [-0.95, 0.1, 1.0, -0.6]];
  for (const [ox, oz, h, t] of shards) k.add(SHARD, CRYSTAL, kx + ox, 0.7 + h * 0.5, kz + oz, 0.38 + h * 0.06, h * 0.75, 0.38 + h * 0.06, oz * 0.5, ox * 2, t, 'glow');
  obs(kx, kz, 2.0, 3, 'kristale');
  const heap = (x, z, c, n, s, seed) => {
    for (let i = 0; i < n; i++) {
      const a = i * 2.4, rr = (i / n) * s;
      k.rock(c, x + Math.cos(a) * rr, s * 0.55 * (1 - (i / n) * 0.7), z + Math.sin(a) * rr, s * 0.5, s * 0.4, s * 0.45, seed + i);
    }
  };
  heap(15.5, -5.5, STONE, 9, 1.6, 80); heap(11.2, -6.5, COPPER, 7, 1.2, 90);
  obs(15.5, -5.5, 2.0, 1.4, 'cevher yığınına'); obs(11.2, -6.5, 1.5, 1.1, 'cevher yığınına');
  // Çalılar, tabela
  bush(k, -18.5, 9.2, 0.9, 3); bush(k, 18.4, 9.6, 1.0, 6); bush(k, -18.2, -8.2, 0.85, 8);
  k.rock(STONE, 18.0, 0.2, -1.5, 0.6, 0.4, 0.55, 9);
  signPost(k, -11, -7.5);
  obs(-11, -7.5, 1.9, 2, 'tabelaya');
  return { lamp: new THREE.Vector3(kx, 2.6, kz), light: 0x6fe6ff, sign: { text: 'MADEN YÜKLEME', x: -11, z: -7.5 } };
}

/**
 * İki avluyu kurar. frames: avlu merkezlerindeki yerel çerçeveler (airfield.js frameAt), obstacle(p, r, top, label).
 * signTex(text): tabela dokusu. lampMat: lamba ampulü malzemesi.
 */
export function buildYards(frames, obstacle, signTex, lampMat) {
  const lights = [];
  const mats = {
    solid: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.82, metalness: 0.06 }),
    glow: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.25, metalness: 0.1, emissive: 0x2fb9cc, emissiveIntensity: 0.85 }),
    bulb: lampMat,
  };
  const out = new THREE.Group();
  [cargoYard, oreYard].forEach((fn, i) => {
    const f = frames[i];
    if (!f) return;
    const k = new Kit();
    const obs = (x, z, r, top, label) => obstacle(f.at(x, 0, z), r, top, label);
    const info = fn(k, obs);
    const g = k.build(mats);
    g.position.copy(f.pos); g.quaternion.copy(f.q);
    // tabela yazısı (apron tarafına bakar)
    const s = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 0.8), new THREE.MeshStandardMaterial({ map: signTex(info.sign.text), roughness: 0.6 }));
    s.position.set(info.sign.x, 2.025, info.sign.z - 0.06);
    s.rotation.y = Math.PI;
    g.add(s);
    const L = new THREE.PointLight(info.light, i === 0 ? 35 : 40, i === 0 ? 20 : 18, 1.3);
    L.position.copy(info.lamp);
    L.userData.base = L.intensity; // gece ışığı: airfield.setNight parlaklığı ayarlar
    g.add(L);
    lights.push(L);
    out.add(g);
  });
  out.userData.lights = lights;
  return out;
}
