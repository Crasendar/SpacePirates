import * as THREE from 'three';
import { createNoise3D, mulberry32, fbm, ridged, smoothstep, randomDirection } from './noise.js';

// Gezegen: gürültüyle şekillendirilmiş, düz gölgeli (low poly) bir küre + okyanus.
// Yüzey yüksekliği, karakterin üzerinde yürüyebilmesi için üçgen bazında sorgulanabilir.

const EDGE = 4.75;     // hedef üçgen kenarı (m); ikosahedron alt bölmesi yarıçapa göre seçilir
const TRI_CELL = 6;    // Üçgen arama ızgarasının hücre boyu (birim)
const OBS_CELL = 8;    // Engel (ağaç/kaya) arama ızgarasının hücre boyu

function cellKey(ix, iy, iz) {
  return ((ix + 512) * 1024 + (iy + 512)) * 1024 + (iz + 512);
}

// Araçların tasarım dilinden türetilmiş palet (docs/STYLE_GUIDE.md): hafif desatüre nötr alanlar
const PALETTE = {
  deep: new THREE.Color(0x4a6670),
  shallow: new THREE.Color(0xb9ab84),
  sand: new THREE.Color(0xd9c9a3),
  grass: new THREE.Color(0x80a15c),    // adaçayı yeşili çayır (oyunun güneşi prototipten parlak: bir ton koyu)
  grassDry: new THREE.Color(0xa2a663), // kuru çayır
  forest: new THREE.Color(0x67894b),
  rock: new THREE.Color(0x7d7f80),
  rockDark: new THREE.Color(0x55585c),
  snow: new THREE.Color(0xe9e3d3),     // Gezgin gövde kremi
  dirt: new THREE.Color(0x8a6e4e),
  // Prototip orman alanının zemini
  moss: new THREE.Color(0x627f4a),
  needles: new THREE.Color(0x8a7350),
  soil: new THREE.Color(0x6e5a44),
  forestGrass: new THREE.Color(0x6f9152),
};

const _floor = new THREE.Color();

/** Üçgenin üç köşe rengini ortalamasına eşitler (yüz başına tek renk) ve hafif, sabit bir ton farkı ekler:
 *  komşu yüzeyler ışıktan bağımsız da birbirinden ayrışır (araç plakaları gibi). */
function flatFaceColors(c, t0, t1) {
  for (let t = t0; t < t1; t++) {
    const o = t * 9;
    const j = 1 + ((((t * 2654435761) >>> 0) % 1000) / 1000 - 0.5) * 0.05; // ±%2.5
    for (let k = 0; k < 3; k++) {
      const m = (c[o + k] + c[o + 3 + k] + c[o + 6 + k]) / 3 * j;
      c[o + k] = c[o + 3 + k] = c[o + 6 + k] = m;
    }
  }
}
const MAX_DIG_DEPTH = 8; // doğal zeminin en fazla bu kadar altına kazılabilir
const MAX_RAISE = 8;     // ve en fazla bu kadar üstüne toprak yığılabilir

export class Planet {
  constructor({ seed = 1337, radius = 400 } = {}) {
    this.seed = seed;
    this.radius = radius;
    this.seaLevel = radius; // deniz seviyesi = taban yarıçapı

    const rand = mulberry32(seed);
    this.nCont = createNoise3D(rand);
    this.nMount = createNoise3D(rand);
    this.nHill = createNoise3D(rand);
    this.nDetail = createNoise3D(rand);
    this.nBiome = createNoise3D(rand);

    this.group = new THREE.Group();
    this.triHash = new Map();
    this.obsHash = new Map();
    this.digHash = new Map(); // kazılmış noktalar (çimen bitmesin diye)

    this._buildTerrain();
    this._buildWater();
  }

  /** Birim yön vektörü için deniz seviyesine göre yükseklik (birim). */
  heightAt(x, y, z) {
    const c = fbm(this.nCont, x * 1.2 + 3.1, y * 1.2, z * 1.2, 3) * 1.8; // 3 oktav: büyük, yumuşak kıtalar
    let h = c * 24 + 4;
    if (h > 0) h *= 0.4; // karada yükselti farkı az: geniş düz ovalar (denizler etkilenmez)

    const mountainMask = smoothstep(0.4, 0.8, c); // dağlar daha az bölgede, ovadan ayrı yükselir
    if (mountainMask > 0) {
      // Geniş tabanlı, yuvarlak sırtlı, alçak dağlar (3 oktav: sivri küçük çıkıntı yok)
      const r = ridged(this.nMount, x * 1.2, y * 1.2, z * 1.2, 3, 0.25);
      h += Math.max(0, r - 0.3) * 30 * mountainMask;
    }

    // Tepeler yalnızca bazı bölgelerde; geri kalan yerler düz ova
    const hillRegion = smoothstep(0.05, 0.35, fbm(this.nHill, x * 2.5 + 20, y * 2.5, z * 2.5, 2));
    h += fbm(this.nHill, x * 9, y * 9, z * 9, 2) * 3 * hillRegion * smoothstep(-0.2, 0.3, c);
    h += this.nDetail(x * 34, y * 34, z * 34) * 0.3;

    // Seyrek, geniş tabanlı yüksek dağlar: zirveleri 100 m'yi aşar (karlı)
    const pk = smoothstep(0.2, 0.75, fbm(this.nMount, x * 0.45 + 40, y * 0.45, z * 0.45, 2)) * smoothstep(-0.05, 0.25, c);
    if (pk > 0) {
      const shape = pk * pk * (3 - 2 * pk);
      h += shape * 135 + fbm(this.nHill, x * 3 + 9, y * 3, z * 3, 2) * 5 * shape; // hafif engebe, dik sırt yok
    }

    if (h > 0) {
      // Sahilleri düzleştir
      h *= 0.35 + 0.65 * smoothstep(0, 5, h);
    } else {
      h = Math.max(h * 1.4, -30);
    }
    return h;
  }

