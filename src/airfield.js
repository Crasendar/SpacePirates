import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { surfaceTexture2D, SURF } from './textures.js';
import { buildYards } from './yards.js';

// Havaalanı yapıları: kemer çatılı hangar (içinde uçak çağırma terminali), helikopter pisti işaretleri,
// rüzgâr tulumu. Stil: Valheim benzeri stilize low-poly + hafif bilim kurgu (sade metal, turuncu vurgu,
// camgöbeği ekran ışığı). Zemin betonları runway.js'te.

const METAL = 0xffffff;      // metal dokusunun kendi rengi
const METAL_IN = 0xe2e5e8;   // iç yüz hafif koyu
const RIB = 0x58626b;
const ACCENT = 0xb8743a;     // turuncu vurgu
const FRAME = 0x3d444b;

/** Düz gölgeli geometri kurucu: dörtgen, kutu, üçgen yelpazesi. Köşeler [x, y, z]. */
class Builder {
  constructor() { this.pos = []; this.uv = []; this.col = []; }
  tri(a, b, c, out, ua = [0, 0], ub = [0, 0], uc = [0, 0], color = 0xffffff) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) { [b, c] = [c, b]; [ub, uc] = [uc, ub]; }
    const cl = new THREE.Color(color);
    for (const [p, u] of [[a, ua], [b, ub], [c, uc]]) { this.pos.push(...p); this.uv.push(...u); this.col.push(cl.r, cl.g, cl.b); }
  }
  quad(a, b, c, d, out, uvs = [[0, 0], [0, 0], [0, 0], [0, 0]], color) {
    this.tri(a, b, c, out, uvs[0], uvs[1], uvs[2], color);
    this.tri(a, c, d, out, uvs[0], uvs[2], uvs[3], color);
  }
  box(cx, cy, cz, sx, sy, sz, color) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], undefined, color);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], undefined, color);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], undefined, color);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], undefined, color);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], undefined, color);
    this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], undefined, color);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

/** Pist koordinatındaki (s, b) noktada yerel çerçeve: y = yukarı, z = pistten uzağa, x = y × z. */
function frameAt(rw, s, b, zDir = null) {
  const up = rw.dirAt(s, rw.side * b);
  const pos = up.clone().multiplyScalar(rw.R + rw.H);
  const z = zDir ? zDir.clone() : rw.B.clone().multiplyScalar(rw.side);
  z.addScaledVector(up, -z.dot(up)).normalize();
  const x = new THREE.Vector3().crossVectors(up, z);
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, up, z));
  const at = (lx, ly, lz) => pos.clone().addScaledVector(x, lx).addScaledVector(up, ly).addScaledVector(z, lz);
  return { pos, up, x, z, q, at };
}

const place = (obj, f) => { obj.position.copy(f.pos); obj.quaternion.copy(f.q); return obj; };

// ---------------- Hangar ----------------
// Yerel ölçüler: genişlik 28 m (x), derinlik 22 m (z: -11 ön/açık, +11 arka), yükseklik 9 m.
const HANGAR_LIGHT = 25; // hangar içi lamba gücü (gece)
const HA = 14, HB = 9, HT = 0.3, HD = 11, SEG = 10;

function ellipse(a, b, th) { return [a * Math.cos(th), b * Math.sin(th)]; }

