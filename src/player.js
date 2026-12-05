import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeEngineFlame } from './engine-flame.js';
import { attachSkin } from './character-skin.js';
import { attachMotion } from './motion.js';

// Low poly karakter + küresel gezegen üzerinde hareket.
// "Yukarı" her zaman gezegen merkezinden dışarı doğrudur. Karakterin yerel
// eksen takımı (frame) yürüdükçe yüzey boyunca taşınır, böylece kamera ve
// yön tuşları gezegenin her yerinde doğal çalışır.

const GRAVITY = 22;
const JUMP_SPEED = 8.5;
// Jetpack (havada süzülme): havada Boşluk ile devreye girer, kendiliğinden olduğu yükseklikte asılı kalır.
const JET_CLIMB = 7;       // Boşluk: yükselme hızı (m/s)
const JET_SINK = 6;        // Ctrl: alçalma hızı (m/s)
const JET_SPEED = 12;      // yatay en yüksek hız (m/s); Shift ile 1.5 katı
const JET_LEAN = 0.38;     // hızlanırken gövdenin gidiş yönüne eğilmesi (rad)
const WALK_SPEED = 5;
const RUN_SPEED = 9;
const SWIM_SPEED = 3.2;
const CROUCH_SPEED = 2.5;
const CHARACTER_HEIGHT = 2;  // ayakta boy (birim = metre)
const HIP_Y = 0.9;           // modelin kendi ölçeğinde kalça yüksekliği
const CROUCH_HEIGHT = 1;     // eğilmişken boy (birim = metre)
const CROUCH_HIP = 1.2;      // eğilirken uyluk öne açısı (diz 2 katı kadar bükülür)
const THIGH = 0.43, SHIN = 0.37; // kalça->diz, diz->bilek (ayak bilekten aşağıda ve yere paralel)
// Eğilince kalçanın alçalma miktarı: ayak tabanı zeminde kalsın
const CROUCH_DROP = (THIGH + SHIN) * (1 - Math.cos(CROUCH_HIP));
const BODY_RADIUS = 0.35;
const STEP_HEIGHT = 0.35; // bu kadar alçak kaya kenarlarına zıplamadan çıkılır
const SWIM_DEPTH = 1.15; // yüzerken ayakların su yüzeyinin ne kadar altında olduğu
const SWIM_LIFT = 0.3;    // yüzme klibinde (yüzüstü) gövde su yüzeyine çıksın diye model yukarı kaydırılır

const Y = new THREE.Vector3(0, 1, 0);
const METAL_FLOOR = { step: 'metal' }; // ek zemin (platform) ayak sesi
const _v = new THREE.Vector3();
const _up = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _hor = new THREE.Vector3();
const _desired = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _delta = new THREE.Vector3();
const _q = new THREE.Quaternion();

const materials = new Map();
function mat(hex, rough = 0.85, flat = false) {
  const key = hex + ':' + rough + ':' + flat;
  if (!materials.has(key)) {
    // Yumuşak gölgeli, yüksek çözünürlüklü şekiller (stilize ama özenli karakter)
    materials.set(key, new THREE.MeshStandardMaterial({ color: hex, roughness: rough, flatShading: flat }));
  }
  return materials.get(key);
}