  /** Orman yoğunluğu (-1..1). Hem renk hem ağaç yerleşimi için kullanılır. */
  forestAt(x, y, z) {
    return fbm(this.nBiome, x * 5 + 11, y * 5, z * 5, 3);
  }

  dryAt(x, y, z) {
    return fbm(this.nBiome, x * 2.3 + 50, y * 2.3, z * 2.3, 2);
  }

  _buildTerrain() {
    const detail = Math.round(this.radius / EDGE); // 20 * (detail+1)^2 üçgen
    const geo = new THREE.IcosahedronGeometry(1, detail); // indekssiz -> her üçgen bağımsız
    geo.deleteAttribute('uv');
    const pos = geo.attributes.position;
    const arr = pos.array;
    const vCount = pos.count;
    const triCount = vCount / 3;
    const R = this.radius;

    // Üçgenleri 24 küp-alt-bölgesine (6 yüz × 2×2) sırala: görünmeyen arka yüzler çizilmez (chunk culling)
    const CHUNKS = 24;
    const triChunk = new Uint8Array(triCount);
    const chunkCounts = new Uint32Array(CHUNKS);
    const chunkSum = new Float64Array(CHUNKS * 3);
    for (let t = 0; t < triCount; t++) {
      const o = t * 9;
      const mx = arr[o] + arr[o + 3] + arr[o + 6];
      const my = arr[o + 1] + arr[o + 4] + arr[o + 7];
      const mz = arr[o + 2] + arr[o + 5] + arr[o + 8];
      const ax = Math.abs(mx), ay = Math.abs(my), az = Math.abs(mz);
      let face, u, v;
      if (ax >= ay && ax >= az) { face = mx >= 0 ? 0 : 1; u = my; v = mz; }
      else if (ay >= az) { face = my >= 0 ? 2 : 3; u = mx; v = mz; }
      else { face = mz >= 0 ? 4 : 5; u = mx; v = my; }
      const c = face * 4 + (u >= 0 ? 1 : 0) + (v >= 0 ? 2 : 0);
      triChunk[t] = c;
      chunkCounts[c]++;
      chunkSum[c * 3] += mx;
      chunkSum[c * 3 + 1] += my;
      chunkSum[c * 3 + 2] += mz;
    }
    const chunkOffsets = new Uint32Array(CHUNKS);
    for (let c = 1; c < CHUNKS; c++) chunkOffsets[c] = chunkOffsets[c - 1] + chunkCounts[c - 1];
    const sorted = new Float32Array(arr.length);
    const cursor = chunkOffsets.slice();
    for (let t = 0; t < triCount; t++) {
      const dst = cursor[triChunk[t]]++ * 9;
      const src = t * 9;
      for (let k = 0; k < 9; k++) sorted[dst + k] = arr[src + k];
    }
    arr.set(sorted);

    // Aynı köşe birden çok üçgende tekrarlanır: her benzersiz köşeye bir kimlik ver,
    // yüksekliği bir kez hesapla. Kimlikler yumuşak normaller için de kullanılır.
    const cache = new Map();
    const vid = new Uint32Array(vCount);
    const heights = [];
    const udirList = []; // benzersiz köşelerin birim yönleri
    for (let i = 0; i < vCount; i++) {
      let x = arr[i * 3], y = arr[i * 3 + 1], z = arr[i * 3 + 2];
      const l = Math.hypot(x, y, z);
      x /= l; y /= l; z /= l;
      const key =
        ((Math.round(x * 20000) + 20000) * 40001 + (Math.round(y * 20000) + 20000)) * 40001 +
        (Math.round(z * 20000) + 20000);
      let id = cache.get(key);
      if (id === undefined) {
        id = heights.length;
        heights.push(this.heightAt(x, y, z));
        udirList.push(x, y, z);
        cache.set(key, id);
      }
      vid[i] = id;
      const h = heights[id];
      const r = R + h;
      arr[i * 3] = x * r;
      arr[i * 3 + 1] = y * r;
      arr[i * 3 + 2] = z * r;
    }

    const faceNormals = new Float32Array(triCount * 3);
    const colors = new Float32Array(vCount * 3);
    const normals = new Float32Array(vCount * 3);
    const acc = new Float32Array(heights.length * 3); // köşe başına toplanan yüzey normalleri
    const col = new THREE.Color();

    for (let t = 0; t < triCount; t++) {
      const o = t * 9;
      const ax = arr[o], ay = arr[o + 1], az = arr[o + 2];
      const bx = arr[o + 3], by = arr[o + 4], bz = arr[o + 5];
      const cx = arr[o + 6], cy = arr[o + 7], cz = arr[o + 8];

      const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;

      const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3, mz = (az + bz + cz) / 3;
      const ml = Math.hypot(mx, my, mz);
      const dx = mx / ml, dy = my / ml, dz = mz / ml;
      if (nx * dx + ny * dy + nz * dz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      faceNormals[t * 3] = nx;
      faceNormals[t * 3 + 1] = ny;
      faceNormals[t * 3 + 2] = nz;

      for (let k = 0; k < 3; k++) {
        const id = vid[t * 3 + k] * 3;
        acc[id] += nx * nl; // alanla ağırlıklı
        acc[id + 1] += ny * nl;
        acc[id + 2] += nz * nl;
      }

      // Üçgeni yön ızgarasına ekle (yüzey sorgusu için)
      const key = cellKey(
        Math.floor((dx * R) / TRI_CELL),
        Math.floor((dy * R) / TRI_CELL),
        Math.floor((dz * R) / TRI_CELL),
      );
      let list = this.triHash.get(key);
      if (!list) this.triHash.set(key, (list = []));
      list.push(t);
    }

    // Kazma için saklanan köşe verisi
    const n = heights.length;
    this.vid = vid;
    this.heights = Float32Array.from(heights);
    this.baseHeights = Float32Array.from(heights);
    this.udir = Float32Array.from(udirList);
    this.dug = new Float32Array(n); // 0 = doğal, 1 = tamamen kazılmış toprak
    // Benzersiz köşe -> geometrideki kopyaları (CSR dizisi). Kopyanın üçgeni = floor(i / 3)
    this.vStart = new Uint32Array(n + 1);
    for (let i = 0; i < vCount; i++) this.vStart[vid[i] + 1]++;
    for (let k = 0; k < n; k++) this.vStart[k + 1] += this.vStart[k];
    this.vList = new Uint32Array(vCount);
    const fill = this.vStart.slice(0, n);
    for (let i = 0; i < vCount; i++) this.vList[fill[vid[i]]++] = i;

    this.triPos = arr;
    this.faceNormals = faceNormals;

    // Yumuşak normaller ve köşe renkleri (renkler üçgen boyunca birbirine karışır)
    for (let i = 0; i < vCount; i++) {
      const id = vid[i];
      let nx = acc[id * 3], ny = acc[id * 3 + 1], nz = acc[id * 3 + 2];
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      normals[i * 3] = nx;
      normals[i * 3 + 1] = ny;
      normals[i * 3 + 2] = nz;
      this._vertexColor(col, id, nx, ny, nz);
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    flatFaceColors(colors, 0, triCount);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.computeBoundingSphere();
    this.terrainGeo = geo;

    // Araçlarla aynı dil: doku yok, düz yüzeyli gölgeleme, yüzey başına tek renk
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.85,
      metalness: 0,
    });
    // 24 parça aynı GPU tamponlarını (position/normal/color) paylaşır; sadece görünür parçalar çizilir.
    // Gezegen arazisi kendi kendine gölge düşürmez (castShadow = false: shadow pass'ta ~900K üçgen tasarrufu).
    this.terrain = new THREE.Group();
    this.terrainMat = mat;
    this.terrainChunks = [];
    for (let c = 0; c < CHUNKS; c++) {
      if (!chunkCounts[c]) continue;
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', geo.attributes.position);
      cg.setAttribute('normal', geo.attributes.normal);
      cg.setAttribute('color', geo.attributes.color);
      cg.setDrawRange(chunkOffsets[c] * 3, chunkCounts[c] * 3);
      const cm = new THREE.Mesh(cg, mat);
      cm.castShadow = false;
      cm.receiveShadow = true;
      this.terrain.add(cm);
      const dir = new THREE.Vector3(chunkSum[c * 3], chunkSum[c * 3 + 1], chunkSum[c * 3 + 2]).normalize();
      this.terrainChunks.push({ mesh: cm, dir });
    }
    this.group.add(this.terrain);
  }

