import * as THREE from 'three';
import { makeEngineFlame } from './engine-flame.js';
import { KARTAL } from './airplane.js';

// Jetler: assets/Planes/Jets Asset/OBJ modelleri (tek parça gövde + kokpit camı).
// Modellerde iniş takımı yok: burun tekerlekli takım (iki ana ayak + burun ayağı) burada eklenir.
// Uçuş Kartal'la aynı sınıfla (Airplane) yapılır; yalnızca değerler farklı (daha hızlı, daha ağır).
// Gövde eksenleri: X sağ, Y yukarı, burun -Z.

const DIR = 'assets/Planes/Jets Asset/OBJ/';

export const JETS = [
  { id: 'f15', name: 'F-15', file: 'F15Asset', length: 17.5, color: 0x8b949c, desc: 'Çift motorlu, ağır ve dengeli avcı jeti' },
  { id: 'f22', name: 'F-22', file: 'F22Asset', length: 17.0, color: 0x6d757c, desc: 'Gizli avcı jeti: hızlı ve çevik',
    // Egzozlar elle: otomatik bulucu yatay kuyrukların arka ucunu egzoz sanıyordu (model metresi, burun −Z)
    nozzles: [{ x: -0.75, y: 1.45, z: 6.9, r: 0.42 }, { x: 0.75, y: 1.45, z: 6.9, r: 0.42 }] },
  { id: 'su27', name: 'Su-27', file: 'Su-27Asset', length: 17.0, color: 0xa3b3c0, desc: 'Uzun menzilli, geniş kanatlı avcı jeti' },
];

// Uçuş değerleri (jete göre küçük farklar)
const FLIGHT = {
  f15: { VMAX: 120, ACCEL: 9, ROLL_RATE: 2.8, TURN_RATE: 0.85 },
  f22: { VMAX: 135, ACCEL: 10, ROLL_RATE: 3.3, TURN_RATE: 1.0 },
  su27: { VMAX: 125, ACCEL: 8.5, ROLL_RATE: 2.6, TURN_RATE: 0.95 },
};

const GEAR_LEN = 1.25; // gövde altından tekerlek temasına (m)
const LIFT = 0.9;      // gövde kökünün (ağırlık merkezi) gövde altından yüksekliği
/** İniş takımı yerleri: ana ayaklar ortanın biraz gerisinde, burun ayağı önde. */
const gearOf = (m) => ({ mainZ: 0.12 * m.len, noseZ: -0.3 * m.len, mainX: Math.max(1.2, m.span * 0.12) });

/**
 * OBJ okuyucu: çok kenarlı (içbükey olabilen) yüzleri kendi düzlemlerinde doğru üçgenler.
 * (Hazır OBJLoader yüzleri yelpaze gibi böler: içbükey yüzlerde boşluk ve taşma oluşur.)
 * Döndürür: malzeme adı -> düz konum dizisi (her 9 sayı bir üçgen).
 */
function parseObj(text) {
  const V = [], out = {};
  let cur = (out.default = []);
  const n = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3(), e = new THREE.Vector3(), _t = new THREE.Vector3();
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim().split(/\s+/);
    if (s[0] === 'v') V.push(new THREE.Vector3(+s[1], +s[2], +s[3]));
    else if (s[0] === 'usemtl') cur = out[s[1]] || (out[s[1]] = []);
    else if (s[0] === 'f') {
      const poly = s.slice(1).map((x) => { const k = parseInt(x, 10); return V[k < 0 ? V.length + k : k - 1]; });
      if (poly.length < 3) continue;
      if (poly.length === 3) { for (const p of poly) cur.push(p.x, p.y, p.z); continue; }
      // Newell normali, düzleme izdüşüm, kulak kesme ile üçgenleme
      n.set(0, 0, 0);
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        n.x += (a.y - b.y) * (a.z + b.z); n.y += (a.z - b.z) * (a.x + b.x); n.z += (a.x - b.x) * (a.y + b.y);
      }
      n.normalize();
      u.copy(Math.abs(n.x) < 0.9 ? e.set(1, 0, 0) : e.set(0, 1, 0)).cross(n).normalize();
      w.crossVectors(n, u);
      const pts = poly.map((p) => new THREE.Vector2(p.dot(u), p.dot(w)));
      const tris = THREE.ShapeUtils.triangulateShape(pts, []);
      for (const tri of tris) {
        const [a, b, c] = tri.map((k) => poly[k]);
        // Üçgenin yönü yüzün yönüyle aynı olsun
        e.subVectors(b, a).cross(_t.subVectors(c, a));
        const order = e.dot(n) >= 0 ? [a, b, c] : [a, c, b];
        for (const p of order) cur.push(p.x, p.y, p.z);
      }
    }
  }
  return out;
}

