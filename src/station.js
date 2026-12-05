import * as THREE from 'three';
import { buildInterior } from './station-interior.js';

// Yörünge istasyonu: gezegenin çevresinde dairesel yörüngede ("rayda") döner. Araç dilinde (STYLE_GUIDE):
// krem gövde modülleri, turuncu şeritler, koyu arduvaz kafes ve kenetlenme kapısı, turkuaz güneş panelleri.
// Model yerel ekseni: −Z = gidiş yönü (kenetlenme kapısı öndedir), +Y = gezegenden dışarı.

// Ölçek: model aşağıda küçük birimlerle çizilir ve bu katla büyütülür (içinde yürünebilsin: ana modül iç çapı ~15 m)
export const STATION_SCALE = 2.5;
export const PORT_Z = -15 * STATION_SCALE; // kenetlenme kapısının ağzı (yerel z, metre)

const C = { hull: 0xe9e3d3, wing: 0xd4cdbb, accent: 0xdf6a2e, dark: 0x3b3f46, mid: 0x55585c, panel: 0x3f6f8f, glass: 0x5fa8c8 };

function buildModel() {
  const root = new THREE.Group();
  const g = new THREE.Group();
  g.scale.setScalar(STATION_SCALE);
  root.add(g);
  const m = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.6, metalness: 0.15, ...extra });
  const M = {
    hull: m(C.hull), wing: m(C.wing), accent: m(C.accent), dark: m(C.dark, { metalness: 0.35, roughness: 0.55 }), mid: m(C.mid, { metalness: 0.3 }),
    panel: m(C.panel, { roughness: 0.3, metalness: 0.4 }), glass: m(C.glass, { roughness: 0.15, metalness: 0.5 }),
  };
  const add = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.rotation.set(rx, ry, rz);
    o.castShadow = o.receiveShadow = true; g.add(o); return o;
  };
  // Tüpler uçları açık çizilir (iç kapaklar içeriden duvar gibi görünmesin); dışta kalan yüzeyler halka/disk kapaklarla kapanır
  const tubeZ = (r, len, z, mat, seg = 8) => add(new THREE.CylinderGeometry(r, r, len, seg, 1, true), mat, 0, 0, z, Math.PI / 2);
  const capZ = (r0, r1, z, dir, mat, seg = 8) => { // dir: +1 kapak +Z'ye bakar, −1 −Z'ye
    const geo = r0 > 0 ? new THREE.RingGeometry(r0, r1, seg, 1, Math.PI / 2) : new THREE.CircleGeometry(r1, seg, Math.PI / 2);
    return add(geo, mat, 0, 0, z, 0, dir > 0 ? 0 : Math.PI, 0);
  };
  const band = (r, rTube, len, z, mat) => { tubeZ(r, len, z, mat); capZ(rTube, r, z - len / 2, -1, mat); capZ(rTube, r, z + len / 2, 1, mat); };
  // Ana gövde: üç modül, aralarda koyu bağlantı halkaları ve turuncu şeritler
  tubeZ(3, 9, 0, M.hull);
  capZ(2.55, 3, -4.5, -1, M.hull); capZ(2.55, 3, 4.5, 1, M.hull);
  band(3.05, 3, 0.6, -2.5, M.accent);
  tubeZ(2.55, 1.2, -5.1, M.dark);
  tubeZ(2.6, 7, -9.2, M.wing);
  capZ(2.55, 2.6, -5.7, 1, M.wing); capZ(1.5, 2.6, -12.7, -1, M.wing);
  band(2.65, 2.6, 0.5, -10.6, M.accent);
  tubeZ(2.55, 1.2, 5.1, M.dark);
  tubeZ(3.2, 8, 9.6, M.hull);
  capZ(2.55, 3.2, 5.6, -1, M.hull); capZ(0, 3.2, 13.6, 1, M.hull);
  band(3.25, 3.2, 0.6, 12.2, M.accent);
  // Pencere şeridi (ön modül)
  for (let k = 0; k < 6; k++) add(new THREE.BoxGeometry(0.9, 0.12, 0.6), M.glass, 0, 2.6, -11.6 + k * 1.15);
  // Kenetlenme kapısı (öne, −Z): koyu boyun, turuncu halka, kılavuz ışıkları
  tubeZ(1.5, 2, -13.7, M.dark);
  capZ(0, 1.5, -14.7, -1, M.dark); // kapının ağzı
  add(new THREE.TorusGeometry(1.55, 0.22, 6, 16), M.accent, 0, 0, -14.75);
  const lightMat = new THREE.MeshStandardMaterial({ color: 0x2c3a2a, emissive: 0x6dff8a, emissiveIntensity: 2, flatShading: true });
  const lights = [];
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + Math.PI / 4;
    lights.push(add(new THREE.OctahedronGeometry(0.22, 0), lightMat, Math.cos(a) * 2.1, Math.sin(a) * 2.1, -14.6));
  }
  // Kafes kiriş (yanlara; gövdenin içinden geçmez, iç mekân boş kalsın) ve güneş panelleri
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(14.9, 0.7, 0.7), M.dark, sx * 10.45, 0, 1.5);
  for (const sx of [-1, 1]) {
    for (const dz of [-3.2, 3.2]) {
      const x = sx * 11.5;
      add(new THREE.BoxGeometry(12, 0.18, 5.4), M.mid, x, 0, 1.5 + dz);   // çerçeve
      add(new THREE.BoxGeometry(11.4, 0.22, 4.8), M.panel, x, 0, 1.5 + dz); // hücreler
      for (let c = -2; c <= 2; c++) add(new THREE.BoxGeometry(0.12, 0.26, 4.8), M.mid, x + c * 2.3, 0, 1.5 + dz); // hücre çizgileri
    }
    add(new THREE.BoxGeometry(0.9, 0.9, 0.9), M.accent, sx * 17.3, 0, 1.5); // kiriş ucu
  }
  // Isı yayıcılar (üst/alt, krem), anten çanağı ve seyir ışıkları
  for (const sy of [-1, 1]) add(new THREE.BoxGeometry(2.2, 0.12, 6), M.wing, 0, sy * 4.6, 9.6);
  for (const sy of [-1, 1]) add(new THREE.BoxGeometry(0.3, 1.5, 0.3), M.dark, 0, sy * 3.8, 9.6);
  add(new THREE.CylinderGeometry(0.12, 0.12, 3, 5), M.dark, 0, 4.2, -1);
  add(new THREE.SphereGeometry(1.3, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2.4), M.hull, 0, 5.6, -1, Math.PI, 0, 0);
  const navR = new THREE.MeshStandardMaterial({ color: 0x401010, emissive: 0xff3b30, emissiveIntensity: 2.5, flatShading: true });
  const navG = new THREE.MeshStandardMaterial({ color: 0x103018, emissive: 0x4dff6a, emissiveIntensity: 2.5, flatShading: true });
  add(new THREE.OctahedronGeometry(0.35, 0), navR, -17.9, 0, 1.5);
  add(new THREE.OctahedronGeometry(0.35, 0), navG, 17.9, 0, 1.5);
  // Yörünge topu: orta modülün altında, gezegene bakan kule. pivot döner (namlu yerelde −Y'ye bakar)
  add(new THREE.CylinderGeometry(0.75, 0.9, 0.7, 8), M.dark, 0, -3.05, -1);
  add(new THREE.CylinderGeometry(0.95, 0.95, 0.12, 8), M.accent, 0, -3.35, -1);
  const pivot = new THREE.Group(); pivot.position.set(0, -3.55, -1); g.add(pivot);
  const padd = (geo, mat, y) => { const o = new THREE.Mesh(geo, mat); o.position.y = y; o.castShadow = o.receiveShadow = true; pivot.add(o); return o; };
  padd(new THREE.SphereGeometry(0.6, 8, 6), M.hull, 0);
  padd(new THREE.CylinderGeometry(0.26, 0.32, 3.2, 8), M.hull, -1.9);
  padd(new THREE.CylinderGeometry(0.34, 0.34, 0.25, 8), M.accent, -1.0);
  padd(new THREE.CylinderGeometry(0.34, 0.34, 0.25, 8), M.accent, -2.4);
  padd(new THREE.CylinderGeometry(0.38, 0.3, 0.6, 8), M.dark, -3.7);
  const muzzle = new THREE.Object3D(); muzzle.position.y = -4.1; pivot.add(muzzle);
  return { group: root, lights, lightMat, navMats: [navR, navG], cannon: { pivot, muzzle } };
}

