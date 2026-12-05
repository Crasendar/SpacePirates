import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildShip } from '../spaceship.js';
import { buildPlane } from '../airplane.js';

// STİL PROTOTİPİ (oyunu değiştirmez): araçların tasarım dilinden türetilmiş çevre — arazi, kaya, bitki, maden.
// Kurallar: docs/STYLE_GUIDE.md. Doku yok; köşe rengi + flatShading; düşük kenarlı ilkel şekiller; nötr alan + küçük vurgu.

const PAL = {
  grassL: 0x8fae6a, grassD: 0x6f9152, sand: 0xd9c9a3, soil: 0xa98a64,
  rockL: 0xa3a39c, rock: 0x7d7f80, rockD: 0x55585c,
  trunk: 0x5b4636, pine: 0x56784a, leaf: 0x7d9c55, autumn: 0xdf8a3e,
  copper: 0xdf6a2e, crystal: 0x5fa8c8, iron: 0x3b3f46, fleck: 0xc9b9a0, water: 0x5fa8c8,
};

// Tohumlu rastgele + basit değer gürültüsü (bağımlılık yok)
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const vnoise = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const fbm = (x, y) => vnoise(x, y) * 0.6 + vnoise(x * 2.1, y * 2.1) * 0.28 + vnoise(x * 4.3, y * 4.3) * 0.12;

const SIZE = 150, STEP = 3.6;
const pathD = (x, z) => Math.abs(z - 10 * Math.sin(x / 22) - 4); // kıvrımlı patika
function heightAt(x, z) {
  let h = (fbm(x / 38 + 3, z / 38) - 0.45) * 9;
  // Kuzeyde sırt ve yalıyar: kaya yamacı
  const ridge = Math.max(0, (-z - 28) / 30);
  h += ridge * ridge * 16 * (0.6 + 0.8 * fbm(x / 20 + 5, 1)) + Math.max(0, (-z - 40)) * 0.25 * (0.5 + fbm(x / 12, z / 12));
  // Ortada araçlar için düz alan, güneybatıda gölet çukuru
  const c = Math.hypot(x, z); if (c < 24) h *= Math.min(1, Math.max(0, (c - 14) / 10)) ** 2;
  const p = Math.hypot(x + 42, z - 38); if (p < 18) h -= (1 - p / 18) * 3.2;
  return h;
}