/**
 * Motor çıkışlarını (egzoz ağızları) modelden bulur: gövdenin en arka kısmındaki, alçak ve ortaya yakın
 * köşeler (kuyruk dikmeleri ve yatay kuyruklar hariç); sol ve sağ küme ayrı ayrı ortalanır.
 */
function findNozzles(geo, b) {
  const pos = geo.attributes.position, len = b.max.z - b.min.z, span = b.max.x - b.min.x;
  const zCut = b.max.z - len * 0.12;
  const sides = [[], []];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (z < zCut || y > b.max.y * 0.45 || Math.abs(x) > span * 0.16) continue;
    sides[x < 0 ? 0 : 1].push([x, y, z]);
  }
  const out = [];
  for (const s of sides) {
    if (!s.length) continue;
    const zMax = Math.max(...s.map((v) => v[2]));
    const back = s.filter((v) => v[2] > zMax - len * 0.03); // ağız halkası
    const c = back.reduce((acc, v) => [acc[0] + v[0], acc[1] + v[1], acc[2] + v[2]], [0, 0, 0]).map((v) => v / back.length);
    const r = Math.max(0.25, Math.max(...back.map((v) => Math.hypot(v[0] - c[0], v[1] - c[1]))) * 0.8);
    out.push({ p: new THREE.Vector3(c[0], c[1], zMax), r });
  }
  if (!out.length) out.push({ p: new THREE.Vector3(0, b.max.y * 0.25, b.max.z), r: 0.5 });
  return out;
}

const FACE_R = 0.6; // motor yüzü yarıçapı (ağız yarıçapına oranla)
function buildFlames(g, m, lift) {
  // Her motor ağzında Gezgin'in afterburner alevi (engine-flame.js)
  // Motor ağzının içi: koyu motor yüzü (içinden gökyüzü görünmesin); ağız çemberinin içinde, ağza yakın
  const faceMat = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.8, metalness: 0.2, side: THREE.DoubleSide });
  for (const n of m.nozzles) {
    const face = new THREE.Mesh(new THREE.CircleGeometry(n.r * FACE_R, 14), faceMat);
    face.position.set(n.p.x, n.p.y - lift, n.p.z - 0.2);
    g.add(face);
  }
  const list = m.nozzles.map((n) => {
    const f = makeEngineFlame(n.r, 0.82); // jetlerde dış alev biraz daha ince
    f.group.position.set(n.p.x, n.p.y - lift, n.p.z - 0.05);
    g.add(f.group);
    return f;
  });
  /** throttle 0..1 */
  return (throttle, dt) => { for (const f of list) f.update(throttle, dt); };
}