function part(geo, hex, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0, rough = 0.85) {
  const m = new THREE.Mesh(geo, mat(hex, rough));
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Geometrinin her köşesini fn ile yeniden şekillendirir (dijital "yontma"). Dikişsiz yumuşak normaller. */
function sculpt(geo, fn) {
  geo.deleteAttribute('uv');
  geo.deleteAttribute('normal');
  geo = mergeVertices(geo); // küre dikişindeki çift köşeler birleşsin: yumuşak gölgede çizgi kalmasın
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    fn(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}
const smoothGeo = (geo) => sculpt(geo, () => {});
const bump = (d, r) => Math.max(0, 1 - d / r); // merkezde 1, r uzaklıkta 0
const lerpTable = (table, t) => {
  for (let i = 1; i < table.length; i++) {
    if (t <= table[i][0]) {
      const [t0, a0, b0] = table[i - 1], [t1, a1, b1] = table[i];
      const k = (t - t0) / (t1 - t0);
      return [a0 + (a1 - a0) * k, b0 + (b1 - b0) * k];
    }
  }
  const last = table[table.length - 1];
  return [last[1], last[2]];
};
const sph = (r, w = 20, h = 14) => smoothGeo(new THREE.SphereGeometry(r, w, h));

/** Kafa: uzun yüz, çıkık kaş kemiği, belirgin burun, elmacık kemikleri, daralan çene. Ön yüz -Z. */
function headGeometry() {
  return sculpt(new THREE.SphereGeometry(1, 40, 30), (v) => {
    const { x, y, z } = v;
    const front = Math.max(0, -z);
    let nx = x * 0.74, ny = y * 1.14, nz = z * 0.88;
    if (y < -0.1) {
      const k = (-y - 0.1) / 0.9;
      nx *= 1 - k * 0.36;            // çene daralır
      if (z < 0) nz *= 1 + k * 0.12; // çene öne çıkar
    }
    if (z > 0) nz *= 1.08;                                                         // ense
    nz -= 0.13 * front * bump(Math.abs(y - 0.24), 0.16) * bump(Math.abs(x), 0.8);  // kaş kemiği
    nz += 0.09 * front * bump(Math.hypot(Math.abs(x) - 0.32, y - 0.06), 0.2);      // göz çukurları
    // Burun: köprü + yuvarlak uç + kanatlar
    const nose = bump(Math.abs(x), 0.16) * bump(Math.abs(y + 0.08), 0.3);
    nz -= 0.3 * front * nose * (0.6 + 0.4 * bump(Math.abs(y + 0.2), 0.14));
    nz -= 0.05 * front * bump(Math.hypot(Math.abs(x) - 0.12, y + 0.24), 0.08);
    nx *= 1 + 0.1 * front * bump(Math.abs(y + 0.04), 0.22);                        // elmacık
    nz -= 0.04 * front * bump(Math.abs(x), 0.3) * bump(Math.abs(y + 0.42), 0.1);   // alt dudak
    v.set(nx, ny, nz);
  });
}

/** Gövde (tunik): geniş omuzlar, göğüs, ince bel (V siluet). y: 0.86 → 1.60 */
function torsoGeometry() {
  const table = [
    [0, 0.175, 0.125], [0.15, 0.19, 0.132], [0.3, 0.175, 0.12], [0.55, 0.215, 0.14],
    [0.72, 0.25, 0.155], [0.85, 0.272, 0.14], [0.95, 0.17, 0.11], [1, 0.08, 0.07],
  ];
  return sculpt(new THREE.SphereGeometry(1, 36, 30), (v) => {
    const t = (v.y + 1) / 2;
    const [w, d] = lerpTable(table, t);
    let nz = v.z * d;
    if (v.z < 0) nz -= 0.03 * bump(Math.abs(t - 0.7), 0.12) * bump(Math.abs(Math.abs(v.x) - 0.45), 0.35); // göğüs
    if (v.z > 0) nz *= 0.9 - 0.04 * bump(Math.abs(v.x), 0.15); // sırt düz, omurga çukuru
    v.set(v.x * w, 0.86 + t * 0.74, nz);
  });
}

/** Ortası şişkin (kaslı) uzuv parçası. */
function muscle(rTop, rBottom, len, bulge, bulgeAt = 0) {
  return sculpt(new THREE.CylinderGeometry(rTop, rBottom, len, 20, 10), (v) => {
    const s = 1 + bulge * bump(Math.abs(v.y / (len / 2) - bulgeAt), 1);
    v.x *= s;
    v.z *= v.z < 0 ? s * 1.05 : s;
  });
}

function beardGeometry() {
  return sculpt(new THREE.SphereGeometry(1, 28, 24), (v) => {
    const t = (1 - v.y) / 2; // 0 üst -> 1 alt
    const x = v.x * (1 - t * 0.6);
    const y = v.y < 0 ? v.y * 1.9 : v.y;
    // Tutam dalgaları: alt kenar düzensiz
    const wave = v.y < -0.3 ? 0.06 * Math.sin(Math.atan2(v.x, -v.z) * 7) * (-v.y - 0.3) : 0;
    const z = v.z * (v.z < 0 ? 0.6 * (1 - t * 0.3) : 0.35);
    v.set(x, y + wave, z);
  });
}

/** Yuvarlatılmış kutu (köşeler yumuşak). */
function roundBox(w, h, d, seg = 6) {
  return sculpt(new THREE.BoxGeometry(w, h, d, seg, seg, seg), (v) => {
    const r = Math.hypot(v.x / (w / 2), v.y / (h / 2), v.z / (d / 2));
    if (r > 1) v.multiplyScalar(1 / Math.pow(r, 0.22));
  });
}

/** El: avuç, kavrayan parmak bloğu, başparmak. Avuç -Y yönüne uzanır. */
function makeHand(side, C) {
  const g = new THREE.Group();
  const palm = sculpt(new THREE.SphereGeometry(1, 18, 14), (v) => v.set(v.x * 0.042, v.y * 0.05, v.z * (v.z < 0 ? 0.03 : 0.026)));
  g.add(part(palm, C.skin, 0, 0, 0));
  const fingers = sculpt(new THREE.BoxGeometry(0.08, 0.06, 0.04, 8, 6, 4), (v) => {
    const k = (v.y + 0.03) / 0.06; // 0 dip, 1 uç (aşağı)
    v.x *= 1 - 0.12 * (1 - k);
    v.z *= 1 - 0.2 * (1 - k);
    const r = Math.hypot(v.x / 0.04, v.z / 0.02);
    if (r > 1) { v.x /= Math.pow(r, 0.35); v.z /= Math.pow(r, 0.35); }
    // parmak araları
    if (v.z < 0) v.z += 0.004 * Math.abs(Math.sin((v.x / 0.08 + 0.5) * Math.PI * 4));
  });
  g.add(part(fingers, C.skin, 0, -0.07, -0.014, 1, 1, 1, 0.5));
  g.add(part(smoothGeo(new THREE.CapsuleGeometry(0.014, 0.04, 4, 10)), C.skin, -side * 0.038, -0.03, -0.028, 1, 1, 1, 0.5, 0, -side * 0.6));
  return g;
}

function buildCharacter() {
  const C = {
    skin: 0xcf9670, hair: 0x9a4824, tunic: 0x7a6a4e, tunicDark: 0x5f5139, leather: 0x5a3a22, pants: 0x4d4234,
    belt: 0x2f2218, metal: 0xb8954a, wrap: 0x8a7a62, boot: 0x45311f, sole: 0x2a1d13,
    wood: 0x8a5a33, iron: 0x8d939a, eye: 0x24323b, eyeWhite: 0xe8e0d2,
  };
  // Karakter -Z yönüne bakar; sağ eli +X tarafında. Boy ≈ 1.85.
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Gövde: keten tunik; etek kısmı kalçayı örter
  body.add(part(torsoGeometry(), C.tunic));
  const skirt = sculpt(new THREE.CylinderGeometry(0.185, 0.215, 0.26, 36, 6, true), (v) => {
    v.z *= v.z < 0 ? 0.78 : 0.72;
    v.x += 0.006 * Math.sin(Math.atan2(v.x, v.z) * 9) * (0.13 - v.y) / 0.26; // kumaş kıvrımları
  });
  const skirtMesh = new THREE.Mesh(skirt, new THREE.MeshStandardMaterial({ color: C.tunic, roughness: 0.9, side: THREE.DoubleSide }));
  skirtMesh.position.set(0, 0.86, 0);
  skirtMesh.castShadow = skirtMesh.receiveShadow = true;
  body.add(skirtMesh);
  body.add(part(sph(0.19, 28, 18), C.pants, 0, 0.9, 0, 1.04, 0.62, 0.74));
  // Yaka bandı
  body.add(part(smoothGeo(new THREE.TorusGeometry(0.085, 0.018, 10, 28)), C.tunicDark, 0, 1.585, 0, 1.1, 1, 0.85, Math.PI / 2 + 0.12));
  // Kemer, toka, keseler
  body.add(part(smoothGeo(new THREE.TorusGeometry(0.182, 0.024, 10, 40)), C.belt, 0, 1.0, 0, 1, 0.74, 1, Math.PI / 2));
  body.add(part(roundBox(0.075, 0.06, 0.02, 4), C.metal, 0, 1.0, -0.132, 1, 1, 1, 0, 0, 0, 0.45));
  for (const [x, z, ry] of [[-0.17, -0.06, 0.5], [0.16, 0.05, -1.9]]) {
    body.add(part(roundBox(0.08, 0.09, 0.045), C.leather, x, 0.94, z, 1, 1, 1, 0, ry));
    body.add(part(roundBox(0.086, 0.03, 0.05, 4), C.leather, x, 0.978, z - 0.003, 1, 1, 1, 0.15, ry)); // kapak
  }
  // Bandolier: sol omuzdan sağ kalçaya çapraz deri kayış + metal halkalar
  {
    const pts = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const x = Math.cos(a) * 0.245, z = Math.sin(a) * (Math.sin(a) < 0 ? 0.168 : 0.152);
      pts.push(new THREE.Vector3(x, 1.27 - x * 1.15, z));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    body.add(part(new THREE.TubeGeometry(curve, 96, 0.016, 8, true), C.leather));
    for (const k of [0.66, 0.72, 0.78]) {
      const p = curve.getPoint(k);
      body.add(part(smoothGeo(new THREE.TorusGeometry(0.016, 0.005, 8, 16)), C.metal, p.x, p.y, p.z - 0.01, 1, 1, 1, 0, 0, 0, 0.45));
    }
  }

  // Boyun ve kafa
  body.add(part(muscle(0.07, 0.085, 0.15, 0.04), C.skin, 0, 1.62, 0.005));
  const head = new THREE.Group();
  head.position.set(0, 1.66, 0);
  head.scale.setScalar(1.08);
  body.add(head);
  head.add(part(headGeometry(), C.skin, 0, 0.14, 0, 0.135, 0.135, 0.135));
  // Kulaklar
  for (const sx of [-1, 1]) {
    const ear = sculpt(new THREE.SphereGeometry(1, 14, 12), (v) => { v.set(v.x * 0.013, v.y * 0.032, v.z * 0.022); if (v.x * sx < 0) v.x *= 0.4; });
    head.add(part(ear, C.skin, sx * 0.1, 0.13, 0.012, 1, 1, 1, 0, -sx * 0.25));
  }
  // Gözler (beyaz + iris) ve kaşlar
  for (const sx of [-1, 1]) {
    head.add(part(sph(0.019, 16, 12), C.eyeWhite, sx * 0.042, 0.148, -0.094, 1, 0.75, 0.7, 0, 0, 0, 0.4));
    head.add(part(sph(0.011, 12, 10), C.eye, sx * 0.042, 0.148, -0.105, 1, 1, 0.6, 0, 0, 0, 0.3));
    head.add(part(smoothGeo(new THREE.CapsuleGeometry(0.009, 0.04, 4, 10)), C.hair, sx * 0.046, 0.177, -0.104, 1, 1, 0.8, 0, 0, Math.PI / 2 + sx * 0.18));
  }

  // Saç: arkaya taranmış, tepede kabarık, tutamlı
  const hairCap = sculpt(new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.58), (v) => {
    const ridge = 0.12 * bump(Math.abs(v.x), 0.45) * Math.max(0, v.y);
    const strands = 0.025 * Math.sin(Math.atan2(v.x, v.z) * 14) * (1 - Math.max(0, v.y)) * (v.z > 0 ? 1 : Math.max(0, 1 + v.z * 1.6)); // önde düz saç çizgisi
    v.set(v.x * 0.8 * (1 + strands), v.y * 1.18 + ridge, v.z * (v.z > 0 ? 1.05 : 0.95) * (1 + strands));
  });
  head.add(part(hairCap, C.hair, 0, 0.17, 0.016, 0.148, 0.148, 0.148, 0.46)); // saç çizgisi alnın üstünde
  // Ense: arkaya sarkan at kuyruğu + deri bağ
  head.add(part(sculpt(new THREE.CylinderGeometry(0.03, 0.012, 0.2, 14, 6), (v) => { v.z += (v.y + 0.1) * (v.y + 0.1) * 0.6; }), C.hair, 0, 0.03, 0.125, 1, 1, 1, 0.25));
  head.add(part(smoothGeo(new THREE.TorusGeometry(0.03, 0.008, 8, 16)), C.leather, 0, 0.13, 0.122, 1, 1, 1, Math.PI / 2 - 0.25));
  for (const sx of [-1, 1]) {
    head.add(part(smoothGeo(new THREE.ConeGeometry(0.03, 0.22, 12, 6)), C.hair, sx * 0.095, 0.03, -0.045, 1, 1, 0.7, Math.PI + 0.08, 0, -sx * 0.08));
  }

  // Uzun sakal, sarkık bıyık, halkalı örgü uçları
  head.add(part(beardGeometry(), C.hair, 0, -0.03, -0.07, 0.115, 0.13, 0.11));
  head.add(part(smoothGeo(new THREE.CapsuleGeometry(0.011, 0.06, 6, 12)), C.hair, 0, 0.09, -0.124, 1, 1, 0.8, 0, 0, Math.PI / 2));
  head.add(part(smoothGeo(new THREE.CapsuleGeometry(0.013, 0.06, 6, 12)), C.hair, -0.045, 0.06, -0.12, 0.8, 1, 0.8, 0, 0, -0.25));
  head.add(part(smoothGeo(new THREE.CapsuleGeometry(0.013, 0.06, 6, 12)), C.hair, 0.045, 0.06, -0.12, 0.8, 1, 0.8, 0, 0, 0.25));
  for (const sx of [-1, 1]) {
    head.add(part(smoothGeo(new THREE.ConeGeometry(0.022, 0.13, 14, 4)), C.hair, sx * 0.018, -0.31, -0.085, 1, 1, 0.8, Math.PI));
    head.add(part(smoothGeo(new THREE.TorusGeometry(0.019, 0.007, 8, 18)), C.metal, sx * 0.018, -0.275, -0.085, 1, 1, 1, Math.PI / 2, 0, 0, 0.45));
  }

  // Kollar: omuz, tunik kolu, pazı, dirsek, kaslı ön kol, deri bileklik, el
  const makeArm = (side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.27, 1.5, 0);
    pivot.rotation.z = side * 0.09;
    pivot.add(part(sph(0.1, 24, 18), C.tunic, side * 0.005, -0.04, 0, 0.88, 0.95, 0.88));
    pivot.add(part(muscle(0.083, 0.07, 0.18, 0.12), C.tunic, 0, -0.12, 0));        // kısa kol
    pivot.add(part(smoothGeo(new THREE.TorusGeometry(0.071, 0.012, 8, 24)), C.tunicDark, 0, -0.21, 0, 1, 1, 1, Math.PI / 2));
    pivot.add(part(muscle(0.068, 0.056, 0.16, 0.16), C.skin, 0, -0.25, 0));
    pivot.add(part(sph(0.055, 18, 14), C.skin, 0, -0.32, 0));
    pivot.add(part(muscle(0.062, 0.042, 0.27, 0.14, 0.45), C.skin, 0, -0.46, 0));
    pivot.add(part(muscle(0.053, 0.049, 0.11, 0.04), C.leather, 0, -0.535, 0));    // bileklik
    pivot.add(part(smoothGeo(new THREE.TorusGeometry(0.052, 0.007, 8, 24)), C.metal, 0, -0.505, 0, 1, 1, 1, Math.PI / 2, 0, 0, 0.45));
    const hand = makeHand(side, C);
    hand.position.set(0, -0.615, 0);
    pivot.add(hand);
    body.add(pivot);
    return pivot;
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // Sağ el: elde tutulan eşya grubu (savurma animasyonu bu grubu döndürür)
  const pick = new THREE.Group();
  pick.position.set(0, -0.6, 0);
  pick.rotation.x = -0.35;
  armR.add(pick);

  // Bacaklar: kalça eklemi -> uyluk -> diz eklemi -> sargılı baldır -> çizme
  const makeLeg = (side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.1, HIP_Y, 0);
    pivot.add(part(muscle(0.105, 0.075, 0.42, 0.08), C.pants, 0, -0.21, 0));
    const knee = new THREE.Group();
    knee.position.y = -0.43;
    pivot.add(knee);
    knee.add(part(sph(0.07, 20, 14), C.pants, 0, 0, -0.005));
    // Baldır sargısı + çapraz deri bantlar
    knee.add(part(muscle(0.074, 0.055, 0.36, 0.1, 0.4), C.wrap, 0, -0.19, 0));
    for (let i = 0; i < 4; i++) {
      const y = -0.07 - i * 0.075, r = [0.079, 0.083, 0.074, 0.064][i];
      knee.add(part(smoothGeo(new THREE.TorusGeometry(r, 0.006, 6, 24)), C.leather, 0, y, 0, 1, 1, 1, Math.PI / 2 + (i % 2 ? 0.2 : -0.2)));
    }
    const ankle = new THREE.Group(); // ayak bileği: eğilirken ayak yere paralel kalır
    ankle.position.y = -0.37;
    knee.add(ankle);
    // Çizme: konçlu, burnu yuvarlak, kalın taban
    ankle.add(part(muscle(0.074, 0.072, 0.14, 0.03), C.boot, 0, 0.01, 0));
    ankle.add(part(smoothGeo(new THREE.TorusGeometry(0.077, 0.012, 8, 24)), C.leather, 0, 0.075, 0, 1, 1, 1, Math.PI / 2));
    const foot = sculpt(new THREE.SphereGeometry(1, 24, 16), (v) => {
      const front = Math.max(0, -v.z);
      v.set(v.x * 0.072 * (1 - 0.15 * front), v.y * 0.045 * (v.y < 0 ? 0.6 : 1), v.z * 0.13);
    });
    ankle.add(part(foot, C.boot, 0, -0.055, -0.055));
    ankle.add(part(roundBox(0.13, 0.022, 0.26, 4), C.sole, 0, -0.082, -0.055));
    body.add(pivot);
    return { pivot, knee, ankle };
  };
  const L = makeLeg(-1);
  const R = makeLeg(1);

  // Pelerin şimdilik yok (animasyon kodu bu grubu kullandığı için boş tutuluyor)
  const cape = new THREE.Group();
  body.add(cape);

  // Üst gövde kalçadan döner (eğilme, öne eğilme): bacaklar dışındaki her şeyi bu gruba taşı
  const upper = new THREE.Group();
  upper.position.y = HIP_Y;
  for (const c of [...body.children]) {
    if (c === L.pivot || c === R.pivot) continue;
    body.remove(c);
    c.position.y -= HIP_Y;
    upper.add(c);
  }
  body.add(upper);

  // Boyu tam CHARACTER_HEIGHT yap (eldeki eşya hariç ölç)
  armR.remove(pick);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  armR.add(pick);
  root.scale.setScalar(CHARACTER_HEIGHT / (box.max.y - box.min.y));

  // Sırt çapası: jetpack buraya takılır (kemikli model yüklenince sırt kemiğine taşınır). İçerik metre ölçeğinde.
  const back = new THREE.Group();
  back.position.set(0, 0.42, 0.19);
  back.scale.setScalar(1 / root.scale.x);
  upper.add(back);
  const jetpack = buildJetpack();
  back.add(jetpack);

  const parts = {
    back, jetpack, jetFlames: jetpack.userData.flames,
    root, body, upper, head, armL, armR, legL: L.pivot, legR: R.pivot, kneeL: L.knee, kneeR: R.knee, ankleL: L.ankle, ankleR: R.ankle,
    cape, pick,
    elbowL: new THREE.Object3D(), elbowR: new THREE.Object3D(), // yalnızca kemikli model kullanır
  };
  setHeldItem(parts, null);
  return parts;
}