  /** Tüm arazi parçalarının malzemesini tek seferde değiştirir (ör. Ay). */
  setTerrainMaterial(mat) {
    if (this.terrainMat) this.terrainMat.dispose();
    this.terrainMat = mat;
    for (const ch of this.terrainChunks) ch.mesh.material = mat;
  }

  /** Kamera/odak yönüne ve irtifaya göre gezegenin arka yüzündeki parçaları gizler. */
  updateVisibility(viewDir, alt = 0) {
    const R = this.radius;
    const horizon = Math.acos(Math.min(1, R / (R + Math.max(alt, 120))));
    const minDot = Math.cos(Math.min(Math.PI, horizon + 0.85));
    for (const ch of this.terrainChunks) {
      ch.mesh.visible = ch.dir.dot(viewDir) >= minDot;
    }
  }

  /** Benzersiz köşenin rengi: biyom + kazılmışsa toprak. */
  _vertexColor(out, id, nx, ny, nz) {
    const u = this.udir;
    const dx = u[id * 3], dy = u[id * 3 + 1], dz = u[id * 3 + 2];
    this._faceColor(out, this.heights[id], nx * dx + ny * dy + nz * dz, dx, dy, dz);
    const ff = this._forestF(dx, dy, dz);
    if (ff > 0 && this.heights[id] > 1.3) {
      // Orman zemini: yosun, iğne yaprak ve toprak lekeleri
      const n1 = fbm(this.nBiome, dx * 70 + 3, dy * 70, dz * 70, 2);
      const n2 = fbm(this.nDetail, dx * 110, dy * 110 + 5, dz * 110, 2);
      _floor.copy(PALETTE.moss).lerp(PALETTE.needles, smoothstep(-0.15, 0.2, n1)).lerp(PALETTE.soil, smoothstep(0.2, 0.45, n2));
      out.lerp(_floor, ff * 0.9);
    }
    if (this.dug[id] > 0) out.lerp(PALETTE.dirt, this.dug[id]);
    return out;
  }

  /**
   * Kürekle kazma: point çevresindeki zemini alçaltır. Kazılan yer toprak rengine döner.
   * Arazi üçgenleri ~4 birim olduğundan en az en yakın köşe her zaman etkilenir.
   * Bir şey değiştiyse true döner.
   */
  dig(point, radius = 3, depth = 0.45) {
    return this.deform(point, radius, -depth);
  }

  /** Toprak koyma: point çevresindeki zemini yükseltir. */
  raise(point, radius = 3, height = 0.45) {
    return this.deform(point, radius, height);
  }