/** Bir jet modelini yükler; ölçeklenmiş, ortalanmış geometri ve ölçüleri verir. */
async function loadJet(def) {
  const res = await fetch(encodeURI(DIR + def.file + '.obj'));
  if (!res.ok) throw new Error(res.status + ' ' + def.file);
  const mats = parseObj(await res.text());
  const glassArr = mats.Window || [];
  const bodyArr = Object.entries(mats).filter(([k]) => k !== 'Window').flatMap(([, a]) => a);
  const mk = (arr) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); return g; };
  const body = mk(bodyArr), glass = mk(glassArr);
  // Model X ekseni boyunca uzanıyor. Burun hangi uçta? Kokpit camı burun tarafındadır.
  body.computeBoundingBox();
  const bb = body.boundingBox, cx = (bb.min.x + bb.max.x) / 2;
  let wx = 0;
  for (let i = 0; i < glassArr.length; i += 3) wx += glassArr[i];
  const noseMinusX = glassArr.length ? wx / (glassArr.length / 3) < cx : true;
  // Burun -Z olacak şekilde döndür, boyunu ayarla, ortala; düşük poligonlu: keskin yüz normalleri
  const k = def.length / (bb.max.x - bb.min.x);
  for (const g of [body, glass]) {
    g.translate(-cx, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    g.rotateY(noseMinusX ? -Math.PI / 2 : Math.PI / 2);
    g.scale(k, k, k);
    g.computeVertexNormals();
  }
  body.computeBoundingBox();
  const b = body.boundingBox;
  return { body, glass, nozzles: def.nozzles ? def.nozzles.map((n) => ({ p: new THREE.Vector3(n.x, n.y, n.z), r: n.r })) : findNozzles(body, b), span: b.max.x - b.min.x, len: b.max.z - b.min.z, height: b.max.y, zMin: b.min.z, zMax: b.max.z };
}

/**
 * Menteşeli yüzey: a→b menteşe çizgisi, plaka menteşeden geriye (aft) uzanır.
 * axis 'x': yatay yüzey (dönüş rotation.x; + = arka kenar aşağı), 'y': dikey yüzey (rotation.y; + = arka kenar sağa).
 * Döner: dönen iç grup.
 */
function hingedPlate(parent, a, b, chord, thick, mat, axis) {
  const hingeDir = b.clone().sub(a).normalize();
  let aft = new THREE.Vector3(0, 0, 1).addScaledVector(hingeDir, -hingeDir.z).normalize();
  const basis = new THREE.Matrix4();
  if (axis === 'x') basis.makeBasis(hingeDir, aft.clone().cross(hingeDir).normalize(), aft);
  else basis.makeBasis(hingeDir.clone().cross(aft).normalize(), hingeDir, aft);
  const outer = new THREE.Group();
  outer.position.copy(a).add(b).multiplyScalar(0.5);
  outer.quaternion.setFromRotationMatrix(basis);
  const inner = new THREE.Group();
  const len = a.distanceTo(b);
  const geo = axis === 'x' ? new THREE.BoxGeometry(len, thick, chord) : new THREE.BoxGeometry(thick, len, chord);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.z = chord / 2;
  mesh.castShadow = true;
  inner.add(mesh);
  outer.add(inner);
  parent.add(outer);
  return inner;
}

