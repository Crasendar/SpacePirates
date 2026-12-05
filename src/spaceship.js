import * as THREE from 'three';
import { colored, merge } from './geo-utils.js';
import { makeEngineFlame } from './engine-flame.js';
import { smoothstep } from './noise.js';
import { gravity, gAt, airDensity, spaceFactor, elements, SpaceState, R_SOI, unbound } from './orbit.js';

// Uzay gemisi "Gezgin": uçak-roket karışımı. Dikey iticilerle kalkar, ana motorla atmosferden çıkar,
// gerçek yerçekimiyle (Newton) yörüngeye girer. Uzayda sürtünme yoktur: motor kapalıyken yörüngede sonsuza dek döner.
// Kumandalar dönüş hızını belirler (dengeleme sistemi bırakınca dönüşü durdurur); hız ve yön ise tamamen fiziktir.
// Gövde eksenleri: X sağ, Y yukarı (karın −Y), Z arka (burun −Z).

const MAIN_ACC = 22;      // ana motor tam gaz ivmesi (m/s², ~2.2 g)
const SPACE_ACC = 4;      // uzayda ana motor tam gaz ivmesi (m/s²): yörünge ayarı hassas ve kontrollü olsun
const RCS_TRANS = 0.6;    // uzayda yana kayma iticileri (A/D): aracı döndürmeden iter (m/s²)
const RCS_FWD = 1.5;      // uzayda ileri/geri kayma iticileri (W/S, m/s²)
const CRUISE_ACC = 15;    // boşlukta (çekim alanı dışı) seyir motoru ivmesi: uzun yolda hızlı hızlanma ve fren
const CRUISE_MORPH = 1.6; // seyir motoru açılma / kapanma süresi (s)
const HOVER_MAX = 17;     // dikey iticilerin en fazla ivmesi (m/s²)
const HOVER_FIXED = 10;   // uzayda / yan-ters dururken Boşluk itkisi (m/s²)
const HOVER_UP = 6;       // Boşluk: hedef yükselme hızı (m/s)
const HOVER_DOWN = -3;    // Shift: hedef alçalma hızı (yumuşak iniş)
const DRAG = 0.004;       // deniz seviyesinde hava sürtünmesi (son hız ~50 m/s)
const RATES = { pitch: 1.1, yaw: 0.7, roll: 2.0 }; // rad/s
// Kanat (atmosferde): hız V_WING0'dan V_WING'e çıktıkça kanatlar devreye girer (altında dikey iticilerle uçulur)
const V_WING0 = 15, V_WING = 45; // m/s (54 → 162 km/sa)
const ALIGN_V = 2.6;   // hız vektörünün burna dönme hızı (1/s): burun nereye, araç oraya
const SIDE_DAMP = 3.2; // yana kaymanın sönümü (1/s): gövde ve dikey kuyruk
const TURN_ASSIST = 0.55; // yatışta dönüş hızı (rad/s, tam yatışta)
const WEATHERVANE = 1.4; // burnun hız yönüne kendiliğinden dönmesi (1/s): kuyruk dengesi
const GEAR_H = 2.25;      // gövde merkezinden ayak tabanına
const SUBSTEPS = 4;       // yörünge hesabı için kare başına alt adım
// Ayak tabanları (gövde koordinatı): eğimli zeminde her ayak kendi altındaki zemine basar
const FEET = [[-2.3, -2.5], [2.3, -2.5], [-2.6, 3.2], [2.6, 3.2]].map(([x, z]) => new THREE.Vector3(x, -GEAR_H, z));
const FEET_Z = FEET.reduce((s, f) => s + f.z, 0) / FEET.length; // ayakların ortası gövde merkezinin biraz arkasında
const _fw = [0, 1, 2, 3].map(() => new THREE.Vector3()), _gp = [0, 1, 2, 3].map(() => new THREE.Vector3());
const _n = new THREE.Vector3(), _c = new THREE.Vector3(), _d1 = new THREE.Vector3(), _d2 = new THREE.Vector3();

const C_HULL = 0xe9e3d3, C_ACCENT = 0xdf6a2e, C_DARK = 0x3b3f46, C_WING = 0xd4cdbb;

// Oyuncunun içinden geçemeyeceği gövde parçaları [x, z, yarıçap]
const COLLIDERS = [[0, -3.5, 1.4], [0, 0, 1.4], [0, 3.5, 1.4], [-3.2, 3.4, 1.2], [3.2, 3.4, 1.2]];
// Yere / engele çarpma noktaları (gövde)
const PROBES = [
  { p: new THREE.Vector3(0, 0, -6.2), label: 'burun' },
  { p: new THREE.Vector3(0, 0, 6.6), label: 'motor' },
  { p: new THREE.Vector3(-5.4, -0.2, 4.4), label: 'kanat' },
  { p: new THREE.Vector3(5.4, -0.2, 4.4), label: 'kanat' },
  { p: new THREE.Vector3(0, 3.4, 5.6), label: 'kuyruk' },
];

const _q = new THREE.Quaternion(), _a = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3();
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _t = new THREE.Vector3(), _m = new THREE.Matrix4();
const _g = new THREE.Vector3(), _bu = new THREE.Vector3(), _qc = new THREE.Quaternion(), _tr = new THREE.Vector3();
const _up0 = new THREE.Vector3(), _up1 = new THREE.Vector3();
const _bq2 = new THREE.Vector3(), _bq3 = new THREE.Vector3();
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Z ekseni boyunca uzanan silindir/koni (burun −Z). rFront: ön yarıçap. */
function tube(rFront, rBack, len, z, seg = 8, open = false) {
  const g = new THREE.CylinderGeometry(rFront, rBack, len, seg, 1, open);
  g.rotateX(-Math.PI / 2); // +Y ucu (ön) −Z'ye
  g.translate(0, 0, z);
  return g;
}
/** XZ düzleminde ince plaka (kanat): points [x, z] */
function plate(points, thick, y) {
  const s = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
  g.rotateX(Math.PI / 2); // şekil y → dünya z
  g.translate(0, y + thick / 2, 0);
  return g;
}
/** ZY düzleminde ince plaka (dikey kuyruk): points [z, y] */
function fin(points, thick) {
  const s = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
  g.rotateY(-Math.PI / 2);
  g.translate(thick / 2, 0, 0);
  return g;
}
/** Toplamalı karışımlı alev konisi: tabanı y=0'da, ucu −Y yönünde (yerel). */
function flameCone(r, mat) {
  const g = new THREE.ConeGeometry(r, 1, 10, 1, true);
  g.rotateX(Math.PI); // uç aşağı
  g.translate(0, -0.5, 0);
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = 5;
  return m;
}