function hangarGeometry() {
  const shell = new Builder(); // metal dokulu yüzeyler
  const trim = new Builder();  // düz renkli parçalar
  // Kemer: tabandan (y = -0.5, zemine gömülü) yarım elips boyunca
  const prof = (a, b) => {
    const pts = [[a, -0.5]];
    for (let i = 0; i <= SEG; i++) pts.push(ellipse(a, b, (i / SEG) * Math.PI));
    pts.push([-a, -0.5]);
    return pts;
  };
  const outer = prof(HA, HB), inner = prof(HA - HT, HB - HT);
  let arc = 0;
  for (let i = 0; i < outer.length - 1; i++) {
    const [x0, y0] = outer[i], [x1, y1] = outer[i + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const out = [mx / (HA * HA), Math.max(my, 0) / (HB * HB), 0];
    if (i === 0 || i === outer.length - 2) { out[0] = Math.sign(mx); out[1] = 0; }
    // Olukların kemer boyunca uzaması için: u = z, v = kemer uzunluğu
    const uv = [[-HD / 2, arc / 2], [-HD / 2, (arc + len) / 2], [HD / 2, (arc + len) / 2], [HD / 2, arc / 2]];
    shell.quad([x0, y0, -HD], [x1, y1, -HD], [x1, y1, HD], [x0, y0, HD], out, uv, METAL);
    const [ix0, iy0] = inner[i], [ix1, iy1] = inner[i + 1];
    shell.quad([ix0, iy0, -HD], [ix1, iy1, -HD], [ix1, iy1, HD], [ix0, iy0, HD], out.map((v) => -v), uv, METAL_IN);
    // Ön ve arka kenar kalınlığı
    for (const z of [-HD, HD]) trim.quad([x0, y0, z], [x1, y1, z], [ix1, iy1, z], [ix0, iy0, z], [0, 0, Math.sign(z)], undefined, z < 0 ? ACCENT : RIB);
    // Dış kaburgalar (her 2.75 m): koyu, hafif kabarık bant
    for (let k = 1; k < 8; k++) {
      const z = -HD + (2 * HD * k) / 8, e = 0.12, w = 0.18;
      const lift = (x, y) => { const l = Math.hypot(x / HA, y / HB) || 1; return [x + (x / HA / l) * e * 2, y + (Math.max(y, 0) / HB / l) * e * 2]; };
      const [ax, ay] = lift(x0, y0), [bx, by] = lift(x1, y1);
      trim.quad([ax, ay, z - w], [bx, by, z - w], [bx, by, z + w], [ax, ay, z + w], out, undefined, RIB);
      trim.quad([x0, y0, z - w], [x1, y1, z - w], [bx, by, z - w], [ax, ay, z - w], [0, 0, -1], undefined, RIB);
      trim.quad([x0, y0, z + w], [x1, y1, z + w], [bx, by, z + w], [ax, ay, z + w], [0, 0, 1], undefined, RIB);
    }
    // Ön çerçeve: turuncu, dışa taşan kalın kemer
    {
      const z0 = -HD - 0.35, z1 = -HD;
      const grow = (x, y) => { const l = Math.hypot(x / HA, y / HB) || 1; return [x + (x / HA / l) * 0.35, y + (Math.max(y, 0) / HB / l) * 0.35]; };
      const [ax, ay] = grow(x0, y0), [bx, by] = grow(x1, y1);
      trim.quad([ix0, iy0, z0], [ix1, iy1, z0], [bx, by, z0], [ax, ay, z0], [0, 0, -1], undefined, ACCENT);
      trim.quad([ax, ay, z0], [bx, by, z0], [bx, by, z1], [ax, ay, z1], out, undefined, ACCENT);
      trim.quad([ix0, iy0, z0], [ix1, iy1, z0], [ix1, iy1, z1], [ix0, iy0, z1], out.map((v) => -v), undefined, ACCENT);
    }
    arc += len;
  }
  // Arka duvar (iç kemer boyunca kapalı): iki yüz
  const zb = HD - 0.15;
  for (let i = 0; i < inner.length - 1; i++) {
    const [x0, y0] = inner[i], [x1, y1] = inner[i + 1];
    const uvs = [[0, 0], [x0 / 2, y0 / 2], [x1 / 2, y1 / 2], [0, 0]];
    shell.tri([0, -0.5, zb], [x0, y0, zb], [x1, y1, zb], [0, 0, -1], uvs[0], uvs[1], uvs[2], METAL_IN);
    shell.tri([0, -0.5, zb + 0.1], [x0, y0, zb + 0.1], [x1, y1, zb + 0.1], [0, 0, 1], uvs[0], uvs[1], uvs[2], METAL);
  }
  // Ön üst alın (açıklığın üstü, y > 6.6): tabela burada
  const yH = 6.6, th0 = Math.asin(yH / (HB - HT));
  for (let i = 0; i < 8; i++) {
    const a0 = th0 + ((Math.PI - 2 * th0) * i) / 8, a1 = th0 + ((Math.PI - 2 * th0) * (i + 1)) / 8;
    const p0 = ellipse(HA - HT, HB - HT, a0), p1 = ellipse(HA - HT, HB - HT, a1);
    for (const [z, dir] of [[-HD, -1], [-HD + 0.2, 1]]) {
      shell.tri([0, yH, z], [p0[0], p0[1], z], [p1[0], p1[1], z], [0, 0, dir], [0, yH / 2], [p0[0] / 2, p0[1] / 2], [p1[0] / 2, p1[1] / 2], METAL);
    }
  }
  trim.box(0, yH - 0.12, -HD + 0.1, 2 * (HA - HT) * Math.cos(th0), 0.25, 0.5, ACCENT);
  // İç: arka duvarda yatay kirişler, tavanda lamba yuvaları
  trim.box(0, 3.2, HD - 0.4, 2 * (HA - 1.6), 0.3, 0.3, FRAME);
  trim.box(0, 5.8, HD - 0.4, 2 * (HA - 4.2), 0.3, 0.3, FRAME);
  // Sandıklar ve varil benzeri bloklar (köşede, dolu bir iş alanı hissi)
  trim.box(-10.4, 0.55, 8.4, 1.1, 1.1, 1.1, 0x8a6a45);
  trim.box(-9.1, 0.5, 8.6, 1.0, 1.0, 1.0, 0x7d5f3d);
  trim.box(-9.8, 1.6, 8.5, 1.0, 1.0, 1.0, 0x8f7049);
  trim.box(10.2, 0.6, 8.8, 1.6, 1.2, 0.9, 0x5f6b54); // alet dolabı
  trim.box(10.2, 1.25, 8.8, 1.7, 0.08, 1.0, FRAME);
  return { shell: shell.build(), trim: trim.build() };
}

function signTexture(text = 'HANGAR 01') {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#2b3238'; g.fillRect(0, 0, 512, 96);
  g.fillStyle = '#b8743a'; g.fillRect(0, 0, 18, 96); g.fillRect(494, 0, 18, 96);
  g.fillStyle = '#e9e3d3'; g.font = 'bold 60px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 52, 456);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function buildTerminal() {
  const b = new Builder();
  b.box(0, 0.5, 0, 0.75, 1.0, 0.5, FRAME);          // gövde
  b.box(0, 1.0, 0, 0.85, 0.06, 0.6, 0x2a3035);       // üst kapak
  b.box(0.3, 0.2, -0.26, 0.12, 0.12, 0.04, ACCENT);   // ayak tekmeliği
  const body = new THREE.Mesh(b.build(), new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6, metalness: 0.3 }));
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.62, 0.4),
    new THREE.MeshStandardMaterial({ color: 0x163038, emissive: 0x58c8dc, emissiveIntensity: 0.9, roughness: 0.3 }),
  );
  // Ekran: kullanıcıya (−z) doğru eğik
  screen.position.set(0, 1.12, -0.05);
  screen.rotation.set(Math.PI / 2 - 0.75, Math.PI, 0);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.05), new THREE.MeshStandardMaterial({ color: 0x402010, emissive: 0xff9a40, emissiveIntensity: 1.2 }));
  lamp.position.set(-0.3, 1.06, -0.28);
  const g = new THREE.Group();
  g.add(body, screen, lamp);
  body.castShadow = true;
  body.receiveShadow = true;
  return g;
}

