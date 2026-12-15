import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { applyWind } from './wind.js';
import { chainShader } from './shading.js';

// Oyuncunun çevresinde rüzgârda sallanan çimen ve kır çiçekleri.
// Gezegen hücrelere bölünür; her hücrenin çimeni aynı seed'den üretilir (geri gelince aynı yerde durur)
// ve önbelleğe alınır. Oyuncu yürüdükçe yalnızca yakındaki hücreler çizilir; kenarda çimen küçülerek kaybolur.
// Tasarım: her yere eşit serpilmiş ince yapraklar yerine, kavisli yapraklardan oluşan dolgun demetler;
// büyük ölçekli bir maskeyle gür kümeler ve aralarda zeminin göründüğü seyrek yerler (tekdüze halı olmasın).

const CELL = 6;
const RADIUS = 34;
const SAMPLES = 80;    // hücre başına deneme sayısı
const MAX = 12000;
const MAX_FLOWERS = 900;
const REBUILD_DIST = 3;

const Y = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qy = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();

function cellKey(ix, iy, iz) {
  return ((ix + 512) * 1024 + (iy + 512)) * 1024 + (iz + 512);
}

/** İki yüzlü üçgen ekler (DoubleSide arka yüzü karartıyordu); normaller yukarı: iki yüz de aydınlık. */
function pushTri(pos, col, nrm, a, b, c, ca, cb, cc) {
  pos.push(...a, ...b, ...c, ...b, ...a, ...c);
  col.push(ca, ca, ca, cb, cb, cb, cc, cc, cc, cb, cb, cb, ca, ca, ca, cc, cc, cc);
  for (let k = 0; k < 6; k++) nrm.push(0, 1, 0);
}

function finish(pos, col, nrm) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return g;
}

/** Çimen demeti (araç dili: az sayıda geniş, düz, köşeli yaprak; kavis yok). Kökü koyu, ucu biraz açık. */
function tuftGeometry() {
  const pos = [], col = [], nrm = [];
  const rand = mulberry32(77);
  const blades = 3;
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + rand() * 0.5;
    const ca = Math.cos(a), sa = Math.sin(a);
    const h = 0.34 + rand() * 0.2, w = 0.09 + rand() * 0.03, lean = 0.14 + rand() * 0.08;
    const ox = ca * 0.04, oz = sa * 0.04, px = -sa, pz = ca;
    const b0 = [ox + px * w, 0, oz + pz * w], b1 = [ox - px * w, 0, oz - pz * w];
    const m = [ox + ca * lean * 0.45, h * 0.55, oz + sa * lean * 0.45];
    const tip = [ox + ca * lean, h, oz + sa * lean];
    pushTri(pos, col, nrm, b0, b1, m, 0.62, 0.62, 0.9);
    pushTri(pos, col, nrm, b0, m, tip, 0.62, 0.9, 1.04);
    pushTri(pos, col, nrm, b1, tip, m, 0.62, 1.04, 0.9);
  }
  return finish(pos, col, nrm);
}

/** Kır çiçeği: ince sap + beş yapraklı küçük taç (rengi örnek rengiyle verilir; sap yeşil kalır). */
function flowerGeometry() {
  const pos = [], col = [], nrm = [];
  const stemH = 0.34;
  // Sap: çapraz iki ince dörtgen. Renk çarpanı negatif değil; sapı yeşile yakın tutmak için koyu.
  for (const [dx, dz] of [[0.012, 0], [0, 0.012]]) {
    pushTri(pos, col, nrm, [-dx, 0, -dz], [dx, 0, dz], [dx, stemH, dz], 0.25, 0.25, 0.3);
    pushTri(pos, col, nrm, [-dx, 0, -dz], [dx, stemH, dz], [-dx, stemH, -dz], 0.25, 0.3, 0.3);
  }
  // Taç: küçük köşeli sekizyüzlü (araçlardaki ayrıntı parçaları gibi)
  const r = 0.075, cy = stemH + 0.05;
  const T = [0, cy + r, 0], B = [0, cy - r, 0];
  const ring = [[r, cy, 0], [0, cy, r], [-r, cy, 0], [0, cy, -r]];
  for (let k = 0; k < 4; k++) {
    const p = ring[k], q = ring[(k + 1) % 4];
    pushTri(pos, col, nrm, T, p, q, 1, 0.95, 0.95);
    pushTri(pos, col, nrm, B, q, p, 0.8, 0.8, 0.8);
  }
  return finish(pos, col, nrm);
}