export function buildShip() {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6, metalness: 0.15, side: THREE.DoubleSide });
  const parts = [];
  // Gövde: sivri burun, silindir gövde, motora doğru daralan kuyruk
  parts.push(colored(tube(0.05, 1.25, 4.2, -4.3), C_HULL));
  parts.push(colored(tube(1.25, 1.3, 6.0, 0.9), C_HULL));
  parts.push(colored(tube(1.3, 1.0, 1.4, 4.6), C_HULL));
  // Turuncu bantlar
  parts.push(colored(tube(1.27, 1.27, 0.45, -1.6), C_ACCENT));
  parts.push(colored(tube(1.32, 1.32, 0.45, 3.4), C_ACCENT));
  // Motor ağzı
  parts.push(colored(tube(0.8, 1.05, 1.3, 5.9, 10, true), C_DARK));
  parts.push(colored(tube(0.8, 0.8, 0.2, 5.3, 10), 0x24262b));
  // Delta kanatlar
  for (const s of [-1, 1]) {
    parts.push(colored(plate([[s * 1.0, -0.6], [s * 5.4, 3.6], [s * 5.4, 4.8], [s * 1.0, 4.8]], 0.22, -0.35), C_WING));
    parts.push(colored(plate([[s * 4.6, 3.0], [s * 5.45, 3.6], [s * 5.45, 4.8], [s * 4.6, 4.8]], 0.26, -0.35), C_ACCENT)); // kanat ucu
    // Kanat altı motor kaportası
    parts.push(colored(tube(0.25, 0.42, 2.4, 3.6, 6).translate(s * 2.6, -0.55, 0), C_DARK));
  }
  // Dikey kuyruk
  parts.push(colored(fin([[2.4, 1.0], [5.6, 1.0], [6.0, 3.5], [5.0, 3.5]], 0.24), C_HULL));
  parts.push(colored(fin([[4.8, 3.0], [5.88, 3.0], [6.0, 3.5], [5.0, 3.5]], 0.28), C_ACCENT));
  // Itici ağızları gövde yüzeyine oturtulur: gövdenin alt / üst yüzeyi ışınla bulunur (havada asılı kalmasın)
  const hull = new THREE.Mesh(merge(parts.map((p) => p.clone())));
  const ray = new THREE.Raycaster();
  const surfY = (x, z, top) => {
    ray.set(new THREE.Vector3(x, top ? 10 : -10, z), new THREE.Vector3(0, top ? -1 : 1, 0));
    const h = ray.intersectObject(hull, false);
    return h.length ? h[0].point.y : (top ? 1.0 : -1.1);
  };
  // Karın: dikey itici ağızları
  const vents = [[-0.75, -3.2], [0.75, -3.2], [-0.75, 2.6], [0.75, 2.6]];
  const ventY = [];
  for (const [x, z] of vents) {
    const y = surfY(x, z, false);
    ventY.push(y);
    const g = new THREE.CylinderGeometry(0.34, 0.4, 0.22, 8);
    g.translate(x, y - 0.06, z);
    parts.push(colored(g, C_DARK));
  }
  // Sırt: üst itici ağızları (uzayda Shift: aracı gövdenin altı yönüne iter)
  const ventsTop = [[-0.75, -0.2], [0.75, -0.2], [-0.75, 2.1], [0.75, 2.1]];
  const ventTopY = [];
  for (const [x, z] of ventsTop) {
    const y = surfY(x, z, true);
    ventTopY.push(y);
    const g = new THREE.CylinderGeometry(0.4, 0.3, 0.22, 8);
    g.translate(x, y + 0.06, z);
    parts.push(colored(g, C_DARK));
  }
  const body = new THREE.Mesh(merge(parts), mat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Kokpit camı
  const glass = new THREE.Mesh(
    new THREE.SphereGeometry(1, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x5fa8c8, flatShading: true, roughness: 0.15, metalness: 0.5 }),
  );
  glass.scale.set(0.95, 0.75, 2.1);
  glass.position.set(0, 0.85, -2.6);
  group.add(glass);

  // İniş ayakları (G ile katlanır): gövdeye bağlı menteşe, dikme ve taban
  const legMat = new THREE.MeshStandardMaterial({ color: C_DARK, flatShading: true, roughness: 0.7, metalness: 0.3 });
  const legs = [];
  // Geniş, dışa açılı ayaklar: menteşe gövdenin altında, taban gövdenin epey dışında (eğimde devrilmez)
  const padMat = new THREE.MeshStandardMaterial({ color: C_ACCENT, flatShading: true, roughness: 0.75 });
  for (const f of FEET) {
    const sx = Math.sign(f.x), dir = f.z < 0 ? 1 : -1;
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.95, -0.9, f.z);
    const foot = new THREE.Vector3(f.x - sx * 0.95, -GEAR_H + 0.9 + 0.14, 0); // menteşeye göre taban
    const strutTo = (a, b, r0, r1, mat) => { // a→b arası dikme
      const len = a.distanceTo(b);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, len, 6), mat);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      m.castShadow = true;
      pivot.add(m);
      return m;
    };
    strutTo(new THREE.Vector3(0, 0, 0), foot, 0.13, 0.11, legMat);                                   // ana dikme
    strutTo(new THREE.Vector3(-sx * 0.5, 0, 0), foot.clone().multiplyScalar(0.55), 0.07, 0.07, legMat); // destek
    const shock = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.45, 8), padMat); // amortisör
    shock.position.copy(foot).add(new THREE.Vector3(0, 0.32, 0));
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.14, 10), legMat); // geniş taban
    pad.position.copy(foot).add(new THREE.Vector3(0, -0.07, 0));
    shock.castShadow = pad.castShadow = true;
    pivot.add(shock, pad);
    group.add(pivot);
    legs.push({ pivot, dir, sx });
  }

  // Alevler: ana motor (arkaya) ve dört dikey itici (aşağı)
  const fm = (hex) => new THREE.MeshBasicMaterial({
    color: hex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, toneMapped: false,
  });
  const flameMats = { hover: fm(0x8fb6ff) };
  const main = makeEngineFlame(0.8); // ana motor (afterburner); jetlerle aynı alev
  main.group.position.set(0, 0, 6.5);
  group.add(main.group);
  const hover = vents.map(([x, z]) => {
    const h = flameCone(0.3, flameMats.hover);
    h.position.set(x, ventY[vents.findIndex((v) => v[0] === x && v[1] === z)] - 0.17, z);
    group.add(h);
    return h;
  });
  const hoverTop = ventsTop.map(([x, z]) => { // alev yukarı (koninin ucu +Y)
    const h = flameCone(0.28, flameMats.hover);
    h.rotation.x = Math.PI;
    h.position.set(x, ventTopY[ventsTop.findIndex((v) => v[0] === x && v[1] === z)] + 0.17, z);
    h.visible = false;
    group.add(h);
    return h;
  });

  // Hareketli kumanda yüzeyleri (atmosferde): kanat arkasında elevonlar (burun + yatış), kuyrukta dümen (dönüş)
  const surfMat = new THREE.MeshStandardMaterial({ color: C_WING, flatShading: true, roughness: 0.6, metalness: 0.15 });
  const elevons = [];
  for (const s of [-1, 1]) {
    const hinge = new THREE.Group();
    hinge.position.set(s * 3.0, -0.35, 4.8); // menteşe: kanadın arka kenarı
    const m = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.14, 0.62), surfMat);
    m.position.z = 0.31;
    m.castShadow = true;
    hinge.add(m);
    group.add(hinge);
    elevons.push({ hinge, s });
  }
  // Hava freni (atmosferde S): kanat üstünde ön kenarından kalkan paneller
  const brakes = [];
  for (const s of [-1, 1]) {
    const hinge = new THREE.Group();
    hinge.position.set(s * 3.0, -0.22, 2.75);
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.06, 0.85), new THREE.MeshStandardMaterial({ color: C_ACCENT, flatShading: true, roughness: 0.6 }));
    m.position.z = 0.42;
    m.castShadow = true;
    hinge.add(m);
    group.add(hinge);
    brakes.push(hinge);
  }
  const rudBase = new THREE.Group(); // dikey kuyruğun eğik arka kenarına hizalı
  rudBase.position.set(0, 1.1, 5.62);
  rudBase.rotation.x = 0.158;
  const rudder = new THREE.Group();
  const rm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.85, 0.5), surfMat);
  rm.position.set(0, 0.92, 0.25);
  rm.castShadow = true;
  rudder.add(rm);
  rudBase.add(rudder);
  group.add(rudBase);

  // Manevra iticileri (RCS, yalnızca uzayda): burun, kuyruk ve kanat uçlarında küçük blok iticiler; gaz püskürtür
  const rcsMat = new THREE.MeshStandardMaterial({ color: C_DARK, flatShading: true, roughness: 0.55, metalness: 0.4 });
  // Gaz jeti: ağızda yoğun, uzaklaştıkça ve kenarlara doğru yumuşakça kaybolan, akan dalgalı yarı saydam koni
  const gasMat = new THREE.ShaderMaterial({
    uniforms: { uK: { value: 0 }, uT: { value: 0 } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uK; uniform float uT; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() {
        // Not: kenar yumuşatmada (MSAA) uv/normal üçgen dışına taşabilir; pow() negatifte NaN verir ve parıltı
        // bunu ekranda büyük siyah kareye yayar. Bu yüzden her değer sınırlanır.
        float along = clamp(vUv.y, 0.0, 1.0);                 // 1: ağız, 0: jetin ucu
        vec3 n = vN / max(length(vN), 1e-4), v = vV / max(length(vV), 1e-4);
        float face = pow(clamp(abs(dot(n, v)), 0.0, 1.0), 1.4); // kenarlar silik
        float wob = 0.75 + 0.25 * sin(along * 26.0 + uT * 38.0 + vUv.x * 18.0);
        float a = clamp(pow(along, 1.6) * face * wob * uK * 0.75, 0.0, 1.0);
        gl_FragColor = vec4(mix(vec3(0.80, 0.86, 0.93), vec3(1.0), along), a);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const gasGeo = new THREE.ConeGeometry(0.34, 1, 10, 4, true).translate(0, -0.5, 0); // uç ağızda (y=0), geniş yüz −Y'de
  // Gaz bulutçukları: ağızdan çıkıp genişleyerek dağılan küçük toplar (gövdeye göre)
  const puffGeo = new THREE.IcosahedronGeometry(1, 1);
  const puffs = [];
  for (let i = 0; i < 40; i++) {
    const m = new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: 0xe6edf4, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    m.visible = false; m.frustumCulled = false; m.renderOrder = 5;
    group.add(m);
    puffs.push({ m, life: 0, vel: new THREE.Vector3() });
  }
  const COM = new THREE.Vector3(0, 0, 0.8);
  const rcs = [];
  const blocks = [ // [konum, gaz çıkış yönleri]
    [[0.92, 0, -3.3], [[1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, -1]]], [[-0.92, 0, -3.3], [[-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, -1]]],
    [[1.12, 0.15, 4.5], [[1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1]]], [[-1.12, 0.15, 4.5], [[-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1]]],
    [[5.05, -0.35, 4.3], [[0, 1, 0], [0, -1, 0]]], [[-5.05, -0.35, 4.3], [[0, 1, 0], [0, -1, 0]]],
  ];
  const down = new THREE.Vector3(0, -1, 0);
  for (const [pos, dirs] of blocks) {
    const at = new THREE.Vector3(...pos);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.42), rcsMat);
    b.position.copy(at);
    group.add(b);
    for (const d of dirs) {
      const g = new THREE.Vector3(...d);
      const nub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.12, 6), rcsMat);
      nub.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), g);
      const tip = at.clone().addScaledVector(g, 0.2);
      nub.position.copy(tip);
      group.add(nub);
      const gas = new THREE.Mesh(gasGeo, gasMat.clone());
      gas.quaternion.setFromUnitVectors(down, g);
      gas.position.copy(tip).addScaledVector(g, 0.05);
      gas.visible = false; gas.frustumCulled = false; gas.renderOrder = 5;
      group.add(gas);
      // Bu iticinin gövdeye verdiği dönme (birim): (konum − kütle merkezi) × kuvvet (kuvvet = −gaz yönü)
      const torque = at.clone().sub(COM).cross(g.clone().negate()).normalize();
      rcs.push({ gas, torque, k: 0, dir: g, tip: tip.clone(), spawn: 0 });
    }
  }

  // Seyir motoru takımı (boşlukta): yanlardan açılan iki motor kapsülü, uzayan ağız ve parlayan halka
  const cruise = new THREE.Group();
  const kitMat = new THREE.MeshStandardMaterial({ color: 0x4a4f5a, flatShading: true, roughness: 0.45, metalness: 0.55 });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x2a1850, emissive: 0x8a5cff, emissiveIntensity: 1.6, flatShading: true });
  const pods = [];
  for (const s of [-1, 1]) {
    const pod = new THREE.Group();
    const body = new THREE.Mesh(tube(0.32, 0.42, 2.6, 0, 8), kitMat);
    const tip = new THREE.Mesh(tube(0.42, 0.36, 0.4, 1.45, 8, true), glowMat);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.12, 0.7), kitMat);
    arm.position.set(-s * 0.55, -0.1, 0.2);
    const fl = makeEngineFlame(0.34, 0.8);
    fl.group.position.set(0, 0, 1.75);
    fl.tint = 1;
    pod.add(body, tip, arm, fl.group);
    for (const m of [body, tip, arm]) m.castShadow = true;
    cruise.add(pod);
    pods.push({ pod, s, flame: fl });
  }
  const ext = new THREE.Mesh(tube(1.02, 1.18, 0.9, 0, 10, true), kitMat); // ağız uzantısı
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.1, 6, 18), glowMat);
  cruise.add(ext, ring);
  cruise.visible = false;
  group.add(cruise);

  return { group, legs, main, hover, hoverTop, flameMats, elevons, rudder, brakes, rcs, puffs, cruise: { group: cruise, pods, ext, ring, glowMat } };
}