function vertexColorGeo(geo, colorOf) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.attributes.position, n = pos.count, col = new Float32Array(n * 3);
  const c = new THREE.Color(), a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), nrm = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); d.fromBufferAttribute(pos, i + 2);
    nrm.subVectors(d, b).cross(a.clone().sub(b)).normalize();
    const cen = a.clone().add(b).add(d).divideScalar(3);
    colorOf(c, cen, nrm, i / 3);
    for (let k = 0; k < 3; k++) c.toArray(col, (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
const jitterC = (c, amt) => c.offsetHSL(0, 0, (rnd() - 0.5) * amt);

function buildTerrain(mat) {
  const N = Math.round(SIZE / STEP);
  const P = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const edge = i === 0 || j === 0 || i === N || j === N;
    const x = -SIZE / 2 + i * STEP + (edge ? 0 : (hash(i, j) - 0.5) * 1.6);
    const z = -SIZE / 2 + j * STEP + (edge ? 0 : (hash(j + 9, i) - 0.5) * 1.6);
    P.push(new THREE.Vector3(x, heightAt(x, z), z));
  }
  const pos = [];
  const push = (v) => pos.push(v.x, v.y, v.z);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = P[j * (N + 1) + i], b = P[j * (N + 1) + i + 1], c = P[(j + 1) * (N + 1) + i], d = P[(j + 1) * (N + 1) + i + 1];
    if ((i + j) % 2) { push(a); push(c); push(b); push(b); push(c); push(d); } else { push(a); push(c); push(d); push(a); push(d); push(b); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const g = vertexColorGeo(geo, (c, cen, n) => {
    const slope = 1 - n.y;
    if (slope > 0.32) { c.setHex(slope > 0.5 ? PAL.rockD : PAL.rock); jitterC(c, 0.05); return; }
    if (slope > 0.2) { c.setHex(PAL.soil); jitterC(c, 0.04); return; }
    if (Math.hypot(cen.x + 42, cen.z - 38) < 15) { c.setHex(PAL.sand); jitterC(c, 0.03); return; } // gölet kıyısı
    if (pathD(cen.x, cen.z) < 2.6 && Math.hypot(cen.x, cen.z) > 20) { c.setHex(PAL.sand); jitterC(c, 0.03); return; }
    c.setHex(fbm(cen.x / 16, cen.z / 16) > 0.5 ? PAL.grassL : PAL.grassD); jitterC(c, 0.02);
  });
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  return m;
}

// Kaya: düşük alt bölmeli ikosahedron, köşeleri kaydırılmış; üst yüzler açık "taç"
function rockGeo(r, flat = 0.7) {
  const g = new THREE.IcosahedronGeometry(r, 0).toNonIndexed();
  const p = g.attributes.position, key = new Map();
  for (let i = 0; i < p.count; i++) { // aynı köşe aynı kaydırmayı alsın (çatlak olmasın)
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!key.has(k)) key.set(k, [(rnd() - 0.5) * r * 0.45, (rnd() - 0.5) * r * 0.35, (rnd() - 0.5) * r * 0.45]);
    const o = key.get(k);
    p.setXYZ(i, p.getX(i) + o[0], (p.getY(i) + o[1]) * flat, p.getZ(i) + o[2]);
  }
  return vertexColorGeo(g, (c, cen, n) => { c.setHex(n.y > 0.75 ? PAL.rockL : n.y < -0.2 ? PAL.rockD : PAL.rock); jitterC(c, 0.05); });
}
// Kristal: 6 kenarlı prizma + sivri uç
function crystalGeo(r, h) {
  const body = new THREE.CylinderGeometry(r, r * 1.1, h, 6, 1).translate(0, h / 2, 0);
  const tip = new THREE.ConeGeometry(r, r * 1.6, 6).translate(0, h + r * 0.8, 0);
  return [body, tip];
}

function addMesh(parent, geo, mat, pos, rotY = 0, s = 1) {
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(pos); m.rotation.y = rotY; m.scale.setScalar(s);
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m);
  return m;
}
// Yerleştirme: gerçek arazi yüzeyine ışınla (köşeler kaydırıldığı için formül yüksekliği tam tutmaz)
let terrainMesh = null;
const _ray = new THREE.Raycaster(), _down = new THREE.Vector3(0, -1, 0);
const ground = (x, z) => {
  _ray.set(new THREE.Vector3(x, 200, z), _down);
  const h = terrainMesh && _ray.intersectObject(terrainMesh, false)[0];
  lastSlope = h && h.face ? 1 - Math.abs(h.face.normal.y) : 0;
  return new THREE.Vector3(x, h ? h.point.y : heightAt(x, z), z);
};
let lastSlope = 0; // son ground() noktasındaki eğim (0 düz, 1 dik)