/** Eldeki eşyayı göster (şimdilik elde tutulan eşya yok; giyilebilir eşyalar elde tutulmaz). */
export function setHeldItem() {}

/** Jetpack modeli (metre; +Z sırttan dışarı, +Y yukarı): iki yakıt tüpü, sırt plakası, alttan iki lüle. */
function buildJetpack() {
  const g = new THREE.Group();
  const mat = (color, m = 0.35) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.5, metalness: m });
  const steel = mat(0xaab2ba), dark = mat(0x3b3f46), orange = mat(0xdf6a2e, 0.15);
  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  const flames = [];
  add(new THREE.BoxGeometry(0.3, 0.38, 0.05), dark, 0, 0, 0.02);                    // sırt plakası
  add(new THREE.BoxGeometry(0.1, 0.3, 0.08), dark, 0, -0.01, 0.1);                  // orta motor bloğu
  for (const x of [-0.1, 0.1]) {
    add(new THREE.CylinderGeometry(0.075, 0.075, 0.4, 10), steel, x, 0.01, 0.12);  // tüp
    add(new THREE.SphereGeometry(0.075, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), steel, x, 0.21, 0.12); // kubbe
    add(new THREE.CylinderGeometry(0.078, 0.078, 0.05, 10), orange, x, 0.13, 0.12); // turuncu bant
    add(new THREE.CylinderGeometry(0.04, 0.06, 0.08, 8), dark, x, -0.23, 0.12);     // lüle
    const fl = makeEngineFlame(0.075, 0.82); // jetlerdeki alevin aynısı, küçük
    fl.group.position.set(x, -0.27, 0.12);
    fl.group.rotation.x = Math.PI / 2; // alev +Z → aşağı (−Y)
    fl.update(0, 0);
    g.add(fl.group);
    flames.push(fl);
  }
  g.userData.flames = flames;
  for (const x of [-0.12, 0.12]) add(new THREE.BoxGeometry(0.04, 0.42, 0.03), mat(0x2f2a24, 0.05), x, 0.02, -0.01); // askılar
  g.visible = false;
  return g;
}