export class Spaceship {
  constructor(planet) {
    this.planet = planet;
    this.name = 'Gezgin';
    this.isShip = true;
    this.parts = buildShip();
    this.model = this.parts.group;
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.rate = new THREE.Vector3(); // yerel dönüş hızı (x burun, y sapma, z yatış)
    this.throttle = 0;     // ana motor (bırakınca kalır)
    this.hoverA = 0;       // dikey iticilerin anlık ivmesi
    this.onGround = true;
    this.occupied = false;
    this.active = true;
    this.gearDown = true;
    this.gearT = 1;
    this.stalled = false;
    this.onCrash = null;
    this.home = null;
    this.orbit = null;
    this.camDistance = 24;
    this.camHeight = 2;
    this.camMax = 400; // yörüngede gezegeni görmek için uzaklaşılabilir
    this.boardText = 'E — Gezgin\'e bin';
    this.exitText = 'E — Gezgin\'den in';
    this.keysHelp = 'Boşluk yüksel (alt iticiler) · Shift aşağı it (üst iticiler) · uzayda bırakınca irtifa sabit kalır · W ana motor gazı (basılı tut; uzayda Z) · S gazı azalt + hava freni (atmosferde) · X motoru kes · uzayda W/S ileri-geri, A/D sola-sağa kay (iticiler, araç dönmez) · ' +
      '↑/↓ burun · ←/→ yatış · A/D dön (uzayda Q/E) · G iniş ayakları (açıkken yere yaklaşınca gövde kendiliğinden dikleşir) · Fare: etrafa bak, tekerlek: uzaklaş · ' +
      'Uzayda sürtünme yok: dönüş ve itki bırakınca da sürer · R dönüşü durdur · Hız yönünün tersine gaz verirsen alçalırsın';
    this.colliders = COLLIDERS.map(() => ({ position: new THREE.Vector3(), radius: 0, disabled: false }));
    this._t = 0;
    this.space = new SpaceState(); // uzay durumu: atmosfer sınırı, yörüngeye oturma, eylemsizlikli dönüş
    this.onAtmosphere = null; // (çıkış: true / giriş: false) sarsıntı ve bildirim için
    // Seyir motoru: boşlukta W'ye basınca açılır (animasyon), bir çekim alanına girince kapanır
    this.cruiseT = 0;     // 0 kapalı … 1 tam açık
    this.ctl = new THREE.Vector3();    // kumanda yüzeyleri (x burun, y dönüş, z yatış), yumuşatılmış
    this._ctlIn = new THREE.Vector3();
    this.transIn = new THREE.Vector3(); // uzayda kayma isteği (yerel: +x sağ, +z geri)
    this._qPrev = new THREE.Quaternion(); this._wPrev = new THREE.Vector3(); this.angAcc = new THREE.Vector3(); // RCS için
    this.cruiseGoal = 0;
    this.onCruise = null; // (açılıyor: true / kapanıyor: false) bildirim için
  }