function buildScene(scene) {
  const nature = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8, metalness: 0 });
  const solid = (hex, extra = {}) => new THREE.MeshStandardMaterial({ color: hex, flatShading: true, roughness: 0.8, metalness: 0, ...extra });
  terrainMesh = buildTerrain(nature);
  scene.add(terrainMesh);
  terrainMesh.updateMatrixWorld(true);

  // Gölet: düz turkuaz yüzey (araç camı rengi)
  const water = new THREE.Mesh(new THREE.CircleGeometry(13, 10).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: PAL.water, flatShading: true, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.85 }));
  water.position.set(-42, heightAt(-42, 38) + 1.6, 38);
  scene.add(water);

  // Kayalar: sırt eteğinde kümeler + dağınık tekler
  const rocks = [];
  const rockAt = (x, z, r, flat) => { const g = rockGeo(r, flat); const p = ground(x, z); rocks.push(addMesh(scene, g, nature, p.add(new THREE.Vector3(0, r * (0.15 - 1.2 * lastSlope), 0)), rnd() * 6)); }; // yamaçta gömülür
  for (let i = 0; i < 26; i++) { const x = (rnd() - 0.5) * 130, z = -30 - rnd() * 30; rockAt(x, z, 1.2 + rnd() * 3.2, 0.6 + rnd() * 0.3); }
  for (let i = 0; i < 14; i++) { const x = (rnd() - 0.5) * 130, z = (rnd() - 0.2) * 70; if (Math.hypot(x, z) > 26) rockAt(x, z, 0.5 + rnd() * 1.2, 0.6); }

  // Maden kaynakları: kaya tabanı + kristal / cevher parçaları (araç paletinin vurguları)
  const crystalMat = solid(PAL.crystal, { roughness: 0.25, metalness: 0.2, emissive: 0x153848, emissiveIntensity: 0.6 });
  const copperMat = solid(PAL.copper, { roughness: 0.45, metalness: 0.35 });
  const ironMat = solid(PAL.iron, { roughness: 0.55, metalness: 0.4 });
  const fleckMat = solid(PAL.fleck, { roughness: 0.6 });
  const ore = (x, z, kind) => {
    const base = ground(x, z);
    const grp = new THREE.Group(); grp.position.copy(base); grp.rotation.y = rnd() * 6; scene.add(grp);
    addMesh(grp, rockGeo(1.6, 0.55), nature, new THREE.Vector3(0, 0.3, 0));
    if (kind === 'crystal') {
      for (let k = 0; k < 6; k++) {
        const [b, t] = crystalGeo(0.22 + rnd() * 0.18, 0.9 + rnd() * 1.4);
        const c = new THREE.Group(); c.position.set((rnd() - 0.5) * 1.6, 0.5, (rnd() - 0.5) * 1.6);
        c.rotation.set((rnd() - 0.5) * 0.9, rnd() * 6, (rnd() - 0.5) * 0.9);
        addMesh(c, b, crystalMat, new THREE.Vector3()); addMesh(c, t, crystalMat, new THREE.Vector3());
        grp.add(c);
      }
    } else { // bakır / demir: kayaya gömülü köşeli cevher parçaları
      const m = kind === 'copper' ? copperMat : ironMat;
      for (let k = 0; k < 7; k++) {
        const g = new THREE.OctahedronGeometry(0.28 + rnd() * 0.25, 0);
        const a = rnd() * Math.PI * 2, e = 0.2 + rnd() * 0.9;
        const p = new THREE.Vector3(Math.cos(a) * 1.25 * Math.cos(e), 0.3 + Math.sin(e) * 0.95, Math.sin(a) * 1.25 * Math.cos(e));
        const mm = addMesh(grp, g, m, p); mm.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
        if (kind === 'iron' && k % 2 === 0) addMesh(grp, new THREE.OctahedronGeometry(0.12, 0), fleckMat, p.clone().multiplyScalar(1.12));
      }
    }
  };
  ore(15, -21, 'crystal'); ore(5, -24, 'copper'); ore(-5, -21, 'iron'); ore(40, 18, 'copper'); ore(-18, 30, 'crystal');

  // Ağaçlar
  const trunkMat = solid(PAL.trunk);
  const pine = (x, z, s) => { // 6 kenarlı katmanlı koniler, kalın gövde
    const grp = new THREE.Group(); grp.position.copy(ground(x, z)).y -= 0.25; grp.rotation.y = rnd() * 6; grp.scale.setScalar(s); scene.add(grp);
    addMesh(grp, new THREE.CylinderGeometry(0.28, 0.4, 2.2, 6).translate(0, 1.1, 0), trunkMat, new THREE.Vector3());
    for (let k = 0; k < 3; k++) {
      const r = 2.3 - k * 0.6, h = 2.6 - k * 0.35;
      const g = vertexColorGeo(new THREE.ConeGeometry(r, h, 7).translate(0, 1.7 + k * 1.45 + h / 2, 0), (c, cen, n) => { c.setHex(PAL.pine); c.offsetHSL(0, 0, n.y > 0.5 ? 0.04 : -0.02 + (rnd() - 0.5) * 0.03); });
      addMesh(grp, g, nature, new THREE.Vector3());
    }
  };
  const round = (x, z, s, autumn = false) => { // yuvarlak taç: 2–3 ikosahedron kümesi
    const grp = new THREE.Group(); grp.position.copy(ground(x, z)).y -= 0.25; grp.rotation.y = rnd() * 6; grp.scale.setScalar(s); scene.add(grp);
    addMesh(grp, new THREE.CylinderGeometry(0.22, 0.34, 2.6, 6).translate(0, 1.3, 0), trunkMat, new THREE.Vector3());
    const hex = autumn ? PAL.autumn : PAL.leaf;
    const blobs = [[0, 3.6, 0, 1.7], [0.9, 3.1, 0.3, 1.15], [-0.7, 3.2, -0.5, 1.2]];
    for (const [bx, by, bz, br] of blobs) {
      const g = vertexColorGeo(new THREE.IcosahedronGeometry(br, 0).scale(1, 0.85, 1).translate(bx, by, bz), (c, cen, n) => { c.setHex(hex); c.offsetHSL(0, 0, n.y > 0.4 ? 0.05 : -0.03); });
      addMesh(grp, g, nature, new THREE.Vector3());
    }
  };
  const bush = (x, z, s) => {
    const g = vertexColorGeo(new THREE.IcosahedronGeometry(0.8, 0).scale(1.2, 0.7, 1), (c, cen, n) => { c.setHex(PAL.leaf); c.offsetHSL(0, 0, n.y > 0.4 ? 0.03 : -0.05); });
    addMesh(scene, g, nature, ground(x, z).add(new THREE.Vector3(0, 0.3, 0)), rnd() * 6, s);
  };
  const flowerMat = solid(PAL.copper, { roughness: 0.7 }), stemMat = solid(PAL.grassD);
  const flower = (x, z) => {
    const p = ground(x, z);
    addMesh(scene, new THREE.CylinderGeometry(0.03, 0.03, 0.45, 4).translate(0, 0.22, 0), stemMat, p);
    addMesh(scene, new THREE.OctahedronGeometry(0.11, 0), flowerMat, p.clone().add(new THREE.Vector3(0, 0.5, 0)), rnd() * 6);
  };
  const free = (x, z, r) => Math.hypot(x, z) > r && Math.hypot(x - 5, z + 22) > 12 && pathD(x, z) > 4 && Math.hypot(x + 42, z - 38) > 15;
  for (let i = 0; i < 70; i++) {
    const x = (rnd() - 0.5) * 140, z = (rnd() - 0.5) * 140;
    if (!free(x, z, 30) || heightAt(x, z) > 14) continue;
    ground(x, z); if (lastSlope > 0.18) continue; // ağaçlar dik yamaçta durmaz
    const t = rnd();
    if (z < -10 || t < 0.45) pine(x, z, 0.85 + rnd() * 0.6); else round(x, z, 0.8 + rnd() * 0.5, t > 0.9);
  }
  for (let i = 0; i < 40; i++) { const x = (rnd() - 0.5) * 130, z = (rnd() - 0.5) * 120; if (free(x, z, 22)) bush(x, z, 0.7 + rnd() * 0.7); }
  for (let i = 0; i < 60; i++) { const x = (rnd() - 0.5) * 110, z = (rnd() - 0.2) * 90; if (free(x, z, 20)) flower(x, z); }

  // Karşılaştırma için araçlar: Gezgin (ayaklar açık) ve Kartal
  const ship = buildShip();
  ship.group.position.set(-6, 2.25, 2); ship.group.rotation.y = 0.6;
  ship.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  for (const k of ['main', 'hover', 'hoverTop']) { const f = ship[k]; (Array.isArray(f) ? f : [f]).forEach((x) => { const gg = x && (x.group || x); if (gg && gg.isObject3D) gg.visible = false; }); }
  if (ship.cruise) ship.cruise.group.visible = false;
  ship.group.traverse((o) => { if (o.material && o.material.blending === THREE.AdditiveBlending) o.visible = false; }); // alevler kapalı
  scene.add(ship.group);
  const plane = buildPlane();
  plane.group.position.set(9, 1.75, -4); plane.group.rotation.y = -2.2;
  plane.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(plane.group);
}

// --- Sahne ---
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc7d8e0);
scene.fog = new THREE.FogExp2(0xc7d8e0, 0.0065);
const sun = new THREE.DirectionalLight(0xfff0d8, 3);
sun.position.set(-60, 90, 40);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 1, far: 300 });
sun.shadow.bias = -0.0005;
scene.add(sun, new THREE.HemisphereLight(0xc4dcff, 0x5a4a30, 1.1));
buildScene(scene);

const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.2, 800);
const VIEWS = {
  a: [[22, 13, 26], [0, 2, -4]],      // araçlar + arka plandaki sırt
  b: [[5, 7, -3], [5, 1, -22]],  // maden kaynakları yakın (kristal, bakır, demir)
  c: [[60, 40, 70], [-5, 4, -10]],    // geniş görünüm
};
const v = VIEWS[new URLSearchParams(location.search).get('view') || 'a'] || VIEWS.a;
camera.position.set(...v[0]);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(...v[1]);
controls.update();
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
window.proto = { scene, camera, renderer, controls };