function buildJetSurfaces(g, bodyMat, m) {
  const mesh = g.children.find((c) => c.isMesh);
  g.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  const hit = (o, d) => { ray.set(o, d); const h = ray.intersectObject(mesh, false); return h.length ? h[0].point : null; };
  const DOWN = new THREE.Vector3(0, -1, 0), UP = new THREE.Vector3(0, 1, 0), LEFT = new THREE.Vector3(-1, 0, 0);
  const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
  // x istasyonunda yatay yüzeyin orta yüksekliği (üst ve alt yüzeyin ortası) ya da null
  const midY = (x, z) => { const t = hit(v3(x, 20, z), DOWN); if (!t) return null; const b = hit(v3(x, -20, z), UP); return b ? (t.y + b.y) / 2 : t.y; };
  const STEP = 0.06, zA = m.zMin, zB = m.zMax + 0.5;
  // Kanat: önden arkaya taranır, ilk dolu bölgenin sonu arka kenardır
  const wingTE = (x) => {
    let z = zA; while (z < zB && midY(x, z) === null) z += STEP;
    if (z >= zB) return null;
    while (z < zB && midY(x, z) !== null) z += STEP;
    return { z: z - STEP, y: midY(x, z - STEP) };
  };
  // Yatay kuyruk: arkadan öne taranır; kanattan bir boşlukla ayrılıyorsa yatay kuyruktur
  const tailTE = (x) => {
    let z = zB; while (z > zA && midY(x, z) === null) z -= STEP;
    if (z <= zA) return null;
    const te = { z, y: midY(x, z) };
    let zz = z; while (zz > zA && midY(x, zz) !== null) zz -= STEP;
    const w = wingTE(x);
    return w && w.z < zz - 0.3 ? te : null;
  };
  const hs = m.span / 2;
  let tipX = 0; for (let x = hs; x > 0; x -= 0.05) if (wingTE(x)) { tipX = x; break; }
  let stIn = null, stOut = null;
  for (let x = 0.5; x < hs; x += 0.1) if (tailTE(x)) { if (stIn === null) stIn = x; stOut = x; }
  const out = { brakes: [] };
  const CH = 0.7, BACK = 0.66, TH = 0.06; // plaka derinliği, kenardan içeri payı (arka kenarla hizalı), kalınlık
  const surf = (x0, x1, fn, side) => {
    const p0 = fn(x0), p1 = fn(x1);
    if (!p0 || !p1) return null;
    const a = v3(side * x0, p0.y, p0.z - BACK), b = v3(side * x1, p1.y, p1.z - BACK);
    return side > 0 ? hingedPlate(g, a, b, CH, TH, bodyMat, 'x') : hingedPlate(g, b, a, CH, TH, bodyMat, 'x');
  };
  if (tipX > 2) {
    const x0 = Math.max(tipX * 0.5, stOut ? stOut + 0.3 : 0), x1 = tipX * 0.88;
    if (x1 - x0 > 0.6) { const L = surf(x0, x1, wingTE, -1), R = surf(x0, x1, wingTE, 1); if (L && R) out.ailerons = [L, R]; }
  }
  if (stIn !== null && stOut - stIn > 0.6) {
    const x0 = stIn + 0.2, x1 = stOut - 0.15;
    const L = surf(x0, x1, tailTE, -1), R = surf(x0, x1, tailTE, 1);
    if (L && R) out.elevators = [L, R];
  }
  // Dikey kuyruk(lar): yandan atılan ışınla; arkadan öne taranır
  const finAt = (y, side) => {
    for (let z = zB; z > 0; z -= STEP) {
      const o = v3(side * 20, y, z), d = side > 0 ? LEFT : LEFT.clone().negate();
      const p = hit(o, d); if (!p) continue;
      // Öbür yüz: ortadan dışa doğru atılan ışınla (kuyruk kalınlığının ortası)
      const q = hit(v3(0, y, z), d.clone().negate());
      const ok = q && Math.abs(q.x - p.x) < 0.6;
      return { x: ok ? (p.x + q.x) / 2 : p.x - side * 0.06, y, z };
    }
    return null;
  };
  const H = m.height - LIFT;
  const rud = [];
  for (const side of [1, -1]) {
    const lo = finAt(H * 0.5, side), hi = finAt(H * 0.88, side);
    if (!lo || !hi) continue;
    if (Math.abs(lo.x) < 0.3) { if (side > 0) rud.push(hingedPlate(g, v3(0, lo.y, lo.z - 0.56), v3(0, hi.y, hi.z - 0.56), 0.6, TH, bodyMat, 'y')); continue; }
    rud.push(hingedPlate(g, v3(lo.x, lo.y, lo.z - 0.56), v3(hi.x, hi.y, hi.z - 0.56), 0.6, TH, bodyMat, 'y'));
  }
  if (rud.length) out.rudders = rud;
  // Hava freni: kokpitin gerisinde gövde sırtında, öndeki menteşeden yukarı açılan panel
  const z0 = -0.02 * m.len, z1 = z0 + Math.min(2.4, 0.15 * m.len);
  const t0 = hit(v3(0, 20, z0), DOWN), t1 = hit(v3(0, 20, z1), DOWN);
  if (t0 && t1) {
    const w = 0.55;
    const y = Math.max(t0.y, t1.y) + 0.04;
    out.brakes.push(hingedPlate(g, v3(-w, y, z0), v3(w, y, z0), z1 - z0, TH, bodyMat, 'x'));
  }
  return out;
}