function buildHelipadMarks() {
  const g = new THREE.Group();
  const mat = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -16 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(6.0, 6.6, 48), mat(0xcfa443));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.12;
  g.add(ring);
  const white = mat(0xe4e0d4);
  for (const [x, z, w, d] of [[-1.7, 0, 0.9, 5.4], [1.7, 0, 0.9, 5.4], [0, 0, 2.5, 0.9]]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), white);
    p.rotation.x = -Math.PI / 2;
    p.position.set(x, 0.13, z);
    g.add(p);
  }
  // Kenar ışıkları: alçak, yeşil ışıklı küçük kutular
  const lightMat = new THREE.MeshStandardMaterial({ color: 0x1c3a22, emissive: 0x6fe07a, emissiveIntensity: 0.8 });
  const lg = new THREE.BoxGeometry(0.25, 0.18, 0.25);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const l = new THREE.Mesh(lg, lightMat);
    l.position.set(Math.cos(a) * 8.2, 0.12, Math.sin(a) * 8.2);
    g.add(l);
  }
  return g;
}

function buildWindsock() {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 6, 6), new THREE.MeshStandardMaterial({ color: 0x9aa0a4, flatShading: true, roughness: 0.5, metalness: 0.4 }));
  pole.position.y = 3;
  g.add(pole);
  const cloth = new THREE.Group(); // rüzgâra göre direk etrafında döner
  g.add(cloth);
  g.userData.cloth = cloth;
  for (let i = 0; i < 4; i++) {
    const r0 = 0.42 - i * 0.07, r1 = r0 - 0.07;
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, 0.6, 8, 1, true),
      new THREE.MeshStandardMaterial({ color: i % 2 ? 0xe4e0d4 : 0xc8642e, flatShading: true, side: THREE.DoubleSide, roughness: 0.9 }));
    seg.rotation.z = -Math.PI / 2 + 0.25; // hafif sarkık
    seg.position.set(0.35 + i * 0.6, 5.85 - i * 0.15, 0);
    cloth.add(seg);
  }
  pole.castShadow = true;
  return g;
}