// Çarpışma: yerel uzayda küreler (gövde) ve kutular (kiriş, paneller)
const SPHERES = [[0, -4.2, -1, 1.1], [0, 0, -12.2, 2.9], [0, 0, -8.5, 2.9], [0, 0, -4.5, 3.1], [0, 0, 0, 3.2], [0, 0, 4.5, 3.2], [0, 0, 9, 3.4], [0, 0, 12.5, 3.4]]; // kapı boynu küre değil: burun kapıya girebilsin
const BOXES = [[0, 0, 1.5, 17.9, 0.5, 0.5], [11.5, 0, 1.5, 6.1, 0.3, 6], [-11.5, 0, 1.5, 6.1, 0.3, 6]]; // merkez + yarı boyutlar
for (const s of SPHERES) for (let i = 0; i < 4; i++) s[i] *= STATION_SCALE; // çizim biriminden metreye
for (const b of BOXES) for (let i = 0; i < 6; i++) b[i] *= STATION_SCALE;

const _l = new THREE.Vector3(), _n = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();

export class Station {
  /** parent: gezegene bağlı dünya grubu; planeNormal: yörünge düzleminin normali; alt: deniz seviyesinden yükseklik */
  constructor(parent, planet, { alt = 1800, planeNormal, startDir }) {
    this.name = 'Ares Uydusu';
    this.planet = planet;
    this.r = planet.radius + alt;
    this.alt = alt;
    this.n = planeNormal.clone().normalize();
    this.e1 = startDir.clone().addScaledVector(this.n, -startDir.dot(this.n)).normalize();
    this.e2 = new THREE.Vector3().crossVectors(this.n, this.e1);
    this.speed = 550 / 3.6; // km/sa (yörünge hızı irtifaya bağlı değil)
    this.omega = this.speed / this.r;
    this.theta = 0;
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    const model = buildModel();
    this.model = model.group;
    this.lights = model.lights;
    this.lightMat = model.lightMat;
    this.navMats = model.navMats;
    this.cannon = model.cannon; // yörünge topu: { pivot, muzzle }
    this.interior = buildInterior(this.model); // iç mekân (metre, istasyonun yerel ekseninde)
    parent.add(this.model);
    // Yörünge çizgisi (yörünge görünümünde)
    const pts = [];
    for (let i = 0; i < 256; i++) { const a = (i / 256) * Math.PI * 2; pts.push(this.e1.clone().multiplyScalar(Math.cos(a) * this.r).addScaledVector(this.e2, Math.sin(a) * this.r)); }
    this.orbitLine = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xdf6a2e, transparent: true, opacity: 0.8, depthTest: true }));
    this.orbitLine.visible = false;
    this.orbitLine.frustumCulled = false;
    parent.add(this.orbitLine);
    // Uzaktan görünen işaret (yörünge görünümünde istasyon çok küçük kalır)
    this.marker = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: 0xdf6a2e, fog: false }));
    this.marker.visible = false;
    parent.add(this.marker);
    this._t = 0;
    this.update(0);
  }

  /** Gidiş yönü, yukarı ve yan eksenler (dünya, gezegen çerçevesi) */
  update(dt) {
    this._t += dt;
    this.theta += this.omega * dt;
    const c = Math.cos(this.theta), s = Math.sin(this.theta);
    this.position.copy(this.e1).multiplyScalar(c * this.r).addScaledVector(this.e2, s * this.r);
    this.velocity.copy(this.e1).multiplyScalar(-s * this.speed).addScaledVector(this.e2, c * this.speed);
    // Yönelim: −Z gidiş yönü, +Y dışarı
    _y.copy(this.position).normalize();
    _z.copy(this.velocity).normalize().negate();
    _x.crossVectors(_y, _z).normalize();
    _m.makeBasis(_x, _y, _z);
    this.model.quaternion.setFromRotationMatrix(_m);
    this.model.position.copy(this.position);
    // Işıklar: kılavuz ışıkları sırayla, seyir ışıkları yanıp söner
    const k = Math.floor(this._t * 2) % 4;
    this.lights.forEach((l, i) => l.scale.setScalar(i === k ? 1.4 : 0.8));
    const blink = (this._t % 1.6) < 0.25 ? 3 : 0.4;
    for (const nm of this.navMats) nm.emissiveIntensity = blink;
  }

  /** Kenetlenme kapısının dünya konumu ve dışa bakan yönü */
  portWorld(outPos, outDir) {
    if (outPos) outPos.set(0, 0, PORT_Z).applyQuaternion(this.model.quaternion).add(this.position);
    if (outDir) outDir.set(0, 0, -1).applyQuaternion(this.model.quaternion);
  }

  /**
   * Araçla temas (gezegen çerçevesinde konum/hız). Yavaş temasta araç itilir ve istasyonla aynı hıza yaklaşır;
   * hızlı çarpmada 'crash' döner. Temas yoksa null.
   */
  contact(pos, vel, radius = 2.5) {
    _l.copy(pos).sub(this.position).applyQuaternion(_q.copy(this.model.quaternion).invert());
    if (_l.length() > 40 * STATION_SCALE) return null;
    let depth = 0;
    for (const [x, y, z, r] of SPHERES) {
      _x.set(_l.x - x, _l.y - y, _l.z - z);
      const d = _x.length(), pen = r + radius - d;
      if (pen > depth) { depth = pen; _n.copy(_x).normalize(); }
    }
    for (const [x, y, z, hx, hy, hz] of BOXES) {
      const dx = _l.x - x, dy = _l.y - y, dz = _l.z - z;
      const px = hx + radius - Math.abs(dx), py = hy + radius - Math.abs(dy), pz = hz + radius - Math.abs(dz);
      if (px <= 0 || py <= 0 || pz <= 0) continue;
      const pen = Math.min(px, py, pz);
      if (pen > depth) { depth = pen; _n.set(pen === px ? Math.sign(dx) : 0, pen === py ? Math.sign(dy) : 0, pen === pz ? Math.sign(dz) : 0); }
    }
    if (depth <= 0) return null;
    _n.applyQuaternion(this.model.quaternion); // dünya normali
    const rel = _x.copy(vel).sub(this.velocity);
    const vn = rel.dot(_n);
    if (vn < -12) return 'crash';
    pos.addScaledVector(_n, depth);
    if (vn < 0) rel.addScaledVector(_n, -vn * 1.25); // hafif sekme
    rel.multiplyScalar(0.9);                         // sürtünme
    vel.copy(this.velocity).add(rel);
    return 'touch';
  }
}
