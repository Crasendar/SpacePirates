import * as THREE from 'three';
import { mulberry32, smoothstep } from './noise.js';
import { merge, rockGeometry } from './geo-utils.js';
import { applyWind } from './wind.js';
import { pineGeo, roundTreeGeo, bushGeoStyle, rockGeoStyle } from './style-trees.js';
import { SURF } from './textures.js';
import { LeafBuilder, withLeaves, addLeafTwin } from './foliage.js';

// Görsel prototip: doğma noktasının yanında küçük, katmanlı bir orman alanı.
// Düşük poligonlu ama silüeti özenli modeller. Yüzeyler elle boyanmış dokularla (textures.js) kaplanır;
// rastgele renk/gürültü yok: renkler dokudan ve sanat yönetimi gereği seçilmiş tonlardan gelir.
// Katmanlar: ağaçlar (çam, ladin, huş, kuru ağaç) > çalı ve eğrelti > çiçek, mantar, kütük, kaya, çakıl.

const _c = new THREE.Color();
const _n = new THREE.Vector3();
const NONE = -1; // dokusuz (yalnızca renk): küçük çiçekler, mantarlar
const _base = new THREE.Color();
// Yüzey türü → araç dilinde düz renk (eskiden doku katmanıydı)
const SURF_COLOR = { [SURF.bark]: 0x5b4636, [SURF.birch]: 0xe9e3d3, [SURF.leaves]: 0x7d9c55, [SURF.moss]: 0x627f4a, [SURF.rock]: 0x7d7f80, [SURF.wood]: 0xa98a64, [SURF.needles]: 0x56784a };
const PAL = {
  flowers: [0xe8e2d0, 0xd9c45a, 0xa58cc9, 0xc96a5a], capRed: 0x9c3b2a, capBrown: 0x7a5a3a, stem: 0xd8ccb4,
};

/**
 * Geometriyi yüz başına boyar ve doku katmanını yazar.
 * fn(color, cx, cy, cz, normal) -> surf (doku katmanı) döndürür; color dokuyu tonlar (beyaz = doku olduğu gibi).
 */
function paint(geo, fn) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const surf = new Float32Array(p.count);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    _n.crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
    const s = fn(_c.setRGB(1, 1, 1), (a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3, _n);
    // Doku yok (STYLE_GUIDE): yüzey türü düz bir temel renge çevrilir, fn'in verdiği ton onunla çarpılır
    if (s !== NONE && SURF_COLOR[s] !== undefined) _c.multiply(_base.setHex(SURF_COLOR[s]));
    for (let k = 0; k < 3; k++) {
      col.set([_c.r, _c.g, _c.b], (i + k) * 3);
      surf[i + k] = s;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('surf', new THREE.BufferAttribute(surf, 1));
  return g;
}

/** Aynı konumdaki köşeleri aynı miktarda oynatan düzensizleştirme (çatlak oluşmaz). */
function warp(geo, seed, fn) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const rand = mulberry32(seed);
  const p = g.attributes.position;
  const memo = new Map();
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let o = memo.get(key);
    if (!o) memo.set(key, (o = fn(v.clone(), rand)));
    p.setXYZ(i, o.x, o.y, o.z);
  }
  return g;
}

function trunkGeo(seed, h, r0, r1, surf, tint = 0xffffff, segs = 7) {
  const rand = mulberry32(seed);
  const bendX = (rand() - 0.5) * 0.25, bendZ = (rand() - 0.5) * 0.25;
  const g = new THREE.CylinderGeometry(r1, r0, h, segs, 4);
  g.translate(0, h / 2, 0);
  const w = warp(g, seed, (v, r) => {
    const t = v.y / h;
    v.x += bendX * t * t + (r() - 0.5) * 0.04;
    v.z += bendZ * t * t + (r() - 0.5) * 0.04;
    return v;
  });
  return paint(w, (c) => { c.set(tint); return surf; });
}

/** Çam / ladin: gövde + katman katman sarkan dal kartları (iğne yaprak dokulu), tepede sivri uç. */
export function conifer(seed, { height, tiers, radius, tintLow, tintHigh, slim = 1 }) {
  const rand = mulberry32(seed);
  const trunk = merge([trunkGeo(seed + 1, height * 0.7, 0.26 * slim + 0.04, 0.07, SURF.bark)]);
  const low = new THREE.Color(tintLow), high = new THREE.Color(tintHigh);
  const lb = new LeafBuilder();
  let topY = 0;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const r = radius * (1 - t * 0.82) * slim * (0.9 + rand() * 0.2);
    const h = height * 0.24 * (1 - t * 0.45);
    const yc = height * 0.2 + t * height * 0.72;
    lb.conifer(yc, r, h, low.clone().lerp(high, t), rand, rand() * Math.PI * 2);
    topY = yc + h * 0.4;
  }
  lb.spire(topY - 0.3, height * 0.13, radius * 0.22 * slim, high, rand() * Math.PI);
  return withLeaves(trunk, lb.build(), 'needle');
}