/** Giyilen eşyaları modele uygular (şimdilik: göğüslük kutusundaki jetpack sırtta görünür). */
export function setWorn(parts, worn) {
  if (parts.jetpack) parts.jetpack.visible = worn.chest === 'jetpack';
}

/** Durağan eğilme pozu (c: 0 = ayakta, 1 = tam eğilmiş). Boy ölçümü için. */
function poseCrouch(P, c, lean) {
  for (const s of ['L', 'R']) {
    P['leg' + s].rotation.x = c * CROUCH_HIP;
    P['knee' + s].rotation.x = -2 * CROUCH_HIP * c;
    P['ankle' + s].rotation.x = CROUCH_HIP * c;
  }
  P.armL.rotation.x = 0;
  P.armR.rotation.x = 0;
  P.body.position.y = -c * CROUCH_DROP;
  P.upper.rotation.x = -c * lean;
  P.head.rotation.x = c * lean * 0.85;
}

/** Oyundaki karakterle aynı görünümde ayrı bir model (ör. envanter önizlemesi için). */
export function createCharacterModel() {
  const parts = buildCharacter();
  attachSkin(parts, CHARACTER_HEIGHT);
  return parts;
}

// Kazma savurma zamanlaması (saniye)
const SWING_WINDUP = 0.28; // kazmayı kaldır
const SWING_IMPACT = 0.42; // vur (bu anda maden hasar alır)
const SWING_END = 0.72;    // toparlan
const PICK_REST = -0.35;
const PICK_SWING = -1.5;   // sap kolla aynı doğrultuda