const flatMat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.8, metalness: 0.05, ...extra });
const mesh = (geo, mat, x, y, z, parent) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
};

/** Gözetleme kulesi (süs): altıgen beton gövde, geniş cam kabin, çatı, anten ve dönen radar. ~20 m. */
function buildTower() {
  const g = new THREE.Group();
  const concrete = flatMat(0xc9c4b8), dark = flatMat(0x3d444b, { roughness: 0.6, metalness: 0.3 });
  const accent = flatMat(ACCENT);
  mesh(new THREE.BoxGeometry(9, 3.2, 6), concrete, 0, 1.6, 2, g);                 // alt bina
  mesh(new THREE.BoxGeometry(1.6, 2.2, 0.1), dark, 0, 1.1, -1.02, g);            // kapı
  mesh(new THREE.BoxGeometry(9.2, 0.3, 6.2), accent, 0, 3.25, 2, g);
  mesh(new THREE.CylinderGeometry(1.7, 2.1, 13, 6), concrete, 0, 9.5, 2, g);      // gövde
  mesh(new THREE.CylinderGeometry(3.4, 2.4, 1.2, 8), concrete, 0, 16.4, 2, g);    // kabin tabanı
  const glass = new THREE.MeshStandardMaterial({ color: 0x1d3a44, emissive: 0x3b8496, emissiveIntensity: 0.35, roughness: 0.15, metalness: 0.6, flatShading: true });
  mesh(new THREE.CylinderGeometry(3.7, 3.3, 2.6, 8), glass, 0, 18.3, 2, g);        // eğik camlar
  for (let i = 0; i < 8; i++) { // cam dikmeleri
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const post = mesh(new THREE.BoxGeometry(0.16, 2.7, 0.16), dark, Math.cos(a) * 3.55, 18.3, 2 + Math.sin(a) * 3.55, g);
    post.rotation.set(Math.sin(a) * 0.15, 0, -Math.cos(a) * 0.15);
  }
  mesh(new THREE.CylinderGeometry(4.0, 3.8, 0.5, 8), dark, 0, 19.85, 2, g);       // çatı
  mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.5, 5), dark, 0.8, 21.8, 2.4, g);  // anten
  const red = new THREE.MeshStandardMaterial({ color: 0x401010, emissive: 0xff3a2a, emissiveIntensity: 1.4 });
  mesh(new THREE.SphereGeometry(0.16, 6, 4), red, 0.8, 23.6, 2.4, g);
  const radar = new THREE.Group(); // dönen radar
  radar.position.set(-1.2, 20.6, 1.6);
  mesh(new THREE.BoxGeometry(2.2, 0.35, 0.12), flatMat(0xe4e0d4), 0, 0.2, 0, radar);
  mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.5, 5), dark, 0, -0.1, 0, radar);
  g.add(radar);
  g.userData.radar = radar;
  return g;
}