  /** Zemini delta kadar alçaltır (negatif) ya da yükseltir (pozitif); kenarlara doğru azalır. */
  deform(point, radius, delta) {
    const R = this.radius;
    const l = point.length();
    const px = point.x / l, py = point.y / l, pz = point.z / l;
    const u = this.udir, H = this.heights;

    // Yakındaki benzersiz köşeleri üçgen ızgarasından topla
    const cx = Math.floor((px * R) / TRI_CELL), cy = Math.floor((py * R) / TRI_CELL), cz = Math.floor((pz * R) / TRI_CELL);
    const near = new Set();
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const list = this.triHash.get(cellKey(cx + i, cy + j, cz + k));
      if (list) for (const t of list) for (let q = 0; q < 3; q++) near.add(this.vid[t * 3 + q]);
    }

    const changed = [];
    let nearest = -1, nearestD = Infinity;
    const changeBy = (id, amount) => {
      const base = this.baseHeights[id];
      const h = Math.min(Math.max(H[id] + amount, base - MAX_DIG_DEPTH), base + MAX_RAISE);
      if (Math.abs(h - H[id]) < 1e-4) return;
      H[id] = h;
      this.dug[id] = Math.min(1, this.dug[id] + Math.abs(amount) * 1.6);
      changed.push(id);
    };
    for (const id of near) {
      const d = Math.hypot(u[id * 3] - px, u[id * 3 + 1] - py, u[id * 3 + 2] - pz) * R;
      if (d < nearestD) { nearestD = d; nearest = id; }
      if (d < radius) {
        const f = 1 - d / radius;
        changeBy(id, delta * f * f);
      }
    }
    if (!changed.length && nearest >= 0) changeBy(nearest, delta * 0.7);
    if (!changed.length) return false;

    this._refreshVertices(changed);