const easeInOut = (k) => k * k * (3 - 2 * k);

function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function dampAngle(current, target, lambda, dt) {
  const diff = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + diff * (1 - Math.exp(-lambda * dt));
}

export class Player {
  constructor(planet, spawnDir) {
    this.planet = planet;
    const r = planet.surfaceRadius(spawnDir.x, spawnDir.y, spawnDir.z);
    this.position = spawnDir.clone().normalize().multiplyScalar(r + 0.5);
    this.velocity = new THREE.Vector3();
    this.frame = new THREE.Quaternion().setFromUnitVectors(Y, spawnDir.clone().normalize());
    this.yaw = 0;
    this.targetYaw = 0;
    this.grounded = false;
    this.swimming = false;
    this.horizontalSpeed = 0;

    this.parts = buildCharacter();
    this.model = this.parts.root;
    this.phase = 0;
    this.time = 0;
    this.pose = { legL: 0, legR: 0, armL: 0, armR: 0, bob: 0, lean: 0, cape: -0.12, pick: PICK_REST };

    this.extraObstacles = []; // gezegene bağlı olmayan engeller (uçak)
    this.gravity = GRAVITY;   // ayda düşük çekim (setGravity)
    this.jumpSpeed = JUMP_SPEED;
    this.extraFloor = null;   // (konum) => ek zeminin merkezden uzaklığı ya da -Infinity (ör. ay üssü platformu)
    this._prevPos = new THREE.Vector3();
    this.crouching = false; // Ctrl ile aç/kapa
    this.crouch = 0;        // 0 = ayakta, 1 = tam eğilmiş (yumuşak geçiş)
    this.attackTime = -1; // < 0: saldırmıyor
    this.attackYaw = 0;
    this.onSwing = null;  // kazma inmeye başladığında
    this.onImpact = null; // kazma hedefe değdiğinde
    this._calibrateCrouch();
    // assets/characters modeli (yüklenince eski modelin yerini alır); yüzme animasyonu Retro low poly character'dan
    attachSkin(this.parts, CHARACTER_HEIGHT).then((ok) => ok && attachMotion(this.parts));
    this._syncModel();
  }