/** Roket fırlatma rampası: kafes servis kulesi + besleme kolları, tutucu kelepçeler, yakıt tankları. */
function buildLaunchPad() {
  const g = new THREE.Group();
  const steel = flatMat(0xb8743a, { roughness: 0.6, metalness: 0.35 }); // turuncu kafes
  const grey = flatMat(0x6b737a, { roughness: 0.55, metalness: 0.4 });
  const white = flatMat(0xe4e0d4);
  const buckets = { steel: [], grey: [], white: [] };
  const addGeo = (bucket, geo, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const cg = geo.index ? geo.toNonIndexed() : geo.clone();
    cg.deleteAttribute('uv');
    if (rx) cg.rotateX(rx);
    if (ry) cg.rotateY(ry);
    if (rz) cg.rotateZ(rz);
    cg.translate(x, y, z);
    buckets[bucket].push(cg);
  };
  // Servis kulesi: roketin 7 m yanında, 3x3 m kesitli, 30 m
  const TX = 0, TZ = 7, H = 30, hw = 1.5;
  const post = new THREE.BoxGeometry(0.28, H, 0.28);
  for (const [x, z] of [[-hw, -hw], [hw, -hw], [hw, hw], [-hw, hw]]) addGeo('steel', post, TX + x, H / 2, TZ + z);
  const bar = new THREE.BoxGeometry(hw * 2, 0.2, 0.2), barZ = new THREE.BoxGeometry(0.2, 0.2, hw * 2);
  const diag = new THREE.BoxGeometry(0.14, Math.hypot(hw * 2, 3), 0.14);
  const a = Math.atan2(hw * 2, 3);
  for (let y = 0; y <= H; y += 3) {
    addGeo('steel', bar, TX, y, TZ - hw); addGeo('steel', bar, TX, y, TZ + hw);
    addGeo('steel', barZ, TX - hw, y, TZ); addGeo('steel', barZ, TX + hw, y, TZ);
    if (y < H) {
      const k = (y / 3) % 2 ? 1 : -1; // çaprazlar kat kat yön değiştirir
      addGeo('steel', diag, TX, y + 1.5, TZ - hw, 0, 0, a * k);
      addGeo('steel', diag, TX, y + 1.5, TZ + hw, 0, 0, -a * k);
      addGeo('steel', diag, TX - hw, y + 1.5, TZ, a * k, 0, 0);
      addGeo('steel', diag, TX + hw, y + 1.5, TZ, -a * k, 0, 0);
    }
  }
  addGeo('grey', new THREE.BoxGeometry(hw * 2 + 1, 0.4, hw * 2 + 1), TX, H + 0.2, TZ);       // tepe platformu
  addGeo('grey', new THREE.CylinderGeometry(0.05, 0.05, 4, 4), TX, H + 2.4, TZ);             // paratoner
  const red = new THREE.MeshStandardMaterial({ color: 0x401010, emissive: 0xff3a2a, emissiveIntensity: 1.4 });
  mesh(new THREE.SphereGeometry(0.18, 6, 4), red, TX, H + 4.5, TZ, g);
  // Besleme kolları: kuleden rokete uzanır (roket gövdesine değmeden)
  const arm = new THREE.BoxGeometry(0.9, 0.5, 3.6), pipe = new THREE.CylinderGeometry(0.12, 0.12, 3.6, 5);
  for (const y of [9, 17, 22]) {
    addGeo('grey', arm, TX, y, TZ - hw - 1.8);
    addGeo('white', pipe, TX + 0.35, y + 0.4, TZ - hw - 1.8, Math.PI / 2);
  }
  // Tutucu kelepçeler: roketin tabanı çevresinde
  const clampGeo = new THREE.BoxGeometry(0.7, 1.1, 0.7);
  for (let i = 0; i < 4; i++) {
    const b = (i / 4) * Math.PI * 2 + Math.PI / 4;
    addGeo('grey', clampGeo, Math.cos(b) * 2.6, 0.55, Math.sin(b) * 2.6, 0, -b);
  }
  // Yakıt tankları (küresel) ve boru
  const tank = new THREE.SphereGeometry(2.4, 10, 7), leg = new THREE.BoxGeometry(0.2, 2.2, 0.2);
  for (const [x, z] of [[-14, 12], [-8.5, 13]]) {
    addGeo('white', tank, x, 3.4, z);
    for (const [lx, lz] of [[-1.4, -1.4], [1.4, -1.4], [1.4, 1.4], [-1.4, 1.4]]) addGeo('grey', leg, x + lx, 1.1, z + lz);
  }
  addGeo('grey', new THREE.BoxGeometry(9.5, 0.3, 0.3), -6.5, 0.3, 10.5);
  for (const [key, mat] of [['steel', steel], ['grey', grey], ['white', white]]) {
    const mg = mergeGeometries(buckets[key], false);
    const m = new THREE.Mesh(mg, mat);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

/**
 * Havaalanı yapılarını kurar ve sahneye ekler. Döndürür:
 *  terminal: uçak çağırma terminalinin dünya konumu,
 *  spots: { hangar, runway }: uçağın çıkarılacağı yerler ({ d: yön, heading: burun yönü }).
 */
export function buildAirfield(planet, runway, scene) {
  const rw = runway, A = rw.areas, side = rw.side;
  const group = new THREE.Group();
  const obstacle = (p, r, top, label = 'hangara') => { const o = planet.addObstacle(p, r); o.top = top; o.label = label; o.step = 'metal'; return o; };

  // Üç hangar: aynı model, tabelada numara
  const geo = hangarGeometry();
  const shellMat = new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true, roughness: 0.55, // doku yok (STYLE_GUIDE) metalness: 0.25, side: THREE.DoubleSide,
  });
  const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.7, metalness: 0.15 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x5a5242, emissive: 0xffeccc, emissiveIntensity: 1.1 });
  const hangarSpots = [];
  const nightLights = []; // geceleri yanan nokta ışıkları
  rw.hangarS.forEach((hc, n) => {
    const hf = frameAt(rw, hc, 31); // hangar zemininin ortası
    const hangar = place(new THREE.Group(), hf);
    for (const m of [new THREE.Mesh(geo.shell, shellMat), new THREE.Mesh(geo.trim, trimMat)]) { m.castShadow = true; m.receiveShadow = true; hangar.add(m); }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.2), new THREE.MeshStandardMaterial({ map: signTexture('HANGAR 0' + (n + 1)), roughness: 0.6 }));
    sign.position.set(0, 7.5, -HD - 0.06);
    sign.rotation.y = Math.PI; // yazı pist tarafından okunur
    hangar.add(sign);
    for (const z of [-6, 0, 6]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(3, 0.12, 0.4), lampMat);
      l.position.set(0, HB - 0.75, z);
      hangar.add(l);
    }
    // İç ışık: iki kısa menzilli lamba (menzil duvarlarda biter, ışık dışarı sızmaz)
    for (const x of [-6.5, 6.5]) {
      const inside = new THREE.PointLight(0xffe6c4, HANGAR_LIGHT, 10.5, 1);
      inside.userData.base = HANGAR_LIGHT;
      inside.position.set(x, 6.5, 1);
      hangar.add(inside);
      nightLights.push(inside);
    }
    group.add(hangar);
    // Duvar çarpışmaları (karakter ve uçak): yanlar ve arka
    for (let z = -HD; z <= HD; z += 1) for (const x of [-HA + 0.3, HA - 0.3]) obstacle(hf.at(x, 0, z), 0.55, 7);
    for (let x = -HA + 1; x <= HA - 1; x += 1) obstacle(hf.at(x, 0, HD - 0.1), 0.55, 7);
    obstacle(hf.at(-9.8, 0, 8.5), 1.3, 2.1);
    obstacle(hf.at(10.2, 0, 8.8), 1.0, 1.3);
    hangarSpots.push({ d: hf.at(0, 0, 1.5).normalize(), heading: hf.z.clone().negate() }); // burun piste dönük
  });

  // Hangarlar arası avlular: kargo/yakıt köşesi ve maden yükleme alanı (süs)
  const yardFrames = [0, 1].map((i) => frameAt(rw, (rw.hangarS[i] + rw.hangarS[i + 1]) / 2, 31));
  const yards = buildYards(yardFrames, obstacle, signTexture, lampMat);
  group.add(yards);
  nightLights.push(...yards.userData.lights);

  // Bilgisayar: doğma noktasının yanında, apronda; ekranı doğma noktasına bakar
  const tf = frameAt(rw, rw.terminal.s, rw.terminal.b, rw.T.clone().multiplyScalar(rw.sd)); // yerel −z: doğma noktası tarafı
  const terminal = place(buildTerminal(), tf);
  group.add(terminal);
  const terminalPos = tf.pos.clone();
  obstacle(terminalPos, 0.45, 1.3);

  // Gözetleme kulesi (süs)
  const kf = frameAt(rw, rw.towerS, 29);
  const tower = place(buildTower(), kf);
  group.add(tower);
  obstacle(kf.at(0, 0, 2), 2.4, 20, 'kuleye');
  for (const [x, z] of [[-3.8, 0], [3.8, 0], [-3.8, 4], [3.8, 4], [0, 0], [0, 4]]) obstacle(kf.at(x, 0, z), 1.2, 3.2, 'kuleye');

  // Roket fırlatma rampası: servis kulesi ikinci pist tarafında
  const lf = frameAt(rw, rw.padS, -33, rw.B.clone().multiplyScalar(-side)); // yerel +z = ikinci piste doğru
  group.add(place(buildLaunchPad(), lf));
  obstacle(lf.at(0, 0, 7), 2.2, 31, 'servis kulesine');
  for (const [x, z] of [[-14, 12], [-8.5, 13]]) obstacle(lf.at(x, 0, z), 2.5, 5.8, 'yakıt tankına');

  // Helikopter pisti işaretleri ve rüzgâr tulumu
  const pf = frameAt(rw, rw.heliS, -33);
  group.add(place(buildHelipadMarks(), pf));
  const wf = frameAt(rw, rw.windsockS, -17);
  const sock = place(buildWindsock(), wf);
  group.add(sock);
  obstacle(wf.pos, 0.2, 6).label = 'rüzgâr tulumuna';

  // Pist ışıkları: iki pistin kenarlarında beyaz, kalkış ucunda yeşil, bitiş ucunda kırmızı
  const runwayLights = buildRunwayLights(rw);
  group.add(runwayLights.group);

  scene.add(group);

  // Gece ışıkları: night 0 (gündüz, sönük) → 1 (gece, tam parlak)
  const glowMats = [[lampMat, 1.1], ...runwayLights.mats];
  let nightK = -1;
  const setNight = (k) => {
    if (Math.abs(k - nightK) < 0.01) return;
    nightK = k;
    for (const [m, base] of glowMats) m.emissiveIntensity = base * k;
    for (const l of nightLights) { l.intensity = l.userData.base * k; l.visible = k > 0.01; }
  };
  setNight(0);

  /** Bu konum bir hangarın içinde mi */
  const inHangar = (p) => {
    const d = p.clone().normalize();
    if (!rw.local(d.x, d.y, d.z)) return false;
    return [A.hangar, A.hangar2, A.hangar3].some((a) => rw.inArea(a));
  };
  const back = rw.T.clone().multiplyScalar(-rw.sd); // kalkış yönü: doğma ucundan pistin öbür ucuna
  return {
    group,
    terminal: terminalPos,
    spots: {
      hangar: hangarSpots[0],
      hangars: hangarSpots,
      heli: { d: pf.pos.clone().normalize(), heading: back },
      runway2: { d: rw.dirAt(rw.startS, side * rw.runway2B), heading: back },
      pad: { d: lf.pos.clone().normalize(), heading: back }, // roket: burun yukarı, eğilme yönü −T
    },
    inHangar,
    setNight,
    yards: yardFrames,
    heliPad: pf.pos.clone(),
    windsock: sock,
    radar: tower.userData.radar,
  };
}