    // Çimen bu bölgede artık bitmesin
    const key = cellKey(Math.floor((px * R) / OBS_CELL), Math.floor((py * R) / OBS_CELL), Math.floor((pz * R) / OBS_CELL));
    let spots = this.digHash.get(key);
    if (!spots) this.digHash.set(key, (spots = []));
    spots.push({ x: px * R, y: py * R, z: pz * R, r: radius + 1 });
    return true;
  }

  /** Yüksekliği değişen benzersiz köşelerin konum/normal/rengini (ve komşularını) günceller. */
  _refreshVertices(changed) {
    const R = this.radius, u = this.udir, H = this.heights;
    // Konumları güncelle (aynı köşenin tüm kopyaları)
    const arr = this.triPos;
    for (const id of changed) {
      const r = R + H[id];
      for (let k = this.vStart[id]; k < this.vStart[id + 1]; k++) {
        const i = this.vList[k];
        arr[i * 3] = u[id * 3] * r;
        arr[i * 3 + 1] = u[id * 3 + 1] * r;
        arr[i * 3 + 2] = u[id * 3 + 2] * r;
      }
    }

    // Değişen köşeler + komşuları: normal ve renk yeniden hesaplanır
    const touched = new Set();
    for (const id of changed) {
      for (let k = this.vStart[id]; k < this.vStart[id + 1]; k++) {
        const t = Math.floor(this.vList[k] / 3);
        this._updateFaceNormal(t);
        for (let q = 0; q < 3; q++) touched.add(this.vid[t * 3 + q]);
      }
    }
    const nAttr = this.terrainGeo.attributes.normal, cAttr = this.terrainGeo.attributes.color;
    const col = new THREE.Color();
    for (const id of touched) {
      let nx = 0, ny = 0, nz = 0;
      for (let k = this.vStart[id]; k < this.vStart[id + 1]; k++) {
        const o = Math.floor(this.vList[k] / 3) * 9;
        const e1x = arr[o + 3] - arr[o], e1y = arr[o + 4] - arr[o + 1], e1z = arr[o + 5] - arr[o + 2];
        const e2x = arr[o + 6] - arr[o], e2y = arr[o + 7] - arr[o + 1], e2z = arr[o + 8] - arr[o + 2];
        nx += e1y * e2z - e1z * e2y;
        ny += e1z * e2x - e1x * e2z;
        nz += e1x * e2y - e1y * e2x;
      }
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      if (nx * u[id * 3] + ny * u[id * 3 + 1] + nz * u[id * 3 + 2] < 0) { nx = -nx; ny = -ny; nz = -nz; }
      this._vertexColor(col, id, nx, ny, nz);
      for (let k = this.vStart[id]; k < this.vStart[id + 1]; k++) {
        const i = this.vList[k];
        nAttr.setXYZ(i, nx, ny, nz);
        cAttr.setXYZ(i, col.r, col.g, col.b);
      }
    }
    // Etkilenen üçgenler yeniden tek renge indirgenir
    const tris = new Set();
    for (const id of touched) for (let k = this.vStart[id]; k < this.vStart[id + 1]; k++) tris.add(Math.floor(this.vList[k] / 3));
    for (const tt of tris) flatFaceColors(cAttr.array, tt, tt + 1);
    this.terrainGeo.attributes.position.needsUpdate = true;
    nAttr.needsUpdate = true;
    cAttr.needsUpdate = true;
  }

  _updateFaceNormal(t) {
    const arr = this.triPos, o = t * 9;
    const e1x = arr[o + 3] - arr[o], e1y = arr[o + 4] - arr[o + 1], e1z = arr[o + 5] - arr[o + 2];
    const e2x = arr[o + 6] - arr[o], e2y = arr[o + 7] - arr[o + 1], e2z = arr[o + 8] - arr[o + 2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    if (nx * arr[o] + ny * arr[o + 1] + nz * arr[o + 2] < 0) { nx = -nx; ny = -ny; nz = -nz; }
    this.faceNormals[t * 3] = nx;
    this.faceNormals[t * 3 + 1] = ny;
    this.faceNormals[t * 3 + 2] = nz;
  }

  /** Bu yön kazılmış bir alana mı düşüyor? (çimen için) */
  _isDug(dx, dy, dz) {
    if (!this.digHash.size) return false;
    const R = this.radius;
    const x = dx * R, y = dy * R, z = dz * R;
    const cx = Math.floor(x / OBS_CELL), cy = Math.floor(y / OBS_CELL), cz = Math.floor(z / OBS_CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const spots = this.digHash.get(cellKey(cx + i, cy + j, cz + k));
      if (spots) for (const s of spots) if (Math.hypot(s.x - x, s.y - y, s.z - z) < s.r) return true;
    }
    return false;
  }

  _faceColor(out, h, slope, dx, dy, dz) {
    if (h < -0.4) {
      out.lerpColors(PALETTE.shallow, PALETTE.deep, Math.min((-0.4 - h) / 16, 1));
      return;
    }
    if (h < 1.3) {
      out.copy(PALETTE.sand);
      return;
    }
    const snowLine = 100 + this.nDetail(dx * 6, dy * 6, dz * 6) * 4; // kar: 100 m ve üstü
    if (h > snowLine && slope > 0.55) {
      out.copy(PALETTE.snow);
      return;
    }
    if (slope < 0.8 || h > 45) {
      out.copy(slope < 0.65 ? PALETTE.rockDark : PALETTE.rock);
      return;
    }
    this._meadowColor(out, dx, dy, dz);
  }

  _meadowColor(out, dx, dy, dz) {
    out.copy(PALETTE.grass);
    const f = this.forestAt(dx, dy, dz);
    out.lerp(PALETTE.forest, smoothstep(0.02, 0.22, f));
    out.lerp(PALETTE.grassDry, smoothstep(0.1, 0.45, this.dryAt(dx, dy, dz)) * 0.55);
    return out;
  }

  /** Bu noktada çimen biter mi? Biterse rengini out'a yazar. */
  grassColor(out, h, slope, dx, dy, dz) {
    if (h < 1.6 || h > 30 || slope < 0.82) return false;
    if (this._isDug(dx, dy, dz)) return false;
    if (this.onRunway(dx, dy, dz, 3)) return false; // pist, apron ve hangar içinde çimen yok
    const ff = this._forestF(dx, dy, dz);
    if (ff > 0) {
      // Orman içinde çimen seyrek ve daha koyu
      if (this.nDetail(dx * 150, dy * 150, dz * 150) < -0.05 + ff * 0.7) return false;
      out.lerp(PALETTE.forestGrass, ff);
    }
    this._meadowColor(out, dx, dy, dz);
    return true;
  }

  _buildWater() {
    const geo = new THREE.IcosahedronGeometry(this.seaLevel - 0.15, 42);
    this.waterUniforms = { uTime: { value: 0 } };
    const mat = new THREE.MeshStandardMaterial({
      color: 0x3f8fae, // araç camına yakın turkuaz
      transparent: true,
      opacity: 0.85,
      roughness: 0.12,
      metalness: 0.15,
      flatShading: true,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.waterUniforms.uTime;
      shader.vertexShader =
        'uniform float uTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `vec3 transformed = position;
           vec3 wn = normalize(position);
           float w = sin(position.x * 0.21 + uTime * 1.3) * 0.17
                   + sin(position.y * 0.17 - uTime * 1.1) * 0.17
                   + sin(position.z * 0.19 + uTime * 0.8) * 0.17;
           transformed += wn * w;`,
        );
    };
    this.water = new THREE.Mesh(geo, mat);
    this.water.receiveShadow = true;
    this.group.add(this.water);
  }

  update(time) {
    this.waterUniforms.uTime.value = time;
  }

  /**
   * Birim yön (dx,dy,dz) boyunca gezegen yüzeyinin merkezden uzaklığı.
   * Gerçek üçgenlere ışın atar; böylece karakter görünen zemine tam basar.
   * outNormal verilirse o noktadaki yüzey normali yazılır.
   */
  surfaceRadius(dx, dy, dz, outNormal) {
    const R = this.radius;
    const P = this.triPos;
    const cx = Math.floor((dx * R) / TRI_CELL);
    const cy = Math.floor((dy * R) / TRI_CELL);
    const cz = Math.floor((dz * R) / TRI_CELL);
    let best = Infinity;
    let bestTri = -1;

    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (let k = -1; k <= 1; k++) {
          const list = this.triHash.get(cellKey(cx + i, cy + j, cz + k));
          if (!list) continue;
          for (let m = 0; m < list.length; m++) {
            const t = list[m];
            const o = t * 9;
            const ax = P[o], ay = P[o + 1], az = P[o + 2];
            const e1x = P[o + 3] - ax, e1y = P[o + 4] - ay, e1z = P[o + 5] - az;
            const e2x = P[o + 6] - ax, e2y = P[o + 7] - ay, e2z = P[o + 8] - az;
            const px = dy * e2z - dz * e2y;
            const py = dz * e2x - dx * e2z;
            const pz = dx * e2y - dy * e2x;
            const det = e1x * px + e1y * py + e1z * pz;
            if (det > -1e-9 && det < 1e-9) continue;
            const inv = 1 / det;
            const tx = -ax, ty = -ay, tz = -az; // ışın merkezden (0,0,0) çıkıyor
            const u = (tx * px + ty * py + tz * pz) * inv;
            if (u < -1e-5 || u > 1 + 1e-5) continue;
            const qx = ty * e1z - tz * e1y;
            const qy = tz * e1x - tx * e1z;
            const qz = tx * e1y - ty * e1x;
            const v = (dx * qx + dy * qy + dz * qz) * inv;
            if (v < -1e-5 || u + v > 1 + 1e-5) continue;
            const dist = (e2x * qx + e2y * qy + e2z * qz) * inv;
            if (dist > 0 && dist < best) {
              best = dist;
              bestTri = t;
            }
          }
        }
      }
    }

    if (bestTri < 0) {
      if (outNormal) outNormal.set(dx, dy, dz);
      return R + this.heightAt(dx, dy, dz);
    }
    if (outNormal) {
      const n = this.faceNormals;
      outNormal.set(n[bestTri * 3], n[bestTri * 3 + 1], n[bestTri * 3 + 2]);
    }
    return best;
  }

  /**
   * Uçak pisti: karada, olabildiğince düz bir yer bulur ve araziyi pist boyunca düzleştirir.
   * Ağaç/kaya/çimen yerleşiminden önce çağrılmalı (onlar pist alanını atlar).
   */
  createRunway(seed, length = 420, width = 20) {
    const rand = mulberry32(seed);
    const R = this.radius;
    const C = new THREE.Vector3(), T = new THREE.Vector3(), B = new THREE.Vector3(), q = new THREE.Vector3();
    let best = null;
    for (let i = 0; i < 4000; i++) {
      randomDirection(rand, C);
      const h0 = this.heightAt(C.x, C.y, C.z);
      if (h0 < 2.5 || h0 > 14) continue;
      T.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).addScaledVector(C, -0).normalize();
      T.addScaledVector(C, -T.dot(C)).normalize();
      B.crossVectors(C, T).normalize();
      let mn = Infinity, mx = -Infinity, ok = true;
      for (let k = 0; k <= 16 && ok; k++) {
        const s = -length / 2 - 12 + ((length + 24) * k) / 16;
        for (const w of [-width, 0, width]) {
          q.copy(C).multiplyScalar(R).addScaledVector(T, s).addScaledVector(B, w).normalize();
          const h = this.heightAt(q.x, q.y, q.z);
          if (h < 1.8) { ok = false; break; } // suya taşmasın
          mn = Math.min(mn, h);
          mx = Math.max(mx, h);
        }
      }
      if (!ok) continue;
      let wet = 0; // havalimanının geri kalanı (ikinci pist, hangarlar): su olabilir ama cezalı
      for (let k = 0; k <= 8; k++) {
        const s = -length / 2 + (length * k) / 8;
        for (const w of [-80, -45, 45, 80]) {
          q.copy(C).multiplyScalar(R).addScaledVector(T, s).addScaledVector(B, w).normalize();
          const h = this.heightAt(q.x, q.y, q.z);
          if (h < 1.8) wet++;
          else { mn = Math.min(mn, h); mx = Math.max(mx, h); }
        }
      }
      const score = mx - mn + wet * 3;
      if (!best || score < best.score) best = { score, C: C.clone(), T: T.clone(), B: B.clone(), H: Math.max(2, (mn + mx) / 2) };
      if (score < 1) break;
    }
    if (!best) {
      const c = new THREE.Vector3(0, 1, 0);
      best = { C: c, T: new THREE.Vector3(1, 0, 0), B: new THREE.Vector3(0, 0, -1), H: Math.max(2, this.heightAt(0, 1, 0)) };
    }
    this.runway = new Runway(best, length, width, R);
    this._chooseAirfieldSide();
    this._flattenRunway();
    return this.runway;
  }

  /** Hangar ve helikopter pisti pistin hangi yanına: daha düz ve kuru olan taraf. */
  _chooseAirfieldSide() {
    const rw = this.runway, e = rw.length / 2;
    let best = 1, bestScore = Infinity;
    for (const side of [1, -1]) {
      let mn = Infinity, mx = -Infinity;
      for (let s = -e; s <= e; s += 15) {
        for (let b = -80; b <= 45; b += 9) {
          const q = rw.dirAt(s, side * b);
          const h = this.heightAt(q.x, q.y, q.z);
          mn = Math.min(mn, h);
          mx = Math.max(mx, h);
        }
      }
      const score = mx - mn + (mn < 1.8 ? 40 : 0);
      if (score < bestScore) { bestScore = score; best = side; }
    }
    rw.setSide(best);
  }

  _flattenRunway() {
    const rw = this.runway, u = this.udir, H = this.heights;
    const halfL = rw.length / 2 + 8, halfW = rw.width / 2 + 5, blend = 10;
    // Pist + yanındaki alanlar (apron, hangar, helikopter pisti) aynı yüksekliğe düzleşir
    const rects = [{ s0: -halfL, s1: halfL, w0: -halfW, w1: halfW },
      ...rw.flat,
      ...Object.values(rw.areas).map((a) => ({ s0: a.s0 - 3, s1: a.s1 + 3, w0: a.w0 - 3, w1: a.w1 + 3 }))];
    const changed = [];
    for (let id = 0; id < H.length; id++) {
      const dx = u[id * 3], dy = u[id * 3 + 1], dz = u[id * 3 + 2];
      if (!rw.local(dx, dy, dz)) continue;
      let d = Infinity;
      for (const r of rects) d = Math.min(d, Math.hypot(Math.max(r.s0 - rw.s, rw.s - r.s1, 0), Math.max(r.w0 - rw.w, rw.w - r.w1, 0)));
      if (d >= blend) continue;
      const f = smoothstep(blend, 0, d);
      H[id] += (rw.H - H[id]) * f;
      this.baseHeights[id] = H[id];
      changed.push(id);
    }
    if (changed.length) this._refreshVertices(changed);
  }

  /**
   * Görsel prototip orman alanı: pistin yanında (tercihen doğma tarafında), karada ve düz bir yer.
   * Zemin renkleri bu alanda orman zeminine çevrilir. Ağaç ve bitkiler forest.js'te yerleştirilir.
   */
  createForestZone(radius = 42) {
    const rw = this.runway, R = this.radius;
    const q = new THREE.Vector3();
    let best = null;
    for (const side of [-rw.side]) { // hangarın karşı yanı: doğma noktasından pistin öbür tarafında görünür
      for (const s of [rw.length / 2 - 45, rw.length / 2 - 95, 0, -rw.length / 2 + 25]) {
        const c = rw.dirAt(s, side * (-RUNWAY2_B + rw.width / 2 + 8 + radius)); // ikinci pistin hemen dışında
        const t1 = rw.T.clone().addScaledVector(c, -rw.T.dot(c)).normalize();
        const t2 = new THREE.Vector3().crossVectors(c, t1);
        let mn = Infinity, mx = -Infinity;
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2, rr = (k % 2 ? 0.45 : 0.85) * radius;
          q.copy(c).multiplyScalar(R).addScaledVector(t1, Math.cos(a) * rr).addScaledVector(t2, Math.sin(a) * rr).normalize();
          const h = this.heightAt(q.x, q.y, q.z);
          mn = Math.min(mn, h);
          mx = Math.max(mx, h);
        }
        const score = mx - mn;
        if (mn > 1.5 && (!best || score < best.score)) best = { score, c, t1, t2 };
      }
    }
    if (!best) return null;
    this.forestZone = { center: best.c, t1: best.t1, t2: best.t2, radius };
    const u = this.udir, ids = [];
    for (let id = 0; id < this.heights.length; id++) {
      if (this._forestF(u[id * 3], u[id * 3 + 1], u[id * 3 + 2]) > 0 ||
          Math.hypot(u[id * 3] - best.c.x, u[id * 3 + 1] - best.c.y, u[id * 3 + 2] - best.c.z) * R < radius + 6) ids.push(id);
    }
    this._refreshVertices(ids);
    // Orman zemini de dokusuz: renkler köşe renginden (STYLE_GUIDE)
    return this.forestZone;
  }

  /** Orman alanı içinde mi (0 = dışında, 1 = merkezde; kenarda yumuşak geçiş). */
  _forestF(dx, dy, dz) {
    const z = this.forestZone;
    if (!z) return 0;
    const d = Math.hypot(dx - z.center.x, dy - z.center.y, dz - z.center.z) * this.radius;
    return d > z.radius ? 0 : smoothstep(z.radius, z.radius * 0.72, d);
  }

  /** Bu yön pistin (ve margin kadar çevresinin) üzerinde mi? */
  onRunway(dx, dy, dz, margin = 0) {
    const rw = this.runway;
    if (!rw || !rw.local(dx, dy, dz)) return false;
    if (Math.abs(rw.s) <= rw.length / 2 + margin && Math.abs(rw.w) <= rw.width / 2 + margin) return true;
    for (const a of Object.values(rw.areas)) if (rw.inArea(a, margin)) return true; // apron, hangar, helikopter pisti
    if (margin >= 8) for (const a of rw.flat) if (rw.inArea(a)) return true; // pistler arası ve hangar sırası: ağaç/maden yok
    return false;
  }

  // ---- Engeller (ağaç gövdeleri, kayalar) ----

  addObstacle(position, radius) {
    const l = position.length();
    const R = this.radius;
    const key = cellKey(
      Math.floor(((position.x / l) * R) / OBS_CELL),
      Math.floor(((position.y / l) * R) / OBS_CELL),
      Math.floor(((position.z / l) * R) / OBS_CELL),
    );
    let list = this.obsHash.get(key);
    if (!list) this.obsHash.set(key, (list = []));
    const obstacle = { position: position.clone(), radius, disabled: false };
    list.push(obstacle);
    return obstacle; // disabled = true yapılırsa (ör. kırılan kaya) artık engel değildir
  }

  forEachObstacleNear(p, fn) {
    const l = p.length();
    const R = this.radius;
    const cx = Math.floor(((p.x / l) * R) / OBS_CELL);
    const cy = Math.floor(((p.y / l) * R) / OBS_CELL);
    const cz = Math.floor(((p.z / l) * R) / OBS_CELL);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (let k = -1; k <= 1; k++) {
          const list = this.obsHash.get(cellKey(cx + i, cy + j, cz + k));
          if (list) for (let m = 0; m < list.length; m++) fn(list[m]);
        }
      }
    }
  }

  /** Ormana yakın, düz, kuru bir çayırda doğma noktası bulur. */
  findSpawn(seed) {
    const rand = mulberry32(seed);
    const d = new THREE.Vector3();
    const n = new THREE.Vector3();
    const p = new THREE.Vector3();
    let fallback = null;

    for (let i = 0; i < 20000; i++) {
      randomDirection(rand, d);
      const r = this.surfaceRadius(d.x, d.y, d.z, n);
      const h = r - this.radius;
      if (h < 3 || h > 16) continue;
      if (!fallback) fallback = d.clone();
      if (n.dot(d) < 0.93) continue;
      const f = this.forestAt(d.x, d.y, d.z);
      if (f < -0.04 || f > 0.05) continue;

      p.copy(d).multiplyScalar(r);
      let blocked = false;
      this.forEachObstacleNear(p, (o) => {
        if (!o.disabled && o.position.distanceTo(p) < o.radius + 2.5) blocked = true;
      });
      if (!blocked) return d.clone();
    }
    return fallback || new THREE.Vector3(0, 1, 0);
  }
}

function fract(x) {
  return x - Math.floor(x);
}

/** Pist: merkez yön C, pist boyunca teğet T, yanal B, düz zemin yüksekliği H (deniz seviyesine göre). */
export const RUNWAY2_B = -66; // ikinci pistin ekseni (hangarların karşı yanında)

class Runway {
  constructor({ C, T, B, H }, length, width, R) {
    Object.assign(this, { C, T, B, H, length, width, R });
    this.s = 0; // local() sonucu: pist boyunca (m)
    this.w = 0; // local() sonucu: yanal (m)
    this.setSide(1);
  }

  /** Pistin hangar yanındaki dikdörtgen alan: s boyuna, b pist ekseninden o yana uzaklık (m). */
  area(s0, s1, b0, b1) {
    const w0 = this.side * b0, w1 = this.side * b1;
    return { s0: Math.min(s0, s1), s1: Math.max(s0, s1), w0: Math.min(w0, w1), w1: Math.max(w0, w1) };
  }

  /** Pist koordinatlarında dörtgen (köşeler [s, b], sırası: c00, c10 (+s), c11, c01 (+b)). */
  poly(pts) {
    const P = pts.map(([s, b]) => [s, this.side * b]);
    // Köşe sırası +s/+w düzeninde olsun (yansımada ters döner)
    const det = (P[1][0] - P[0][0]) * (P[3][1] - P[0][1]) - (P[1][1] - P[0][1]) * (P[3][0] - P[0][0]);
    if (det < 0) [P[1], P[3]] = [P[3], P[1]];
    const ss = P.map((p) => p[0]), ws = P.map((p) => p[1]);
    return { poly: P, s0: Math.min(...ss), s1: Math.max(...ss), w0: Math.min(...ws), w1: Math.max(...ws) };
  }

  /**
   * Çizime göre yerleşim (b: pist ekseninden hangar yanına uzaklık; eksi = karşı yan):
   *  hangar yanı: doğma noktası + bilgisayar, üç hangar, gözetleme kulesi;
   *  karşı yan: roket fırlatma rampası, V oluşturan iki taksi yolu, aralarında helikopter pisti, ikinci pist.
   */
  setSide(side) {
    this.side = side;
    // sd: çizimdeki "sol" (doğma noktası) pistin hangi ucu. Yukarıdan, hangarlar üstte bakınca doğma noktası solda kalsın
    // (yansıma olmasın). Yukarıdan bakışta sağ = side·T olduğundan doğma ucu −side yönünde.
    const sd = this.sd = -side;
    const e = this.length / 2, W2 = this.width / 2, B2 = RUNWAY2_B;
    const S = (x) => sd * (e - x);                 // çizimde soldan x metre içeride
    this.hangarS = [S(75), S(145), S(215)];      // hangar merkezleri (s)
    this.towerS = S(285);
    this.padS = S(61);                           // fırlatma rampası merkezi
    this.heliS = S(260);
    this.windsockS = S(246);
    this.startS = S(16);                         // pistlerin kalkış ucu (doğma noktası tarafı)
    this.spawn = { s: S(30), b: 15 };
    this.terminal = { s: S(23), b: 15 };
    this.runway2B = B2;
    const taxi = (top, bot) => this.poly([[S(bot) - 7, B2 + W2], [S(bot) + 7, B2 + W2], [S(top) + 7, -W2], [S(top) - 7, -W2]]);
    this.areas = {
      taxi: this.area(S(300), S(4), W2, 20),        // pistle hangarlar arasındaki apron (doğma noktası burada)
      hangar: this.area(this.hangarS[0] - 14, this.hangarS[0] + 14, 20, 42),
      hangar2: this.area(this.hangarS[1] - 14, this.hangarS[1] + 14, 20, 42),
      hangar3: this.area(this.hangarS[2] - 14, this.hangarS[2] + 14, 20, 42),
      tower: this.area(this.towerS - 7, this.towerS + 7, 20, 38),
      runway2: this.area(-e, e, B2 - W2, B2 + W2),
      pad: this.area(this.padS - 38, this.padS + 38, -W2 - 6, B2 + W2 + 6),
      heli: this.area(this.heliS - 9, this.heliS + 9, -24, -42),
      taxiL: taxi(170, 215),
      taxiR: taxi(350, 305),
    };
    // Düzleşen ama döşenmeyen alanlar: pistler arası çimen ve hangar sırası
    this.flat = [this.area(-e - 8, e + 8, B2 - W2 - 5, -W2), this.area(S(310), S(-6), W2, 47)];
  }

  /** local() ile hesaplanan nokta bu alanda mı? */
  inArea(a, margin = 0) {
    if (!(this.s >= a.s0 - margin && this.s <= a.s1 + margin && this.w >= a.w0 - margin && this.w <= a.w1 + margin)) return false;
    if (!a.poly || margin > 0) return true;
    // Dışbükey dörtgen: tüm kenarların aynı yanında mı
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const [s0, w0] = a.poly[i], [s1, w1] = a.poly[(i + 1) % 4];
      const c = (s1 - s0) * (this.w - w0) - (w1 - w0) * (this.s - s0);
      if (c !== 0) { if (sign && Math.sign(c) !== sign) return false; sign = Math.sign(c); }
    }
    return true;
  }

  /** s (boyuna) ve w (yanal) metre için yüzeydeki birim yön. */
  dirAt(s, w, out = new THREE.Vector3()) {
    return out.copy(this.C).multiplyScalar(this.R).addScaledVector(this.T, s).addScaledVector(this.B, w).normalize();
  }

  /** Birim yönü pist koordinatlarına çevirir (this.s, this.w). Pistin uzağındaysa false. */
  local(dx, dy, dz) {
    const C = this.C;
    if (dx * C.x + dy * C.y + dz * C.z < 0.95) return false;
    const R = this.R;
    const px = (dx - C.x) * R, py = (dy - C.y) * R, pz = (dz - C.z) * R;
    this.s = px * this.T.x + py * this.T.y + pz * this.T.z;
    this.w = px * this.B.x + py * this.B.y + pz * this.B.z;
    return true;
  }
}