function buildJetModel(def, m) {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.45, metalness: 0.35, flatShading: true, side: THREE.DoubleSide });
  const glass = new THREE.MeshStandardMaterial({ color: 0x18242e, roughness: 0.08, metalness: 0.6, flatShading: true, side: THREE.DoubleSide });
  // Gövdenin altı y = 0: kök gövdenin biraz üstünde (ağırlık merkezi), model LIFT kadar aşağıda
  const lift = LIFT;
  for (const [geo, mat] of [[m.body, body], [m.glass, glass]]) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.y = -lift;
    g.add(mesh);
  }
  const pivotOf = (x, y, z) => { const p = new THREE.Group(); p.position.set(x, y, z); g.add(p); return p; };

  const metal = new THREE.MeshStandardMaterial({ color: 0xb4b9be, roughness: 0.4, metalness: 0.6, flatShading: true });
  const tire = new THREE.MeshStandardMaterial({ color: 0x1f2124, roughness: 0.9, flatShading: true });
  const legs = [], wheels = [];
  const add = (geo, mat, parent, x, y, z, rz = 0) => {
    const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.rotation.z = rz; o.castShadow = true; parent.add(o); return o;
  };
  // Gövdenin alt yüzeyi (ışınla): dikme tam gövdeye bağlansın, kapaklar yüzeye otursun
  g.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(), bodyMesh = g.children[0];
  const bottomAt = (x, z) => { ray.set(new THREE.Vector3(x, -20, z), new THREE.Vector3(0, 1, 0)); const h = ray.intersectObject(bodyMesh, false); return h.length ? h[0].point.y : -lift; };
  const doors = [];
  const doorMat = body;
  const makeLeg = (x, z, axis, dir, delay, wr) => {
    const yb = Math.min(bottomAt(x, z), -lift + 1.2);
    const p = pivotOf(x, yb + 0.05, z);
    const len = GEAR_LEN + (yb + 0.05 - (-lift + 0.15)) + 0.15 - wr; // tekerlek teması her zaman aynı yükseklikte
    // Takım yuvası kapağı: takım inikken yana açık (dikey) durur, toplanınca gövdenin altını kapatır
    // Ana takım gövde ortasına doğru (dir yönünde) katlanır: kapak dış kenardan menteşeli, içe doğru uzanır.
    // Burun takımı öne katlanır: kapak sağ kenardan menteşeli, sola doğru uzanır.
    const e = axis === 'z' ? dir : -1;                       // kapağın menteşeden uzandığı yön (±x)
    const bayW = axis === 'z' ? 0.8 : 0.42, bayL = axis === 'z' ? 1.1 : 1.5;
    const hinge = new THREE.Group();
    hinge.position.set(x - e * (axis === 'z' ? 0.25 : 0.21), yb - 0.01, z + (axis === 'z' ? 0 : -0.55));
    const door = new THREE.Mesh(new THREE.BoxGeometry(bayW, 0.04, bayL), doorMat);
    door.position.x = e * bayW / 2;
    door.castShadow = true;
    hinge.add(door); g.add(hinge);
    doors.push({ hinge, e, delay });
    add(new THREE.CylinderGeometry(0.07, 0.07, len, 6), metal, p, 0, -len / 2, 0);
    const wheel = new THREE.Group(); wheel.position.y = -len; p.add(wheel);
    add(new THREE.CylinderGeometry(wr, wr, 0.28, 12), tire, wheel, 0, 0, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(wr * 0.45, wr * 0.45, 0.3, 8), metal, wheel, 0, 0, 0, Math.PI / 2);
    wheels.push(wheel);
    legs.push({ pivot: p, axis, dir, delay });
  };
  g.userData.doors = doors;
  const { mainZ, noseZ, mainX } = gearOf(m);
  makeLeg(-mainX, mainZ, 'z', 1, 0, 0.38);
  makeLeg(mainX, mainZ, 'z', -1, 0, 0.38);
  makeLeg(0, noseZ, 'x', 1, 0.3, 0.3);

  // Kumanda yüzeyleri ve hava freni: modelde ayrı parça olmadığından gövdeye ışın atılarak kanat / kuyruk
  // arka kenarları bulunur ve oraya menteşeli ince plakalar eklenir
  const dummy = () => { const o = new THREE.Object3D(); g.add(o); return o; };
  const pilot = dummy();
  const S = buildJetSurfaces(g, body, m);
  return {
    updateFlames: buildFlames(g, m, lift),
    nozzles: m.nozzles, // motor ağızları (alev konumu)
    group: g, prop: dummy(), legs, wheels, pilot, doors,
    ailerons: S.ailerons || [dummy(), dummy()], elevators: S.elevators || [dummy(), dummy()], rudder: S.rudders || dummy(), brakes: S.brakes,
  };
}