/** Huş: beyaz, koyu izli gövde; birkaç dal; uçlarında kabarık yaprak kümeleri. */
export function birch(seed) {
  const rand = mulberry32(seed);
  const h = 6.5;
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.1, 0.19, h, 7, 6);
  trunk.translate(0, h / 2, 0);
  parts.push(paint(warp(trunk, seed, (v, r) => { v.x += Math.sin(v.y * 0.8) * 0.08 + (r() - 0.5) * 0.03; return v; }), () => SURF.birch));
  const tints = [0xffffff, 0xe8eed8, 0xf6f0d6];
  const lb = new LeafBuilder();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rand() * 0.6;
    const y = 3.4 + rand() * 2.4;
    const len = 1.1 + rand() * 0.9;
    const br = new THREE.CylinderGeometry(0.03, 0.06, len, 4);
    br.translate(0, len / 2, 0);
    br.rotateZ(0.9 + rand() * 0.3);
    br.rotateY(a);
    br.translate(0, y, 0);
    parts.push(paint(br, () => SURF.birch));
    const tip = new THREE.Vector3(Math.cos(a) * len * 0.6, y + len * 0.5, -Math.sin(a) * len * 0.6);
    const rr = 1.3 + rand() * 0.6;
    lb.blob(tip, rr, rr * 0.78, Math.round(22 * rr * rr), tints[i % 3], rand);
  }
  lb.blob(new THREE.Vector3(0, h + 0.1, 0), 1.7, 1.25, 60, 0xffffff, rand);
  return withLeaves(merge(parts), lb.build(), 'broad');
}

function deadTree(seed) {
  const rand = mulberry32(seed);
  const grey = 0xb8ada0;
  const parts = [trunkGeo(seed, 5.5, 0.24, 0.05, SURF.bark, grey, 6)];
  for (let i = 0; i < 4; i++) {
    const len = 0.8 + rand() * 1.2;
    const br = new THREE.CylinderGeometry(0.02, 0.07, len, 4);
    br.translate(0, len / 2, 0);
    br.rotateZ(0.6 + rand() * 0.6);
    br.rotateY(rand() * Math.PI * 2);
    br.translate(0, 2.2 + rand() * 2.8, 0);
    parts.push(paint(br, (c) => { c.set(grey); return SURF.bark; }));
  }
  return merge(parts);
}

/** Devrik kütük: kesik uçlar odun halkalı, üst yüzü yer yer yosunlu. */
function logGeo(seed, len) {
  const g = new THREE.CylinderGeometry(0.32, 0.38, len, 8, 3);
  const w = warp(g, seed, (v, r) => { const s = 0.9 + r() * 0.15; v.x *= s; v.z *= s; return v; });
  w.rotateZ(Math.PI / 2);
  w.translate(0, 0.3, 0);
  return merge([paint(w, (c, x, y, z, n) => (Math.abs(n.x) > 0.9 ? SURF.wood : n.y > 0.75 ? SURF.moss : SURF.bark))]);
}

function stumpGeo(seed) {
  const g = new THREE.CylinderGeometry(0.36, 0.46, 0.6, 8, 2);
  g.translate(0, 0.3, 0);
  const w = warp(g, seed, (v, r) => { if (v.y > 0.55) v.y += (r() - 0.5) * 0.12; return v; });
  return merge([paint(w, (c, x, y, z, n) => (n.y > 0.8 ? SURF.wood : SURF.bark))]);
}