  get up() { return _u.copy(this.position).normalize(); }
  get forward() { return new THREE.Vector3(0, 0, -1).applyQuaternion(this.quat); }
  get speed() { return this.velocity.length(); }
  get altitude() { return this.position.length() - this.planet.seaLevel; }
  // Uzayda tam gaz tahmini için: ana motor ivmesi ve gazın açılma hızı
  get spaceAcc() { return this.cruiseT >= 1 ? CRUISE_ACC : SPACE_ACC; }
  get spaceThrottleRate() { return 0.5; }
  _groundR(d) { return Math.max(this.planet.surfaceRadius(d.x, d.y, d.z), this.planet.seaLevel); }
  get heightAboveGround() {
    const d = _t.copy(this.position).normalize();
    return this.position.length() - this._groundR(d) - GEAR_H;
  }
  /** Kamera eğimi: uzayda gemi gezegenin üstünden görünür (gezegen küçük, aşağıda kalıyor) */
  get camPitch() { return 0.2 + 0.85 * spaceFactor(this.altitude); }
  /** Yörüngede kamera serbest (otomatik arkaya dönmez, her yönden bakılabilir) */
  get freeCam() { return this.space.inSpace; }
  get inSpace() { return this.space.inSpace; }
  get capture() { return this.space.capture; }
  /** Ses için: ana motor ya da dikey iticiler */
  get soundThrottle() { return Math.max(this.throttle, (this.hoverA / HOVER_MAX) * 0.7); }

  canBoard(p) { return !this.occupied && this.position.distanceTo(p) < 8; }
  canExit() { return this.onGround && this.speed < 1.5; }
  exitPoint() { return new THREE.Vector3(3.4, 0, -1.5).applyQuaternion(this.quat).add(this.position); }
  toggleGear() {
    if (this.onGround) return false;
    this.gearDown = !this.gearDown;
    return true;
  }
  /** X: ana motoru kes */
  toggleMode() { this.throttle = 0; return true; }

  /** spot: { d: yön, heading: burun yönü } */
  park(spot = this.home) {
    const d = spot.d.clone().normalize();
    this.position.copy(d).multiplyScalar(this._groundR(d) + GEAR_H);
    this.velocity.set(0, 0, 0);
    this.rate.set(0, 0, 0);
    this.throttle = 0;
    this.hoverA = 0;
    this.cruiseT = 0; this.cruiseGoal = 0; // seyir motoru kapalı
    if (this._qPrev) { this._qPrev.copy(this.quat); this._wPrev.set(0, 0, 0); this.angAcc.set(0, 0, 0); }
    this.onGround = true;
    this.gearDown = true;
    this.gearT = 1;
    this._orient(d, spot.heading, this.quat);
    this.orbit = null;
    this.space.reset();
    this._sync();
  }

  _orient(up, heading, out) {
    _f.copy(heading).addScaledVector(up, -heading.dot(up));
    if (_f.lengthSq() < 1e-8) _f.set(1, 0, 0).addScaledVector(up, -up.x);
    _f.normalize();
    _r.crossVectors(_f, up).normalize();
    _m.makeBasis(_r, up, _t.copy(_f).negate());
    return out.setFromRotationMatrix(_m);
  }