// Kır çiçeği renkleri: sade, birbirine uyumlu (beyaz papatya, sarı düğün çiçeği, soluk mor)
const FLOWER_COLORS = [0xe9e3d3, 0xdf8a3e, 0xe2c25a, 0xe9e3d3]; // krem, araç turuncusu, sarı
// Sap rengi: çiçeğin tacı beyaz/sarı/mor olsa da sap çarpanı yeşile döndürsün diye
const STEM_TINT = new THREE.Color(0x6f9a45);

export class Grass {
  constructor(planet, scene) {
    this.planet = planet;
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });
    applyWind(material, { amp: 0.12, height: 0.6, fadeRadius: RADIUS });

    this.mesh = new THREE.InstancedMesh(tuftGeometry(), material, MAX);
    this.mesh.setColorAt(0, _c.set(0xffffff)); // instanceColor dizisini oluştur
    this.mesh.count = 0;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    // Çiçekler: taç rengi örnek renginden; sap kısmı köşe rengiyle koyulaştırılır ve yeşile çekilir
    const fMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });
    applyWind(fMat, { amp: 0.1, height: 0.5, fadeRadius: RADIUS });
    chainShader(fMat, 'flower-stem', (shader) => {
      shader.uniforms.uStem = { value: STEM_TINT };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uStem;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nif (vColor.r < 0.35) diffuseColor.rgb = uStem * 0.8;');
    });
    this.flowers = new THREE.InstancedMesh(flowerGeometry(), fMat, MAX_FLOWERS);
    this.flowers.setColorAt(0, _c.set(0xffffff));
    this.flowers.count = 0;
    this.flowers.frustumCulled = false;
    scene.add(this.flowers);

    this.cache = new Map();
    this.lastCenter = null;
  }

  _cell(ix, iy, iz) {
    const key = cellKey(ix, iy, iz);
    let data = this.cache.get(key);
    if (data) return data;

    const planet = this.planet;
    const R = planet.radius;
    const rand = mulberry32(Math.imul(key, 2654435761) ^ 0x51ed);
    const mats = [], cols = [], fMats = [], fCols = [];
    for (let i = 0; i < SAMPLES; i++) {
      _d.set((ix + rand()) * CELL, (iy + rand()) * CELL, (iz + rand()) * CELL).normalize();
      // Küreye izdüşen nokta yine bu hücrede mi? (her yerde eşit yoğunluk için)
      if (Math.floor((_d.x * R) / CELL) !== ix || Math.floor((_d.y * R) / CELL) !== iy ||
          Math.floor((_d.z * R) / CELL) !== iz) continue;
      // Gür kümeler / seyrek yerler: büyük ölçekli maske (aynı yerde hep aynı)
      const patch = planet.nDetail(_d.x * 45, _d.y * 45 + 3.1, _d.z * 45);
      const dense = Math.min(1, Math.max(0, (patch + 0.25) / 0.5));
      const keep = rand();
      if (keep > 0.18 + dense * 0.82) continue;
      const r = planet.surfaceRadius(_d.x, _d.y, _d.z, _n);
      if (!planet.grassColor(_c, r - R, _n.dot(_d), _d.x, _d.y, _d.z)) continue;

      _q.setFromUnitVectors(Y, _d).multiply(_qy.setFromAxisAngle(Y, rand() * Math.PI * 2));
      _p.copy(_d).multiplyScalar(r - 0.03);
      if (rand() < 0.03 + 0.05 * (1 - dense)) {
        // Kır çiçeği: daha çok çimenin seyrek olduğu yerlerde
        _s.setScalar(0.8 + rand() * 0.5);
        _m.compose(_p, _q, _s);
        fMats.push(..._m.elements);
        _c.set(FLOWER_COLORS[Math.floor(rand() * FLOWER_COLORS.length)]);
        fCols.push(_c.r, _c.g, _c.b);
        continue;
      }
      // Gür yerde demetler daha uzun ve geniş
      const sc = (0.65 + rand() * 0.45) * (0.75 + dense * 0.5);
      _s.set(sc * (0.9 + rand() * 0.4), sc, sc * (0.9 + rand() * 0.4));
      _m.compose(_p, _q, _s);
      mats.push(..._m.elements);
      const v = 0.9 + rand() * 0.2;
      cols.push(_c.r * v, _c.g * v, _c.b * v);
    }
    data = {
      matrices: new Float32Array(mats), colors: new Float32Array(cols), count: cols.length / 3,
      fMatrices: new Float32Array(fMats), fColors: new Float32Array(fCols), fCount: fCols.length / 3,
    };
    this.cache.set(key, data);
    return data;
  }

  /** Kazılan bölgenin çimenini yeniden üret (artık orada çimen bitmez). */
  invalidate(point) {
    const R = this.planet.radius;
    const d = point.clone().normalize().multiplyScalar(R);
    const cx = Math.floor(d.x / CELL), cy = Math.floor(d.y / CELL), cz = Math.floor(d.z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      this.cache.delete(cellKey(cx + i, cy + j, cz + k));
    }
    this.lastCenter = null; // bir sonraki update'te yeniden kur
  }

  /** Çimen yoğunluğu 0..1 (grafik ayarı): her hücrenin demetlerinden bu oranı çizilir; 0 = çimen yok */
  setDensity(d) {
    this.density = d;
    this.lastCenter = null; // hemen yeniden kur
    this.mesh.visible = this.flowers.visible = d > 0;
  }

  /** Çimenin güneş gölgesi alıp almayacağı (düşük/orta ayarda kapalı) */
  setShadows(on) {
    this.mesh.receiveShadow = on;
  }

  update(playerPos) {
    if ((this.density ?? 1) <= 0) return;
    if (this.lastCenter && this.lastCenter.distanceTo(playerPos) < REBUILD_DIST) return;
    this.lastCenter = (this.lastCenter || new THREE.Vector3()).copy(playerPos);

    const R = this.planet.radius;
    const center = _p.copy(playerPos).normalize().multiplyScalar(R).clone();
    const cx = Math.floor(center.x / CELL), cy = Math.floor(center.y / CELL), cz = Math.floor(center.z / CELL);
    const range = Math.ceil(RADIUS / CELL) + 1;
    const mArr = this.mesh.instanceMatrix.array, cArr = this.mesh.instanceColor.array;
    const fmArr = this.flowers.instanceMatrix.array, fcArr = this.flowers.instanceColor.array;
    let n = 0, f = 0;

    if (this.cache.size > 900) this.cache.clear();

    for (let i = -range; i <= range; i++) {
      for (let j = -range; j <= range; j++) {
        for (let k = -range; k <= range; k++) {
          _d.set((cx + i + 0.5) * CELL, (cy + j + 0.5) * CELL, (cz + k + 0.5) * CELL);
          if (_d.distanceTo(center) > RADIUS + CELL) continue;
          // Küre yüzeyine değmeyen hücreleri atla
          if (Math.abs(_d.length() - R) > CELL) continue;
          const data = this._cell(cx + i, cy + j, cz + k);
          const dens = this.density ?? 1;
          const take = Math.min(Math.floor(data.count * dens), MAX - n);
          if (take > 0) {
            mArr.set(data.matrices.subarray(0, take * 16), n * 16);
            cArr.set(data.colors.subarray(0, take * 3), n * 3);
            n += take;
          }
          const ft = Math.min(Math.floor(data.fCount * dens), MAX_FLOWERS - f);
          if (ft > 0) {
            fmArr.set(data.fMatrices.subarray(0, ft * 16), f * 16);
            fcArr.set(data.fColors.subarray(0, ft * 3), f * 3);
            f += ft;
          }
        }
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    this.flowers.count = f;
    this.flowers.instanceMatrix.needsUpdate = true;
    this.flowers.instanceColor.needsUpdate = true;
  }
}