// Pist/apron betonu titremesin diye derinlikte öne çekilir (runway.js, polygonOffset −4/−8). Uzaktan (ör. Ares Uydusu'ndan)
// bu çekme alçak lambaları örter; lambalar daha da öne çekilir ki betonun üstünde görünsünler.
const LAMP_OFFSET = { polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -16 };

/** Pist ışıkları (InstancedMesh). Döndürür: { group, mats: [[malzeme, tam parlaklık], ...] } */
function buildRunwayLights(rw) {
  const L = rw.length, W = rw.width, A = rw.areas;
  const startEnd = rw.startS < 0 ? -L / 2 : L / 2; // kalkış ucu (doğma noktası tarafı)
  const farEnd = -startEnd;
  const lists = { white: [], green: [], red: [], center: [] };
  const STEP = 10, OUT = 0.7;
  for (const [w0, w1] of [[-W / 2, W / 2], [A.runway2.w0, A.runway2.w1]]) {
    for (let s = -L / 2 + 2; s <= L / 2 - 2 + 1e-6; s += STEP) lists.white.push([s, w0 - OUT], [s, w1 + OUT]);
    for (let s = -L / 2 + 8; s <= L / 2 - 8 + 1e-6; s += 15) lists.center.push([s, (w0 + w1) / 2]); // orta çizgi (gömme)
    for (let w = w0 + 1.5; w <= w1 - 1.5 + 1e-6; w += 3) {
      lists.green.push([startEnd - Math.sign(startEnd) * 0.6, w]);
      lists.red.push([farEnd - Math.sign(farEnd) * 0.6, w]);
    }
  }
  const group = new THREE.Group();
  const lampGeo = new THREE.CylinderGeometry(0.16, 0.2, 0.3, 6).translate(0, 0.15, 0);
  const postGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.2, 5).translate(0, -0.05, 0);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x3b3f46, flatShading: true, roughness: 0.8, ...LAMP_OFFSET });
  const mats = [];
  const d = new THREE.Vector3(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0);
  const r = rw.R + rw.H + 0.05;
  const flushGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.08, 6).translate(0, 0.06, 0); // pistin üstünde alçak gömme lamba
  for (const [name, color, base] of [['white', 0xfff1d6, 2.2], ['green', 0x5cff8a, 2.4], ['red', 0xff4a3a, 2.4], ['center', 0xdfeaff, 1.8]]) {
    const pts = lists[name], flush = name === 'center';
    const mat = new THREE.MeshStandardMaterial({ color: 0x8a8578, emissive: color, emissiveIntensity: base, flatShading: true, roughness: 0.4 });
    Object.assign(mat, LAMP_OFFSET);
    mats.push([mat, base]);
    const lamps = new THREE.InstancedMesh(flush ? flushGeo : lampGeo, mat, pts.length), posts = flush ? null : new THREE.InstancedMesh(postGeo, postMat, pts.length);
    pts.forEach(([s, w], i) => {
      rw.dirAt(s, w, d);
      q.setFromUnitVectors(Y, d);
      m4.compose(d.clone().multiplyScalar(r), q, one);
      lamps.setMatrixAt(i, m4); if (posts) posts.setMatrixAt(i, m4);
    });
    lamps.frustumCulled = false; group.add(lamps);
    if (posts) { posts.frustumCulled = false; group.add(posts); }
  }
  return { group, mats };
}

const _wl = new THREE.Vector3(), _wq = new THREE.Quaternion();
/** Rüzgâr tulumunu rüzgâra çevirir; rüzgâr sertleştikçe tulum yataylaşır. */
export function updateWindsock(sock, windVec, maxWind, dt) {
  const cloth = sock.userData.cloth;
  sock.getWorldQuaternion(_wq).invert();
  _wl.copy(windVec).applyQuaternion(_wq);
  const s = Math.min(1, windVec.length() / maxWind);
  if (s > 0.02) {
    const yaw = Math.atan2(-_wl.z, _wl.x);
    let d = yaw - cloth.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    cloth.rotation.y += d * Math.min(1, dt * 1.5);
  }
  const droop = 1.1 - 0.95 * s; // sakinken sarkık, sert rüzgârda düz
  cloth.children.forEach((seg, i) => {
    seg.rotation.z = -Math.PI / 2 + droop * (0.6 + i * 0.25);
    seg.position.set(0.35 + i * 0.6 * Math.cos(droop * 0.8), 5.85 - i * 0.6 * Math.sin(droop * 0.8), 0);
  });
}