  /** Kanat etkinliği 0..1: ileri hıza göre (V_WING0 → V_WING) ve hava kalınlığına göre (atmosfer sonunda 0) */
  _wingK() {
    const vf = -this.velocity.dot(_bq2.set(0, 0, 1).applyQuaternion(this.quat));
    return smoothstep(V_WING0, V_WING, vf) * (1 - spaceFactor(this.position.length() - this.planet.seaLevel));
  }

  _crash(reason) {
    this.crashAt = this.position.clone(); // patlama kaza yerinde (park konumu sıfırlamadan önce)
    this.park();
    this._reset = true;
    if (this.onCrash) this.onCrash(reason);
  }

  update(dt, input) {
    dt = Math.min(dt, 0.05);
    this._reset = false;
    this._t += dt;
    const occ = this.occupied && !this.dockLock ? 1 : 0; // kenetliyken hiçbir itici/motor çalışmaz
    const k = (c) => (occ && input.down(c) ? 1 : 0);
    // Ana motor gazı uçaklarla aynı: W basılı ~0.6 sn'de %100; bırakınca %100'den %0'a 10 sn, S ile 5 sn
    // Uzayda: gaz yavaşça açılır (~2 sn'de %100) ve W bırakılınca hemen kesilir (istemeden hızlanma olmasın)
    if (occ) {
      const sp = this.space.inSpace;
      if (k(sp ? 'KeyZ' : 'KeyW')) this.throttle = Math.min(1, this.throttle + (sp ? 0.5 : 1.6) * dt); // uzayda ana motor Z
      else this.throttle = Math.max(0, this.throttle - (sp ? 4 : k('KeyS') ? 0.2 : 0.1) * dt);
    } else this.throttle = 0;
    if (this.autoThrottle != null && this.space && this.space.inSpace) this.throttle = this.autoThrottle; // otopilot (düzlem eşleme)
    // Boşluk: alttaki iticiler yukarı iter. Shift: üstteki iticiler aşağı iter (uzayda da atmosferde de)
    const shiftIn = k('ShiftLeft') || k('ShiftRight');
    const hoverIn = k('Space') ? HOVER_UP : shiftIn ? HOVER_DOWN : null;
    // Uzayda irtifa sabitleme: Boşluk/Shift bırakılınca iticiler o irtifayı korur (hız yeterliyse).
    // Ana motor (W) yörüngeyi değiştirmek için kullanılınca kapanır.
    if (this.space.inSpace || this.throttle > 0.05 || this.dockLock) this.altHold = null; // uzayda irtifayı yörünge kuralı korur
    else if (hoverIn !== null) this.altHold = 0; // ayar sürüyor: bırakınca hedef yeni irtifa olur
    else if (this.altHold === 0) this.altHold = -1; // bırakıldı: önce dikey hızı kes (−1), durunca o irtifada sabitle

    // Seyir motoru: boşlukta ya da kaçış yörüngesindeyken W ile açılır; açılırken motor çalışmaz.
    // Kapalı bir yörüngeye girince (ya da atmosfere inince) kapanır.
    const inVoid = this.space.inSpace && (this.position.length() > R_SOI || unbound(this.position, this.velocity, this.space));
    if (!inVoid && this.cruiseGoal) { this.cruiseGoal = 0; if (this.onCruise) this.onCruise(false); }
    else if (inVoid && !this.cruiseGoal && k('KeyZ')) { this.cruiseGoal = 1; if (this.onCruise) this.onCruise(true); }
    this.cruiseT = this.cruiseGoal ? Math.min(1, this.cruiseT + dt / CRUISE_MORPH) : Math.max(0, this.cruiseT - dt / CRUISE_MORPH);
    if (this.cruiseGoal && this.cruiseT < 1) this.throttle = 0; // dönüşüm sürüyor
    const pitchIn = k('ArrowDown') - k('ArrowUp'); // ↓ burun yukarı (uçaklarla aynı)
    const rollIn = k('ArrowRight') - k('ArrowLeft');
    const yawIn = this.space.inSpace ? k('KeyE') - k('KeyQ') : k('KeyD') - k('KeyA'); // uzayda dönüş Q/E (A/D kayma)
    this._ctlIn.set(pitchIn, yawIn, rollIn);
    // Uzayda kayma: W ileri, S geri, Q sol, E sağ (burun ve kuyruk iticileri birlikte; aracı döndürmez)
    if (this.space.inSpace && occ) this.transIn.set(k('KeyD') - k('KeyA'), 0, k('KeyS') - k('KeyW'));
    else this.transIn.set(0, 0, 0);
    this.airBrake = occ && !this.space.inSpace && !this.onGround ? k('KeyS') : 0; // atmosferde S: hava freni
    const S = this.space, p = this.position, v = this.velocity;
    // Atmosfer sınırı: çıkarken sarsıntı + yörüngeye oturma (motor kesilir), girerken sarsıntı
    if (S.boundary(this, this.planet.seaLevel) === 'exit' && S.capture > 0) this.throttle = 0;
    if (S.capture > 0) S.capture = Math.max(0, S.capture - dt);

    if (S.inSpace) {
      this.onGround = false; // uzayda yer yok (park hâlinden kalan bayrak duruşun yörüngeyle dönmesini engellemesin)
      // Uzay: sürtünme yok. Dönüş kumandayla hızlanır ve bırakınca sürer (R: dengeleme ile durdur).
      S.rotate(this.quat, dt, pitchIn, yawIn, rollIn, k('KeyR'));
      if (S.capture > 0 && !pitchIn && !rollIn && !yawIn) S.alignPrograde(this.quat, p, v, dt);
      // C: burun yörünge çizgisi yönünde (ya da tersinde) kilitli; elle döndürünce kilit kalkar
      if (S.lock) { if (pitchIn || rollIn || yawIn) S.lock = null; else S.holdLock(this.quat, p, v, dt); }
      this.rate.copy(S.spin);
    } else {
      // Atmosfer: kumanda hedef dönüş hızını verir, hava ve dengeleme bırakınca dönüşü durdurur
      const wing = this.onGround ? 0 : this._wingK();
      const eff = 0.75 + 0.25 * wing; // hızlıyken kanat yüzeyleri daha keskin
      const goal = _a.set(pitchIn * RATES.pitch * eff, -yawIn * RATES.yaw * eff, -rollIn * RATES.roll * eff);
      if (this.onGround) goal.set(0, goal.y * 0.5, 0);
      this.rate.lerp(goal, 1 - Math.exp(-4 * dt));
      this.quat.multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), this.rate.x * dt));
      this.quat.multiply(_q.setFromAxisAngle(_v.set(0, 1, 0), this.rate.y * dt));
      this.quat.multiply(_q.setFromAxisAngle(_v.set(0, 0, 1), this.rate.z * dt));
      // Kuyruk dengesi: kanatlar taşırken burun yavaşça hız yönüne döner (yatışa dokunmaz)
      if (wing > 0) {
        // Yatış → dönüş: kanat yatınca burun yere göre o yöne döner (hız da burnu izler)
        const Uw = _up0.copy(this.position).normalize();
        const bank = _bq2.set(1, 0, 0).applyQuaternion(this.quat).dot(Uw); // sağ kanat aşağıda: negatif
        this.quat.premultiply(_q.setFromAxisAngle(Uw, bank * TURN_ASSIST * wing * dt));
        const fw = _f.set(0, 0, -1).applyQuaternion(this.quat), vd = _t.copy(this.velocity).normalize();
        const ax = _up1.crossVectors(fw, vd), sn = ax.length();
        if (sn > 1e-4) {
          const ang = Math.atan2(sn, fw.dot(vd));
          this.quat.premultiply(_q.setFromAxisAngle(ax.divideScalar(sn), ang * Math.min(1, WEATHERVANE * wing * dt)));
        }
      }
      // İniş yardımı: ayaklar açık ve yere yaklaşırken (30 m) burun/yatış bırakılınca gövde kendiliğinden dikleşir
      if (this.gearDown && !this.onGround && !pitchIn && !rollIn && this.heightAboveGround < 30) {
        const U = _up0.copy(p).normalize(), fw = _f.set(0, 0, -1).applyQuaternion(this.quat);
        this.quat.slerp(this._orient(U, fw, _qc), 1 - Math.exp(-1.8 * dt));
      }
      this.quat.normalize();
      S.spin.copy(this.rate); // uzaya çıkınca dönüş olduğu gibi sürer
    }

    // Fizik: yerçekimi + itki (+ atmosferde sürtünme ve dikey iticiler), alt adımlarla
    const h = dt / SUBSTEPS;
    const upBefore = _up0.copy(p).normalize();
    let hoverSum = 0, hoverUp = 0, hoverDn = 0;
    for (let i = 0; i < SUBSTEPS; i++) {
      const U = _u.copy(p).normalize();
      const bu = _bu.set(0, 1, 0).applyQuaternion(this.quat);
      // Dikey iticiler: gövdenin "yukarısına" iter; hedef dikey hıza ulaşacak kadar (yerçekimini de karşılar)
      let ha = 0;
      const tilt = bu.dot(U);
      gravity(p, _g);
      if (hoverIn !== null) {
        if (hoverIn < 0) {
          ha = -HOVER_FIXED; // Shift (her yerde): üst iticiler gövdenin altı yönüne iter (Boşluk'la aynı güçte)
        } else if (!S.inSpace && tilt > 0.5) {
          // Atmosferde dik dururken: hedef dikey hıza göre ayarlanan itki (kolay kalkış ve iniş)
          const need = ((hoverIn - v.dot(U)) * 2.5 - _g.dot(U)) / tilt;
          ha = clamp(need, 0, HOVER_MAX);
        } else {
          // Uzayda ya da yan/ters dururken: Boşluk iticileri sabit güçle gövdenin üstü yönünde iter
          ha = HOVER_FIXED;
        }
      }
      const hold = 0; // uzayda irtifayı yörünge kuralı korur (itki kesilince radyal hız söner)
      hoverSum += Math.abs(ha) + Math.abs(hold);
      const along = ha + hold * U.dot(bu); // gövdenin üstü yönünde net itki: + alt iticiler, − üst iticiler
      if (along > 0) hoverUp += along; else hoverDn -= along;
      if (S.inSpace) {
        // Dikey ve kayma iticileri ek ivme olarak verilir (yörünge kuralı radyal itkiyi tanısın)
        const ext = _tr.set(this.transIn.x * RCS_TRANS, 0, this.transIn.z * RCS_FWD).applyQuaternion(this.quat).addScaledVector(bu, ha);
        S.step(p, v, this.quat, h, this.throttle * (this.cruiseT >= 1 ? CRUISE_ACC : SPACE_ACC), ext);
      } else {
        const f = _f.set(0, 0, -1).applyQuaternion(this.quat);
        const a = _a.copy(_g).addScaledVector(f, this.throttle * MAIN_ACC).addScaledVector(bu, ha);
        const rho = airDensity(p.length() - this.planet.seaLevel);
        if (rho > 0) a.addScaledVector(v, -DRAG * rho * v.length());
        // Hava freni: paneller açıkken ek sürtünme (hava inceldikçe etkisi azalır)
        if (this.brakeT > 0.05) a.addScaledVector(v, -this.brakeT * (1 - spaceFactor(p.length() - this.planet.seaLevel)) * (0.04 + 0.0008 * v.length())); // 80 m/s: ~8 m/s²
        // Kanatlar: hıza göre taşıma (gövdenin üstüne) + hızı burna hizalama + yana kaymayı söndürme.
        // Hizalamada kaybolan dik hız ileri hıza aktarılır (enerji çoğunlukla korunur): burun nereye, araç oraya.
        const wk = this.onGround ? 0 : this._wingK();
        if (wk > 0) {
          const br = _bq2.set(1, 0, 0).applyQuaternion(this.quat);
          const vf = v.dot(f), vu = v.dot(bu), vr = v.dot(br);
          // Taşıma: seyir hızında düz uçuşu tutar (küçük gezegende merkezkaç payı düşülür); yatıkken yük
          // katsayısı artar (en çok 2 g) ki dönüşte irtifa korunsun ve dönüş sıkı olsun
          const U2 = _bq3.copy(p).normalize(), r2 = p.length();
          const trim = Math.max(0, gAt(r2) - (vf * vf) / r2);
          const cosB = Math.max(0.5, bu.dot(U2));
          const lift = Math.min(1, (vf / V_WING) ** 2) * (trim / cosB) * wk;
          a.addScaledVector(bu, lift - ALIGN_V * wk * vu).addScaledVector(br, -SIDE_DAMP * wk * vr);
          if (vf > 1) a.addScaledVector(f, 0.8 * wk * (ALIGN_V * vu * vu + SIDE_DAMP * vr * vr) / vf);
        }
        v.addScaledVector(a, h);
        p.addScaledVector(v, h);
        this._ground(h);
        if (this._reset) return;
      }
    }
    this.hoverA = hoverSum / SUBSTEPS;
    this.hoverUpA = hoverUp / SUBSTEPS; this.hoverDnA = hoverDn / SUBSTEPS;
    // Gövde yönü yörüngeyle (gezegenin "yukarısı"yla) birlikte döner: kumandaya dokunulmazsa gemi
    // gezegene ve yörüngeye göre aynı duruşta kalır. Verilen dönüş (eylemsizlik) bu çerçevede sürer.
    if (!this.onGround) this.quat.premultiply(_qc.setFromUnitVectors(upBefore, _up1.copy(p).normalize())).normalize();
    if (!this.onGround) this._checkHits();
    if (this._reset) return;
    this.orbit = elements(p, v, this.planet.seaLevel, this.space);
    // Gövde açısal ivmesi (RCS iticileri hangi yöne dönmek/durmak gerektiğini buradan bilir)
    {
      const dq = _q.copy(this._qPrev).invert().multiply(this.quat);
      if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
      const s = Math.sqrt(Math.max(0, 1 - dq.w * dq.w)), ang = 2 * Math.acos(Math.min(1, dq.w));
      const w = _v.set(0, 0, 0);
      if (s > 1e-6 && ang < 0.5 && dt > 1e-4) w.set(dq.x / s, dq.y / s, dq.z / s).multiplyScalar(ang / dt);
      if (dt > 1e-4) {
        const acc = _a.copy(w).sub(this._wPrev).divideScalar(dt);
        this.angAcc.lerp(acc, 1 - Math.exp(-14 * dt));
        if (!Number.isFinite(this.angAcc.x + this.angAcc.y + this.angAcc.z)) this.angAcc.set(0, 0, 0);
      }
      this._wPrev.copy(w); this._qPrev.copy(this.quat);
    }
    this._animate(dt);
    this._sync();
  }

  /**
   * Ayakların altındaki zemin: her ayak için zemin noktası, en alçak ayağın zemine uzaklığı (low) ve
   * dört noktadan bulunan zemin eğimi (normal, gezegenin yukarısına göre).
   */
  _feetGround(U) {
    let low = Infinity, water = false;
    _c.set(0, 0, 0);
    for (let i = 0; i < 4; i++) {
      const w = _fw[i].copy(FEET[i]).applyQuaternion(this.quat).add(this.position);
      const r = w.length();
      const d = _d1.copy(w).divideScalar(r);
      const terrain = this.planet.surfaceRadius(d.x, d.y, d.z);
      if (terrain < this.planet.seaLevel - 0.3) water = true;
      const gr = Math.max(terrain, this.planet.seaLevel);
      _gp[i].copy(d).multiplyScalar(gr);
      _c.add(_gp[i]);
      low = Math.min(low, r - gr);
    }
    _c.multiplyScalar(0.25);
    // Köşegenlerin çapraz çarpımı: zemin normali (ön-sol→arka-sağ × ön-sağ→arka-sol)
    _d1.subVectors(_gp[3], _gp[0]);
    _d2.subVectors(_gp[2], _gp[1]);
    _n.crossVectors(_d1, _d2);
    if (_n.lengthSq() < 1e-8) _n.copy(U); else _n.normalize();
    if (_n.dot(U) < 0) _n.negate();
    return { low, water, normal: _n, center: _c };
  }

  /** Yere temas: ayaklar üstünde yumuşak iniş ya da kaza. Eğimli zeminde gövde zemine göre yatar. */
  _ground(h) {
    const p = this.position, v = this.velocity;
    const U = _u.copy(p).normalize();
    const bu = _bu.set(0, 1, 0).applyQuaternion(this.quat);
    const tilt = bu.dot(U);
    // Gövde çok yan yatmışsa (ayaklar yere bakmıyor) eski tek nokta kontrolü
    if (tilt < 0.35) {
      const terrain = this.planet.surfaceRadius(U.x, U.y, U.z);
      const groundR = Math.max(terrain, this.planet.seaLevel);
      if (p.length() - groundR - GEAR_H * 0.35 < 0) return this._crash('yan yattı');
      this.onGround = false;
      return;
    }
    const G = this._feetGround(U);
    if (G.low < 0) {
      const n = G.normal;
      if (!this.onGround) {
        const impact = -v.dot(U);
        const hs = _t.copy(v).addScaledVector(U, -v.dot(U)).length();
        if (G.water) return this._crash('suya düştü');
        if (this.gearT < 0.9) return this._crash('iniş ayakları kapalıyken indi');
        // Geniş ayaklar ve amortisörler: sert/eğik inişleri daha iyi kaldırır
        if (impact > 10) return this._crash('çok sert indi');
        if (bu.dot(n) < 0.72) return this._crash('yan yattı');
        if (n.dot(U) < 0.72) return this._crash('çok dik yamaca indi');
        if (hs > 15) return this._crash('yere çok hızlı değdi');
        this.onGround = true;
      }
      // Gövde: ayakların ortasındaki zemin noktasının üstünde, zemin normali yönünde
      const zAxis = _t.set(0, 0, 1).applyQuaternion(this.quat);
      p.copy(G.center).addScaledVector(n, GEAR_H).addScaledVector(zAxis, -FEET_Z);
      const vu = v.dot(U);
      if (vu < 0) v.addScaledVector(U, -vu);
      // Ayak sürtünmesi
      _t.copy(v).addScaledVector(U, -v.dot(U));
      v.addScaledVector(_t, -(1 - Math.exp(-5 * h)));
      // Yerde gövde zemine oturur (burun yönü korunur)
      const f = _f.set(0, 0, -1).applyQuaternion(this.quat);
      this.quat.slerp(this._orient(_c.copy(n), f, _q), 1 - Math.exp(-6 * h));
    } else if (G.low > 0.05) {
      this.onGround = false;
    }
  }

  /** Gövde parçaları yere ya da ağaç/kayaya çarptı mı */
  _checkHits() {
    const planet = this.planet;
    const d = new THREE.Vector3(), t = new THREE.Vector3();
    for (const { p, label } of PROBES) {
      const w = p.clone().applyQuaternion(this.quat).add(this.position);
      const rr = w.length();
      d.copy(w).divideScalar(rr);
      const terrain = planet.surfaceRadius(d.x, d.y, d.z);
      if (rr < Math.max(terrain, planet.seaLevel)) return this._crash(terrain < planet.seaLevel ? `${label} suya çarptı` : `${label} yere çarptı`);
      if (rr - terrain > 40) continue;
      let hit = null;
      planet.forEachObstacleNear(w, (o) => {
        if (hit || o.disabled) return;
        t.subVectors(w, o.position);
        const dist = t.addScaledVector(d, -t.dot(d)).length();
        const hh = rr - o.position.length();
        if (o.top) { if (hh < o.top && dist < o.radius) hit = o.label || 'kayaya'; return; }
        const height = o.radius * 18;
        if (hh < 0 || hh > height) return;
        const reach = hh < 1.5 ? o.radius : o.radius * 4.5 * (1 - (hh - 1.5) / (height - 1.5)) + o.radius;
        if (dist < reach) hit = 'ağaca';
      });
      if (hit) return this._crash(`${label} ${hit} çarptı`);
    }
  }

  _animate(dt) {
    const P = this.parts;
    const goal = this.gearDown ? 1 : 0;
    if (goal > this.gearT) this.gearT = Math.min(1, this.gearT + dt / 1.5);
    else if (goal < this.gearT) this.gearT = Math.max(0, this.gearT - dt / 1.5);
    const fold = 1 - this.gearT;
    const s = fold * fold * (3 - 2 * fold);
    for (const l of P.legs) { // katlanınca yukarı kalkar ve gövdenin içine çekilir
      l.pivot.rotation.z = s * l.sx * 0.6;
      l.pivot.scale.setScalar(1 - 0.85 * s);
      l.pivot.visible = s < 0.97;
    }
    // Alevler: ana motor gazla, dikey iticiler itkiyle orantılı; hafif titreşir
    const fl = 1 + Math.sin(this._t * 43) * 0.06 + Math.sin(this._t * 71) * 0.05;
    // Kumanda yüzeyleri: yalnızca atmosferde oynar (uzayda ortada durur)
    const air = !this.space.inSpace && this.occupied;
    this.ctl.lerp(air ? this._ctlIn : _v.set(0, 0, 0), 1 - Math.exp(-9 * dt));
    this.brakeT = (this.brakeT || 0) + ((this.airBrake ? 1 : 0) - (this.brakeT || 0)) * (1 - Math.exp(-6 * dt));
    for (const b of P.brakes) b.rotation.x = -this.brakeT * 1.05;
    for (const e of P.elevons) e.hinge.rotation.x = -0.42 * Math.max(-1, Math.min(1, this.ctl.x + e.s * this.ctl.z)); // + : arka kenar yukarı
    P.rudder.rotation.y = 0.4 * this.ctl.y;
    // Manevra iticileri: istenen dönme yönüne tork veren iticiler gaz püskürtür (atmosferde çalışmaz)
    // Kayma: itme yönü (gazın tersi) istenen kaymaya uyan iticiler de püskürtür (burun + kuyruk birlikte)
    const aa = this.angAcc, am = aa.length(), fire = this.space.inSpace && am > 0.06;
    const tl = this.transIn.lengthSq() > 0 && this.space.inSpace ? _tr.copy(this.transIn).normalize() : null;
    for (const r of P.rcs) {
      const wantRot = fire ? Math.max(0, r.torque.dot(_a.copy(aa).divideScalar(am)) - 0.35) / 0.65 * Math.min(1, am / 0.4) : 0;
      const wantTr = tl ? Math.max(0, -r.dir.dot(tl) - 0.5) / 0.5 : 0;
      const want = Math.max(wantRot, wantTr);
      r.k += (want - r.k) * (1 - Math.exp(-(want > r.k ? 30 : 10) * dt));
      if (!(r.k >= 0)) r.k = 0;
      r.gas.visible = r.k > 0.04;
      if (r.gas.visible) {
        const f = 0.9 + Math.random() * 0.2;
        r.gas.scale.set(0.7 + 0.7 * r.k, (0.6 + 1.6 * r.k) * f, 0.7 + 0.7 * r.k);
        const u = r.gas.material.uniforms; u.uK.value = r.k; u.uT.value = this._t;
        // Gaz bulutçuğu sal
        r.spawn -= dt;
        if (r.k > 0.25 && r.spawn <= 0) {
          r.spawn = 0.045 + Math.random() * 0.03;
          const q = P.puffs.find((x) => x.life <= 0);
          if (q) {
            q.life = 1; q.max = 0.45 + Math.random() * 0.25;
            q.m.position.copy(r.tip).addScaledVector(r.dir, 0.2);
            q.vel.copy(r.dir).multiplyScalar(4 + Math.random() * 3).add(_u.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(1.2));
            q.k = r.k; q.m.visible = true;
          }
        }
      }
    }
    for (const q of P.puffs) { // bulutçuklar genişler, yavaşlar ve silinir
      if (q.life <= 0) continue;
      q.life -= dt / q.max;
      if (q.life <= 0) { q.m.visible = false; continue; }
      q.m.position.addScaledVector(q.vel, dt);
      q.vel.multiplyScalar(Math.exp(-2.5 * dt));
      const age = 1 - q.life;
      q.m.scale.setScalar(0.12 + 0.75 * age);
      q.m.material.opacity = 0.32 * q.k * q.life * Math.min(1, age * 6);
    }
    // Seyir motoru takımı: kapsüller gövdeden yana açılır, ağız uzar, halka parlar; alev mavi-mora döner
    const ct = this.cruiseT, ce = ct * ct * (3 - 2 * ct), C = P.cruise;
    C.group.visible = ct > 0.001;
    if (C.group.visible) {
      const a = Math.min(1, ce * 1.4), b = Math.max(0, (ce - 0.3) / 0.7); // önce kapsüller, sonra ağız ve halka
      for (const q of C.pods) {
        q.pod.position.set(q.s * (0.7 + 1.45 * a), 0.25 + 0.6 * a, 4.6 + 0.6 * a);
        q.pod.rotation.z = q.s * (1 - a) * 1.2;
        q.pod.scale.setScalar(0.35 + 0.65 * a);
        q.flame.update(this.cruiseT >= 1 ? this.throttle * 0.8 : 0, dt);
      }
      C.ext.position.set(0, 0, 6.2 + 0.75 * b);
      C.ext.scale.setScalar(0.7 + 0.3 * b);
      C.ring.position.set(0, 0, 6.3 + 0.95 * b);
      C.ring.scale.setScalar(0.4 + 0.6 * b);
      C.ring.rotation.z += dt * (0.6 + this.throttle * 4);
      C.glowMat.emissiveIntensity = 0.4 + 1.2 * b + this.throttle * 1.2 * b;
    }
    P.main.tint = ce;
    P.main.group.position.z = 6.5 + 0.8 * ce;
    P.main.update(this.throttle, dt);
    const hv = (this.hoverUpA ?? this.hoverA) / HOVER_MAX, hd = (this.hoverDnA || 0) / HOVER_MAX;
    for (const hf of P.hover) {
      hf.visible = hv > 0.03;
      hf.scale.set(1, (0.4 + hv * 2.6) * fl, 1);
    }
    for (const hf of P.hoverTop) { // üst iticiler (Shift)
      hf.visible = hd > 0.03;
      hf.scale.set(1, (0.4 + hd * 2.6) * fl, 1);
    }
    P.flameMats.hover.color.setHex(0x8fb6ff).multiplyScalar(0.35 + Math.max(hv, hd) * 0.6);
  }

  _sync() {
    this.model.position.copy(this.position);
    this.model.quaternion.copy(this.quat);
    COLLIDERS.forEach(([x, z, r], i) => {
      const c = this.colliders[i];
      c.position.set(x, 0, z).applyQuaternion(this.quat).add(this.position);
      c.radius = r;
      c.disabled = this.occupied || !this.active;
    });
  }
}