  /**
   * Gövdenin öne eğilme açısını, eğilmiş boy tam CROUCH_HEIGHT olacak şekilde bulur
   * (modeli o pozda ölçerek, ikili arama ile). Eldeki eşya ölçüme katılmaz.
   */
  _calibrateCrouch() {
    const P = this.parts;
    const box = new THREE.Box3();
    P.armR.remove(P.pick);
    const measure = (lean) => {
      poseCrouch(P, 1, lean);
      P.root.updateMatrixWorld(true);
      box.setFromObject(P.root, true);
      return box.max.y - box.min.y;
    };
    let lo = 0.2, hi = 1.6;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (measure(mid) > CROUCH_HEIGHT) lo = mid;
      else hi = mid;
    }
    this.crouchLean = (lo + hi) / 2;
    poseCrouch(P, 0, 0);
    P.armR.add(P.pick);
  }

  /** Kamera bakış noktası yüksekliği (eğilince alçalır). */
  get eyeHeight() {
    return 1.75 - 0.85 * this.crouch;
  }

  get isAttacking() {
    return this.attackTime >= 0;
  }

  /** Kazma savurmayı başlatır; karakter yaw açısına döner. */
  /** Eldeki eşyayı değiştir (hızlı erişim seçimi). */
  setHeld(key) {
    this.heldKey = key;
    setHeldItem(this.parts, key);
  }

  startAttack(yaw, tool = 'pickaxe') {
    if (this.isAttacking || this.swimming) return false;
    this.attackTime = 0;
    this.attackYaw = yaw;
    this.attackTool = tool;
    this._swung = false;
    this._impacted = false;
    return true;
  }

  /** Bir dünya noktasına bakmak için gereken yerel yaw açısı. */
  yawToward(point) {
    _delta.subVectors(point, this.position).applyQuaternion(_q.copy(this.frame).invert());
    return Math.atan2(-_delta.x, -_delta.z);
  }

  get up() {
    return _up.copy(this.position).normalize();
  }

  /** Mevcut konumun deniz seviyesine göre yüksekliği. */
  get altitude() {
    return this.position.length() - this.planet.seaLevel;
  }

  /** g: { gravity, jump } (ör. ay) ya da null (gezegenin çekimi) */
  setGravity(g) {
    this.gravity = g ? g.gravity : GRAVITY;
    this.jumpSpeed = g ? g.jump : JUMP_SPEED;
  }

  update(dt, input, cameraYaw) {
    const up = _up.copy(this.position).normalize();
    this._prevPos.copy(this.position);

    // Yerel eksen takımını yeni "yukarı"ya hizala (paralel taşıma)
    _v.copy(Y).applyQuaternion(this.frame);
    _q.setFromUnitVectors(_v, up);
    this.frame.premultiply(_q).normalize();

    // Giriş -> kameraya göre hareket yönü
    let ix = 0, iz = 0;
    if (input.down('KeyW') || input.down('ArrowUp')) iz += 1;
    if (input.down('KeyS') || input.down('ArrowDown')) iz -= 1;
    if (input.down('KeyD') || input.down('ArrowRight')) ix += 1;
    if (input.down('KeyA') || input.down('ArrowLeft')) ix -= 1;
    const running = input.down('ShiftLeft') || input.down('ShiftRight');

    // Jetpack uçuşu: havadayken Boşluk ile başlar, yere ya da suya değince biter
    if (!this.jetpack || this.grounded || this.swimming) this.jetFlying = false;
    else if (input.down('Space')) this.jetFlying = true;
    const flying = this.jetFlying;

    let speed = running ? RUN_SPEED : WALK_SPEED;
    if (flying) speed = JET_SPEED * (running ? 1.5 : 1);
    if (this.swimming) speed = SWIM_SPEED;
    if (this.crouching) speed = CROUCH_SPEED;
    if (this.isAttacking) speed = WALK_SPEED * 0.35;

    _desired.set(0, 0, 0);
    const len = Math.hypot(ix, iz);
    if (len > 0) {
      ix /= len; iz /= len;
      const sy = Math.sin(cameraYaw), cy = Math.cos(cameraYaw);
      // kamera ileri = (-sin, 0, -cos), sağ = (cos, 0, -sin)
      const mx = -sy * iz + cy * ix;
      const mz = -cy * iz - sy * ix;
      this.targetYaw = Math.atan2(-mx, -mz);
      _desired.set(mx, 0, mz).applyQuaternion(this.frame).multiplyScalar(speed);
    }

    // Hızı dikey ve yatay bileşenlere ayır
    const vUp = this.velocity.dot(up);
    _hor.copy(this.velocity).addScaledVector(up, -vUp);
    // Havada az kontrol; tuş bırakılınca biraz daha çabuk yavaşla
    // Havada az kontrol; jetpackle süzülürken yumuşak (kaygan) hızlanma ve yavaşlama
    const accel = this.grounded || this.swimming ? 12 : flying ? (len > 0 ? 1.8 : 1.2) : len > 0 ? 2.5 : 5;
    _hor.lerp(_desired, 1 - Math.exp(-accel * dt));

    const G = this.gravity;
    let vy = vUp - G * dt;
    // Ctrl: eğil / kalk (aç-kapa; basılı tutmak gerekmez)
    const ctrl = input.down('ControlLeft') || input.down('ControlRight');
    if ((input.pressed('ControlLeft') || input.pressed('ControlRight')) && !this.swimming && !flying && !(this.jetpack && !this.grounded)) {
      this.crouching = !this.crouching;
    }
    if (this.swimming) this.crouching = false;

    // Boşluk basılı tutuldukça her yere değişte yeniden zıplar (eğilmişken önce ayağa kalkar)
    if (this.crouching && input.pressed('Space')) {
      this.crouching = false;
    } else if (input.down('Space') && this.grounded && !this.swimming && !this.crouching) {
      vy = this.jumpSpeed;
      this.grounded = false;
    }
    // Jetpack süzülmesi: tuşa basılmazsa olduğu yükseklikte asılı kalır; Boşluk yükselir, Ctrl alçalır.
    // Atmosferin üst katmanında hava inceldikçe güç kaybeder (400 m'den sonra, 600 m'de biter).
    if (flying) {
      const alt = this.position.length() - this.planet.seaLevel;
      const k = 1 - Math.min(1, Math.max(0, (alt - 400) / 200));
      const goal = input.down('Space') ? JET_CLIMB * k : ctrl ? -JET_SINK : 0;
      vy = damp(vUp, goal, 3, dt) - G * (1 - k) * dt;
    }
    const busy = input.down('Space') || len > 0;
    this.jetT = damp(this.jetT || 0, flying ? (busy ? 1 : 0.45) : 0, 10, dt); // süzülürken alev kısık

    vy = Math.max(vy, -55); // serbest düşüşte hava direnci: en fazla ~200 km/sa
    this.velocity.copy(_hor).addScaledVector(up, vy);
    this.position.addScaledVector(this.velocity, dt);

    const support = this._collideObstacles(up, dt);

    // Zemin / su
    const dir = _dir.copy(this.position).normalize();
    const r = this.position.length();
    const ground = this.planet.surfaceRadius(dir.x, dir.y, dir.z, _normal);
    const floatR = this.planet.seaLevel - SWIM_DEPTH;
    let floor = ground;
    let inWater = false;
    if (ground < floatR) {
      floor = floatR;
      inWater = true;
    }
    let onObstacle = false;
    // Ek zemin (ay üssü platformu, rampa, iniş pisti): üstüne adımla ya da düşerek çıkılır; çok aşağıdan girilmez (duvar)
    if (this.extraFloor) {
      const f = this.extraFloor(this.position);
      if (f > floor) {
        const tol = STEP_HEIGHT + Math.max(0, -this.velocity.dot(dir)) * dt * 1.5;
        if (r >= f - tol) { floor = f; inWater = false; onObstacle = true; }
        else {
          // Platformun eteğine çarptı: yatay hareketi geri al
          _delta.subVectors(this.position, this._prevPos);
          _delta.addScaledVector(dir, -_delta.dot(dir));
          this.position.sub(_delta);
          const vr = this.velocity.dot(dir);
          this.velocity.copy(dir).multiplyScalar(vr); // yalnızca dikey hız kalır
          dir.copy(this.position).normalize();
        }
      }
    }
    if (support > floor) {
      floor = support; // kaya / maden üstünde duruyoruz
      inWater = false;
      onObstacle = true;
    }

    if (r <= floor || (this.grounded && vy <= 0 && r - floor < 0.5)) {
      this.position.copy(dir).multiplyScalar(floor);
      const vr = this.velocity.dot(dir);
      // Yere iniş: düşüş hızına göre ayak sesi
      if (!this.grounded && vr < -3 && this.onLand) this.onLand(Math.min(1.6, -vr / 7));
      if (vr < 0) this.velocity.addScaledVector(dir, -vr);
      this.grounded = true;
    } else {
      this.grounded = false;
    }
    this.swimming = inWater && this.grounded;
    this._standingOn = onObstacle && this.grounded ? this._supportObs || METAL_FLOOR : null;

    this.horizontalSpeed = _hor.length();
    if (this.isAttacking) {
      this.yaw = dampAngle(this.yaw, this.attackYaw, 20, dt);
      this._updateAttack(dt);
    } else if (len > 0) {
      this.yaw = dampAngle(this.yaw, this.targetYaw, 12, dt);
    }

    this._animate(dt);
    if (this.parts.jetFlames) for (const f of this.parts.jetFlames) f.update(this.jetT, dt);
    this._syncModel();
  }

  /**
   * Engellerden it. Üst yüzeyi olan engellerin (kaya, maden) üstündeysek itmek yerine
   * onları zemin say: üzerinde durulabilen en yüksek noktanın merkezden uzaklığını döndürür.
   */
  _collideObstacles(up, dt) {
    const pos = this.position;
    const r = pos.length();
    // Düşerken bir karede alınan yol: iniş payı en az bu kadar olmalı, yoksa yüzey "atlanır"
    const fallStep = Math.max(0, -this.velocity.dot(up)) * dt * 1.5;
    let support = -Infinity;
    this._supportObs = null;
    const handle = (o) => {
      if (o.disabled || o.vehicleOnly) return;
      _delta.subVectors(pos, o.position);
      _delta.addScaledVector(up, -_delta.dot(up));
      const dist = _delta.length();
      const min = o.radius + BODY_RADIUS;
      if (o.top && dist < min) {
        // Üst yüzey: ortası düz, kenarlara doğru alçalır (kenarda tepenin ~%45'i)
        const k = Math.max(0, (dist - 0.45 * min) / (0.55 * min));
        const surface = o.top * (1 - 0.55 * k * k);
        const baseR = o.position.length();
        // Üstüne ancak yukarıdan inilerek çıkılır (zıplama); üstteyken küçük inişler/çıkışlar izlenir.
        // Çok alçak taşlara adımla çıkılabilir.
        const tol = this._standingOn === o || o.top <= STEP_HEIGHT ? STEP_HEIGHT : 0.05 + fallStep;
        if (r - baseR >= surface - tol) {
          if (baseR + surface > support) {
            support = baseR + surface;
            this._supportObs = o;
          }
          return;
        }
      }
      if (dist < min && dist > 1e-5) {
        pos.addScaledVector(_delta, (min - dist) / dist);
        // Engele doğru olan hızı kes (yoksa duvara yaslanınca bile tam hızla "koşuyor" sayılırız)
        _delta.divideScalar(dist);
        const vn = this.velocity.dot(_delta);
        if (vn < 0) this.velocity.addScaledVector(_delta, -vn);
      }
    };
    this.planet.forEachObstacleNear(pos, handle);
    for (const o of this.extraObstacles) handle(o); // hareketli engeller (ör. park etmiş uçak)
    return support;
  }

  _updateAttack(dt) {
    this.attackTime += dt;
    if (!this._swung && this.attackTime >= SWING_WINDUP) {
      this._swung = true;
      if (this.onSwing) this.onSwing();
    }
    if (!this._impacted && this.attackTime >= SWING_IMPACT) {
      this._impacted = true;
      if (this.onImpact) this.onImpact();
    }
    if (this.attackTime >= SWING_END) this.attackTime = -1;
  }

  _animate(dt) {
    const t = (this.time += dt);
    const p = this.pose;
    const move = Math.min(this.horizontalSpeed / WALK_SPEED, 1.6);
    const prevPhase = this.phase;
    this.phase += dt * this.horizontalSpeed * 1.5;
    // Her bacak öne geçtiğinde (faz π'nin katlarını geçince) bir adım sesi
    if (this.onStep && this.grounded && !this.swimming && this.horizontalSpeed > 0.6 &&
        Math.floor(this.phase / Math.PI) !== Math.floor(prevPhase / Math.PI)) {
      this.onStep(Math.min(1.3, 0.55 + this.horizontalSpeed / WALK_SPEED * 0.35));
    }

    let legL, legR, armL, armR, bob, lean;
    if (this.swimming) {
      const s = t * 4;
      armL = 1.6 + Math.sin(s) * 1.3;
      armR = 1.6 + Math.sin(s + Math.PI) * 1.3;
      legL = Math.sin(s * 1.5) * 0.4;
      legR = -legL;
      bob = Math.sin(t * 2) * 0.05;
      lean = 0.25 * Math.min(move * 2, 1);
    } else if (this.jetFlying) {
      // Jetpackle süzülme: bacaklar hafif sarkık ve salınır, kollar yanlarda
      legL = 0.18 + Math.sin(t * 1.7) * 0.07; legR = 0.02 + Math.sin(t * 1.7 + 1.3) * 0.07;
      armL = 0.15; armR = 0.15;
      bob = Math.sin(t * 2.2) * 0.02;
      lean = 0;
    } else if (!this.grounded) {
      legL = 0.6; legR = -0.4;
      armL = -0.5; armR = 0.5;
      bob = 0;
      lean = 0.05;
    } else {
      const m = Math.min(move, 1.2);
      const s = Math.sin(this.phase) * 0.75 * m;
      legL = s; legR = -s;
      armL = -s * 0.9; armR = s * 0.6;
      bob = Math.abs(Math.cos(this.phase)) * 0.07 * Math.min(move, 1) +
        Math.sin(t * 2) * 0.012 * (1 - Math.min(move, 1));
      lean = move * 0.08;
    }
    const capeTarget = -(0.12 + Math.min(move, 1.5) * 0.45 + Math.sin(t * 3.1) * 0.04) - (this.grounded ? 0 : 0.4);

    // Kazma savurma (iki elle): sağ el sapın başında, sol el sapın ucunda. Kaldırırken gövde sağa döner,
    // dirsekler bükülür; inerken gövde öne döner ve eğilir, kollar öne uzanıp ortada birleşir.
    // Bacaklar yürümeye devam eder.
    let pick = PICK_REST;
    let armK = 15, leanK = 8;
    let armRz = 0, armLz = 0, elbowR = 0.1, elbowL = 0.1, twist = 0;
    if (this.isAttacking) {
      const a = this.attackTime;
      const lerp = (x, y, k) => x + (y - x) * k;
      if (a < SWING_WINDUP) {
        const k = easeInOut(a / SWING_WINDUP);
        armR = 2.6 * k; armL = 2.5 * k;
        armRz = -0.32 * k; armLz = 0.78 * k;
        elbowR = lerp(0.1, 0.95, k); elbowL = lerp(0.1, 1.05, k);
        twist = -0.38 * k;
        lean = -0.1 * k;
        pick = PICK_REST + (PICK_SWING - PICK_REST) * Math.min(1, k * 2);
      } else if (a < SWING_IMPACT) {
        const k0 = (a - SWING_WINDUP) / (SWING_IMPACT - SWING_WINDUP), k = k0 * k0; // hızlanarak iner
        armR = lerp(2.6, 0.85, k); armL = lerp(2.5, 0.72, k);
        armRz = lerp(-0.32, -0.38, k); armLz = lerp(0.78, 0.58, k);
        elbowR = lerp(0.95, 0.12, k); elbowL = lerp(1.05, 0.28, k);
        twist = lerp(-0.38, 0.14, k);
        lean = lerp(-0.1, 0.36, k);
        pick = PICK_SWING;
      } else {
        const k = (a - SWING_IMPACT) / (SWING_END - SWING_IMPACT);
        const e = 1 - (1 - k) * (1 - k);
        armR = 0.85 * (1 - e); armL = 0.72 * (1 - e);
        armRz = -0.38 * (1 - e); armLz = 0.58 * (1 - e);
        elbowR = lerp(0.12, 0.1, e); elbowL = lerp(0.28, 0.1, e);
        twist = 0.14 * (1 - e);
        lean = 0.36 * (1 - e);
        pick = PICK_SWING + (PICK_REST - PICK_SWING) * e;
      }
      armK = 40;
      leanK = 25;
    }

    const k = 15;
    p.legL = damp(p.legL, legL, k, dt);
    p.legR = damp(p.legR, legR, k, dt);
    p.armL = damp(p.armL, armL, armK, dt);
    p.armR = damp(p.armR, armR, armK, dt);
    p.bob = damp(p.bob, bob, k, dt);
    p.lean = damp(p.lean, lean, leanK, dt);
    p.cape = damp(p.cape, capeTarget, 6, dt);
    p.pick = damp(p.pick, pick, 30, dt);
    p.armRz = damp(p.armRz || 0, armRz, armK, dt);
    p.armLz = damp(p.armLz || 0, armLz, armK, dt);
    p.elbowR = damp(p.elbowR ?? 0.1, elbowR, armK, dt);
    p.elbowL = damp(p.elbowL ?? 0.1, elbowL, armK, dt);
    p.twist = damp(p.twist || 0, twist, leanK, dt);

    // Eğilme: kalçalar alçalır, dizler bükülür, gövde öne eğilir, kafa ileri bakmaya devam eder
    this.crouch = damp(this.crouch, this.crouching ? 1 : 0, 10, dt);
    const c = this.crouch;
    const P = this.parts;
    P.legL.rotation.x = p.legL * (1 - 0.5 * c) + c * CROUCH_HIP;
    P.legR.rotation.x = p.legR * (1 - 0.5 * c) + c * CROUCH_HIP;
    P.kneeL.rotation.x = -2 * CROUCH_HIP * c;
    P.kneeR.rotation.x = -2 * CROUCH_HIP * c;
    P.ankleL.rotation.x = CROUCH_HIP * c;
    P.ankleR.rotation.x = CROUCH_HIP * c;
    P.armL.rotation.x = p.armL;
    P.armR.rotation.x = p.armR;
    P.armL.rotation.z = -0.09 + p.armLz; // dinlenmede hafif dışa açık; savururken içe toplanır
    P.armR.rotation.z = 0.09 + p.armRz;
    P.elbowL.rotation.x = p.elbowL;
    P.elbowR.rotation.x = p.elbowR;
    P.body.position.y = p.bob * (1 - 0.5 * c) - c * CROUCH_DROP;
    P.upper.rotation.x = -(p.lean + c * this.crouchLean);
    P.upper.rotation.y = p.twist; // gövde dönüşü (savurma)
    P.head.rotation.x = c * this.crouchLean * 0.85;
    P.cape.rotation.x = p.cape;
    P.pick.rotation.x = p.pick;
    if (P.syncSkin) P.syncSkin(); // eklem açılarını karakter modelinin kemiklerine aktar
    if (P.motion) P.motion.swim(dt, this.swimming, this.horizontalSpeed, SWIM_LIFT); // yüzme klibi (motion.js)
  }

  _syncModel() {
    this.model.position.copy(this.position);
    this.model.quaternion.copy(this.frame).multiply(_q.setFromAxisAngle(Y, this.yaw));
    // Jetpackle uçarken gövde gidiş yönüne doğru eğilir (hızla orantılı)
    const up = _up.copy(this.position).normalize();
    const hv = _hor.copy(this.velocity).addScaledVector(up, -this.velocity.dot(up));
    const goal = this.jetFlying ? Math.min(1, hv.length() / JET_SPEED) * JET_LEAN : 0;
    this.leanAmt = damp(this.leanAmt || 0, goal, 4, 1 / 60);
    if (this.leanAmt > 0.005 && hv.lengthSq() > 0.01) {
      const axis = _v.crossVectors(up, hv).normalize();
      this.model.quaternion.premultiply(_q.setFromAxisAngle(axis, this.leanAmt));
    }
  }
}