function jetConfig(def, m) {
  const build = () => buildJetModel(def, m);
  const lift = LIFT, { mainZ, noseZ, mainX } = gearOf(m);
  const MAIN_Y = -lift - GEAR_LEN, MAIN_Z = mainZ, TAIL_Y = MAIN_Y, TAIL_Z = noseZ;
  const groundHeight = (phi) => -MAIN_Y * Math.cos(phi) + MAIN_Z * Math.sin(phi);
  const f = FLIGHT[def.id];
  const VMAX = f.VMAX, ACCEL = f.ACCEL;
  const hs = m.span / 2, top = m.height - lift;
  const P = (x, y, z, label) => ({ p: new THREE.Vector3(x, y, z), label });
  const PROBES = [
    P(0, 0, m.zMin, 'burun'), P(0, -lift + 0.2, m.zMin * 0.5, 'gövde'), P(0, -lift + 0.2, 0, 'gövde'), P(0, -lift + 0.2, m.zMax * 0.7, 'gövde'),
    P(hs * 0.95, -lift + 0.4, m.zMax * 0.25, 'kanat'), P(-hs * 0.95, -lift + 0.4, m.zMax * 0.25, 'kanat'),
    P(hs * 0.5, -lift + 0.3, m.zMax * 0.1, 'kanat'), P(-hs * 0.5, -lift + 0.3, m.zMax * 0.1, 'kanat'),
    P(0, -lift + 0.3, m.zMax, 'kuyruk'), P(0, top * 0.95, m.zMax * 0.8, 'kuyruk'), P(0, -lift + 1.6, m.zMin * 0.35, 'kokpit'),
  ];
  const COLLIDERS = [];
  for (let z = m.zMin * 0.85; z <= m.zMax * 0.9; z += 2.2) COLLIDERS.push([0, z, 1.1]);
  for (const x of [hs * 0.3, hs * 0.55, hs * 0.8]) COLLIDERS.push([x, m.zMax * 0.25, 0.9], [-x, m.zMax * 0.25, 0.9]);
  return {
    ...KARTAL,
    name: def.name, jet: true, build, camDistance: 26, EXIT_X: hs + 1.5,
    VMAX, ACCEL, DRAG_K: ACCEL / (VMAX * VMAX), V_FLY: 34, V_ROTATE: 52,
    PITCH_RATE: 1.15, ROLL_RATE: f.ROLL_RATE, YAW_RATE: 0.4, TURN_RATE: f.TURN_RATE,
    STEER_RATE: 0.8, BRAKE: 14, CLIMB_LOSS: 7,
    GEAR_H: -MAIN_Y, CG_SHIFT: 0, MAIN_Y, MAIN_Z, MAIN_X: mainX, TAIL_Y, TAIL_Z, GROUND_PITCH: 0,
    PROBES, COLLIDERS, groundHeight,
  };
}

/** Tüm jetleri yükler: { id: cfg }. Yüklenemeyen jet listede olmaz. */
export async function loadJetConfigs() {
  const out = {};
  await Promise.all(JETS.map(async (def) => {
    try { out[def.id] = jetConfig(def, await loadJet(def)); } catch (e) { console.warn('Jet modeli yüklenemedi:', def.file, e); }
  }));
  return out;
}
