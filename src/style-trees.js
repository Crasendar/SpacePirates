import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from './noise.js';

// Araçların tasarım dilinde çevre modelleri (docs/STYLE_GUIDE.md): düşük kenarlı ilkel şekiller, doku yok,
// köşe rengi, düz yüzeyli gölgeleme, tıknaz ve okunur oranlar. Tabanı y = 0; InstancedMesh ile kullanılır.

export const STYLE = {
  trunk: 0x5b4636, pine: 0x56784a, leaf: 0x7d9c55, leafDark: 0x6a8a48, autumn: 0xdf8a3e,
  rockL: 0xa3a39c, rock: 0x7d7f80, rockD: 0x55585c,
  copper: 0xdf6a2e, crystal: 0x5fa8c8, iron: 0x3b3f46, fleck: 0xc9b9a0,
};

const _c = new THREE.Color(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3();

/** Her üçgene tek renk verir: renk(hex, yüz normali, yüz merkezi) → THREE.Color. Doku yok, ton farkı küçük. */
export function faceColored(geo, colorOf) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) {
    _a.fromBufferAttribute(p, i); _b.fromBufferAttribute(p, i + 1); _d.fromBufferAttribute(p, i + 2);
    _n.subVectors(_b, _a).cross(_d.clone().sub(_a)).normalize();
    const cen = _a.clone().add(_b).add(_d).divideScalar(3);
    colorOf(_c, _n, cen, i / 3);
    for (let k = 0; k < 3; k++) _c.toArray(col, (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
/** Tek renk + üst yüzler biraz açık, alt yüzler biraz koyu (araç plakaları gibi ayrışsın) */
const shaded = (hex, rand, up = 0.04, down = -0.04, jitter = 0.03) => (c, n) => {
  c.setHex(hex).offsetHSL(0, 0, (n.y > 0.45 ? up : n.y < -0.3 ? down : 0) + (rand() - 0.5) * jitter);
};
const done = (parts) => { const g = mergeGeometries(parts); g.computeVertexNormals(); g.computeBoundingSphere(); return g; };

/** Çam: 6 kenarlı kalın gövde + 3–4 katman 7 kenarlı koni (katmanlar hafif kaydırılmış, el yapımı his). */
export function pineGeo(seed, { height = 10, tiers = 3, radius = 2.6 } = {}) {
  const rand = mulberry32(seed);
  const parts = [];
  const trunkH = height * 0.26;
  parts.push(faceColored(new THREE.CylinderGeometry(radius * 0.12, radius * 0.17, trunkH, 6).translate(0, trunkH / 2, 0), shaded(STYLE.trunk, rand)));
  let y = trunkH * 0.75;
  const crownH = height - y;
  for (let k = 0; k < tiers; k++) {
    const t = k / tiers;
    const r = radius * (1 - t * 0.55) * (0.92 + rand() * 0.16);
    const h = crownH / tiers * (1.55 - t * 0.2);
    const cone = new THREE.ConeGeometry(r, h, 7, 1);
    cone.rotateY(rand() * Math.PI);
    cone.translate((rand() - 0.5) * 0.15 * radius, y + h / 2, (rand() - 0.5) * 0.15 * radius);
    parts.push(faceColored(cone, shaded(STYLE.pine, rand, 0.045, -0.05)));
    y += h * 0.55;
  }
  return done(parts);
}

/** Yuvarlak taçlı ağaç: 6 kenarlı gövde + 3 adet basık ikosahedron kümesi. */
export function roundTreeGeo(seed, { height = 8, autumn = false } = {}) {
  const rand = mulberry32(seed);
  const parts = [];
  const trunkH = height * 0.42;
  parts.push(faceColored(new THREE.CylinderGeometry(0.2, 0.32, trunkH, 6).translate(0, trunkH / 2, 0), shaded(STYLE.trunk, rand)));
  const hex = autumn ? STYLE.autumn : rand() < 0.5 ? STYLE.leaf : STYLE.leafDark;
  const R = height * 0.24;
  const blobs = [[0, height * 0.72, 0, R], [R * 0.6, height * 0.6, R * 0.2, R * 0.7], [-R * 0.5, height * 0.62, -R * 0.4, R * 0.72], [R * 0.1, height * 0.86, -R * 0.15, R * 0.6]];
  for (const [x, y, z, r] of blobs) {
    const g = new THREE.IcosahedronGeometry(r * (0.9 + rand() * 0.2), 0).scale(1, 0.85, 1);
    g.rotateY(rand() * 6).translate(x, y, z);
    parts.push(faceColored(g, shaded(hex, rand, 0.05, -0.05)));
  }
  return done(parts);
}

/** Çalı: 2–3 basık ikosahedron. */
export function bushGeoStyle(seed) {
  const rand = mulberry32(seed);
  const parts = [];
  const n = 2 + Math.floor(rand() * 2);
  for (let k = 0; k < n; k++) {
    const r = 0.55 + rand() * 0.35;
    const g = new THREE.IcosahedronGeometry(r, 0).scale(1.2, 0.72, 1.1);
    g.rotateY(rand() * 6).translate((rand() - 0.5) * 0.9, r * 0.45, (rand() - 0.5) * 0.9);
    parts.push(faceColored(g, shaded(rand() < 0.5 ? STYLE.leaf : STYLE.leafDark, rand, 0.04, -0.06)));
  }
  return done(parts);
}

/** Kaya: köşeleri kaydırılmış ikosahedron (0 alt bölme), basık; üst yüzler açık "taç", altlar koyu. Taban y ≈ 0. */
export function rockGeoStyle(seed, r = 1, flat = 0.7, detail = 0) {
  const rand = mulberry32(seed);
  const g = new THREE.IcosahedronGeometry(r, detail);
  const p = g.attributes.position, key = new Map();
  for (let i = 0; i < p.count; i++) { // aynı köşe aynı kaydırmayı alır (çatlak olmaz)
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!key.has(k)) key.set(k, [(rand() - 0.5) * r * 0.42, (rand() - 0.5) * r * 0.32, (rand() - 0.5) * r * 0.42]);
    const o = key.get(k);
    p.setXYZ(i, p.getX(i) + o[0], (p.getY(i) + o[1]) * flat + r * flat * 0.55, p.getZ(i) + o[2]);
  }
  const out = faceColored(g, (c, n) => {
    c.setHex(n.y > 0.72 ? STYLE.rockL : n.y < -0.2 ? STYLE.rockD : STYLE.rock).offsetHSL(0, 0, (rand() - 0.5) * 0.05);
  });
  out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}