/** Eğrelti: dışa ve aşağı kıvrılan yapraklar (iki yüzlü). Kökten uca açılan ton. */
function fernGeo(seed) {
  const rand = mulberry32(seed);
  const pos = [];
  const fronds = 7;
  const seg = 5;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rand() * 0.4;
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const perp = new THREE.Vector3(-dir.z, 0, dir.x);
    const L = 0.8 + rand() * 0.5;
    const pt = (s, side) => {
      const w = 0.17 * Math.sin(Math.PI * Math.min(1, s * 1.1)) * (1 - s * 0.4);
      return dir.clone().multiplyScalar(s * L)
        .add(new THREE.Vector3(0, Math.sin(s * Math.PI * 0.75) * 0.5 * L - s * s * 0.25, 0))
        .addScaledVector(perp, side * w);
    };
    for (let i = 0; i < seg; i++) {
      const s0 = i / seg, s1 = (i + 1) / seg;
      const a0 = pt(s0, -1), b0 = pt(s0, 1), a1 = pt(s1, -1), b1 = pt(s1, 1);
      for (const tri of [[a0, b0, b1], [a0, b1, a1]]) {
        pos.push(...tri[0].toArray(), ...tri[1].toArray(), ...tri[2].toArray());
        pos.push(...tri[0].toArray(), ...tri[2].toArray(), ...tri[1].toArray()); // arka yüz
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return merge([paint(g, (c, x, y) => { c.setScalar(0.7 + Math.min(1, y / 0.45) * 0.4); return SURF.leaves; })]);
}

export function bushGeo(seed) {
  const rand = mulberry32(seed);
  const sticks = [];
  const lb = new LeafBuilder();
  for (let i = 0; i < 3; i++) {
    const rr = 0.6 + rand() * 0.35;
    const c = new THREE.Vector3((rand() - 0.5) * 0.9, 0.42 + rand() * 0.2, (rand() - 0.5) * 0.9);
    lb.blob(c, rr * 1.1, rr * 0.78, Math.round(18 * rr * rr + 6), i % 2 ? 0xd8dcc8 : 0xf2f2e6, rand);
    const st = new THREE.CylinderGeometry(0.02, 0.04, c.y + 0.1, 4);
    st.translate(c.x * 0.5, (c.y + 0.1) / 2, c.z * 0.5);
    sticks.push(paint(st, () => SURF.bark));
  }
  return withLeaves(merge(sticks), lb.build(), 'broad');
}

/** Çiçek kümesi: ince saplar, küçük başlar (dokusuz, düz renk). */
function flowerGeo(seed, hex) {
  const rand = mulberry32(seed);
  const parts = [];
  for (let i = 0; i < 7; i++) {
    const x = (rand() - 0.5) * 0.7, z = (rand() - 0.5) * 0.7, h = 0.2 + rand() * 0.18;
    const st = new THREE.CylinderGeometry(0.008, 0.012, h, 3);
    st.translate(x, h / 2, z);
    parts.push(paint(st, (c) => { c.set(0x5d7d34); return NONE; }));
    const head = new THREE.IcosahedronGeometry(0.045 + rand() * 0.02, 0);
    head.scale(1, 0.6, 1);
    head.translate(x, h, z);
    parts.push(paint(head, (c) => { c.set(hex); return NONE; }));
  }
  return merge(parts);
}

function mushroomGeo(seed, capHex) {
  const rand = mulberry32(seed);
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const s = 0.7 + rand() * 0.6, x = (rand() - 0.5) * 0.35, z = (rand() - 0.5) * 0.35;
    const st = new THREE.CylinderGeometry(0.03 * s, 0.04 * s, 0.16 * s, 5);
    st.translate(x, 0.08 * s, z);
    parts.push(paint(st, (c) => { c.set(PAL.stem); return NONE; }));
    const cap = new THREE.SphereGeometry(0.09 * s, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2);
    cap.scale(1, 0.6, 1);
    cap.translate(x, 0.15 * s, z);
    parts.push(paint(cap, (c) => { c.set(capHex); return NONE; }));
  }
  return merge(parts);
}

/** Yosunlu kaya: üste bakan yüzler yosun dokulu, keskin sınırla. */
function mossRockGeo(seed) {
  return merge([paint(rockGeometry(seed, 0xffffff), (c, x, y, z, n) => (n.y > 0.5 ? SURF.moss : SURF.rock))]);
}

function pebbleGeo(seed) {
  const rand = mulberry32(seed);
  const parts = [];
  for (let i = 0; i < 4; i++) {
    const p = new THREE.DodecahedronGeometry(0.1 + rand() * 0.12, 0);
    p.scale(1, 0.55, 1);
    p.translate((rand() - 0.5) * 0.8, 0.03, (rand() - 0.5) * 0.8);
    parts.push(paint(p, () => SURF.rock));
  }
  return merge(parts);
}

// ---------------- Yerleşim ----------------

export function buildForestPatch(planet, scene, seed, models = {}) {
  const zone = planet.forestZone;
  if (!zone) return;
  const rand = mulberry32(seed);
  const R = planet.radius;
  const C = zone.center, T1 = zone.t1, T2 = zone.t2, ZR = zone.radius;

  const solid = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92 });
  const foliage = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 });
  applyWind(foliage, { amp: 0.1, height: 7 });
  const under = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, side: THREE.DoubleSide });
  applyWind(under, { amp: 0.06, height: 0.6 });

  // Her tür için birkaç farklı model (aynı türde bile silüet değişsin). Tonlar: alt (gölgede) -> üst (ışıkta)
  const kinds = {
    pine: { geos: [0, 1, 2].map((i) => pineGeo(seed + i, { height: 10, tiers: 3, radius: 2.6 })), mat: foliage, items: [] },
    spruce: { geos: [0, 1].map((i) => pineGeo(seed + 10 + i, { height: 12, tiers: 4, radius: 2 })), mat: foliage, items: [] },
    birch: { geos: [0, 1, 2].map((i) => roundTreeGeo(seed + 20 + i, { height: 8.5, autumn: i === 2 })), mat: foliage, items: [] },
    dead: { geos: [deadTree(seed + 30)], mat: solid, items: [] },
    bush: { geos: [0, 1, 2].map((i) => bushGeoStyle(seed + 40 + i)), mat: foliage, items: [] },
    fern: { geos: [0, 1].map((i) => fernGeo(seed + 50 + i)), mat: under, items: [] },
    flower: { geos: PAL.flowers.map((hex, i) => flowerGeo(seed + 60 + i, hex)), mat: under, items: [] },
    mushroom: { geos: [mushroomGeo(seed + 70, PAL.capRed), mushroomGeo(seed + 71, PAL.capBrown)], mat: solid, items: [] },
    log: { geos: [logGeo(seed + 80, 4.5), logGeo(seed + 81, 3.2)], mat: solid, items: [] },
    stump: { geos: [stumpGeo(seed + 90)], mat: solid, items: [] },
    mossRock: { geos: [0, 1, 2].map((i) => rockGeoStyle(seed + 100 + i, 1.1, 0.65)), mat: solid, items: [] },
    pebble: { geos: [pebbleGeo(seed + 110)], mat: solid, items: [] },
  };
  // Dosyadan yüklenen ağaç/çalı modelleri (assets/environment) varsa onlar kullanılır
  const useModels = (kind, list) => {
    if (!list || !list.length) return;
    kinds[kind].geos = list.map((m) => m.geo);
    kinds[kind].mats = list.map((m) => m.mat);
  };
  if (models.pine && models.pine.length > 1) {
    const h = Math.ceil(models.pine.length / 2);
    useModels('pine', models.pine.slice(0, h));
    useModels('spruce', models.pine.slice(h));
  } else useModels('pine', models.pine);
  useModels('birch', models.broadleaf);
  useModels('bush', models.bush);

  const local = (x, z) => C.clone().multiplyScalar(R).addScaledVector(T1, x).addScaledVector(T2, z).normalize();
  const n = new THREE.Vector3();
  const sample = (x, z) => {
    const d = local(x, z);
    const r = planet.surfaceRadius(d.x, d.y, d.z, n);
    return { d, r, slope: n.dot(d), h: r - planet.seaLevel };
  };
  const ok = (s) => s.h > 1.2 && s.slope > 0.8 && !planet.onRunway(s.d.x, s.d.y, s.d.z, 3);
  const edge = (x, z) => smoothstep(ZR, ZR * 0.72, Math.hypot(x, z)); // kenara doğru seyrekleşir
  const add = (kind, x, z, scale, extra = {}) => {
    const s = sample(x, z);
    if (!ok(s)) return null;
    const it = { d: s.d, r: s.r, scale, yaw: rand() * Math.PI * 2, model: Math.floor(rand() * kinds[kind].geos.length), ...extra };
    kinds[kind].items.push(it);
    return it;
  };
  const randIn = (rad) => { const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * rad; return [Math.cos(a) * r, Math.sin(a) * r]; };

  // 1) Ağaçlar (aralarında en az ~3.8 m)
  const trees = [];
  for (let i = 0; i < 1500 && trees.length < 85; i++) {
    const [x, z] = randIn(ZR);
    if (rand() > edge(x, z)) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3.8)) continue;
    const roll = rand();
    const kind = roll < 0.38 ? 'pine' : roll < 0.58 ? 'spruce' : roll < 0.9 ? 'birch' : 'dead';
    const scale = 0.75 + rand() * 0.55;
    if (add(kind, x, z, scale)) trees.push({ x, z, kind, scale });
  }
  // 2) Çalı ve eğrelti: çoğu ağaçların çevresinde
  for (let i = 0; i < 320; i++) {
    let x, z;
    if (rand() < 0.7 && trees.length) {
      const t = trees[Math.floor(rand() * trees.length)];
      const a = rand() * Math.PI * 2, rr = 1.2 + rand() * 3.5;
      x = t.x + Math.cos(a) * rr; z = t.z + Math.sin(a) * rr;
    } else [x, z] = randIn(ZR);
    if (rand() > edge(x, z)) continue;
    add(rand() < 0.75 ? 'fern' : 'bush', x, z, 0.7 + rand() * 0.7);
  }
  // 3) Açıklıklarda çiçek kümeleri
  for (let i = 0; i < 160 && kinds.flower.items.length < 55; i++) {
    const [x, z] = randIn(ZR);
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.8)) continue;
    add('flower', x, z, 0.9 + rand() * 0.5);
  }
  // 4) Kütükler, kesik kütükler, yosunlu kayalar, mantarlar, çakıllar
  for (let i = 0; i < 8; i++) { const [x, z] = randIn(ZR * 0.85); add('log', x, z, 0.85 + rand() * 0.35); }
  for (let i = 0; i < 10; i++) { const [x, z] = randIn(ZR * 0.85); add('stump', x, z, 0.8 + rand() * 0.5); }
  for (let i = 0; i < 26; i++) { const [x, z] = randIn(ZR * 0.95); add('mossRock', x, z, 0.35 + rand() ** 2 * 1.3); }
  for (let i = 0; i < 60; i++) {
    const base = trees[Math.floor(rand() * trees.length)];
    let x, z;
    if (base && rand() < 0.6) { const a = rand() * Math.PI * 2; x = base.x + Math.cos(a) * (0.6 + rand()); z = base.z + Math.sin(a) * (0.6 + rand()); }
    else [x, z] = randIn(ZR * 0.9);
    add('mushroom', x, z, 0.8 + rand() * 0.6);
  }
  for (let i = 0; i < 70; i++) { const [x, z] = randIn(ZR); add('pebble', x, z, 0.7 + rand() * 0.8); }

  // ---- Örnekleri oluştur, engelleri ekle ----
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), qy = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  for (const [name, kind] of Object.entries(kinds)) {
    kind.geos.forEach((geo, gi) => {
      const items = kind.items.filter((it) => it.model === gi);
      if (!items.length) return;
      const mesh = new THREE.InstancedMesh(geo, kind.mats ? kind.mats[gi] : kind.mat, items.length);
      mesh.castShadow = !['fern', 'flower', 'pebble', 'mushroom'].includes(name);
      // Yapraklar (ağaç, çalı, eğrelti) kendi gölgelerini almaz; kaya, kütük gibi katı nesneler alır
      mesh.receiveShadow = kind.mat === solid;
      items.forEach((it, i) => {
        q.setFromUnitVectors(Y, it.d).multiply(qy.setFromAxisAngle(Y, it.yaw));
        sc.setScalar(it.scale);
        p.copy(it.d).multiplyScalar(it.r - 0.05 * it.scale);
        m.compose(p, q, sc);
        mesh.setMatrixAt(i, m);
        // Yalnızca hafif parlaklık farkı (aynı türün ağaçları kopya gibi durmasın); ton/renk sapması yok
        mesh.setColorAt(i, col.setScalar(0.92 + rand() * 0.14));
        // Çarpışma: ağaç gövdesi, kütük/kaya üstüne çıkılabilir
        if (name === 'pine' || name === 'spruce' || name === 'birch' || name === 'dead') planet.addObstacle(p, 0.28 * it.scale);
        else if (name === 'stump') { const o = planet.addObstacle(p, 0.45 * it.scale); o.top = 0.6 * it.scale; o.step = 'wood'; }
        else if (name === 'mossRock' && it.scale > 0.6) { const o = planet.addObstacle(p, 0.9 * it.scale); o.top = 1.0 * it.scale; }
        else if (name === 'log') {
          const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
          for (const k of [-0.35, 0, 0.35]) {
            const lp = p.clone().addScaledVector(axis, k * 4.5 * it.scale);
            const o = planet.addObstacle(lp, 0.38 * it.scale);
            o.step = 'wood';
            o.top = 0.68 * it.scale;
          }
        }
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
      addLeafTwin(mesh, scene);
    });
  }
}
