import * as THREE from 'three';
import { mulberry32 } from './noise.js';

// Elle boyanmış hissi veren yüzey dokuları (oyun açılışta canvas'a çizilir, dosya gerekmez).
// Kurallar: gürültü yok; sert kenarlı fırça şekilleri; her yüzeyin kendi küçük, uyumlu paleti;
// uzaktan okunabilen orta büyüklükte şekiller; dokular kesintisiz döşenir (kenarlar sarılır).
// Hepsi tek bir doku dizisinde (DataArrayTexture) katman olarak durur.

export const SURF = { ground: 0, rock: 1, bark: 2, birch: 3, needles: 4, leaves: 5, wood: 6, moss: 7, macro: 8, meadow: 9, sand: 10, snow: 11, metal: 12, concrete: 13,
  copper: 14, iron: 15, crystal: 16, vein: 17 };
// Bir doku karesinin dünyada kaç metreye karşılık geldiği (yüzey türüne göre)
export const SURF_METERS = [3.2, 2.4, 1.3, 1.6, 1.4, 1.6, 0.8, 1.4, 60, 3.0, 3.0, 4.5, 2.0, 8.0, 0.7, 0.7, 0.6, 2.0];

const SIZE = 512;

/** Şekli kenarlardan taşan kısmıyla birlikte 9 kez çizer: doku kesintisiz döşenir. */
function wrapDraw(ctx, fn) {
  for (const dx of [-SIZE, 0, SIZE]) for (const dy of [-SIZE, 0, SIZE]) {
    ctx.save();
    ctx.translate(dx, dy);
    fn(ctx);
    ctx.restore();
  }
}

function blob(ctx, rand, x, y, r, color, pts = 7, squash = 1, rot = 0) {
  const shape = [];
  for (let i = 0; i < pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    const rr = r * (0.65 + rand() * 0.45);
    shape.push([Math.cos(a) * rr, Math.sin(a) * rr * squash]);
  }
  wrapDraw(ctx, (c) => {
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    c.fillStyle = color;
    c.beginPath();
    shape.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py)));
    c.closePath();
    c.fill();
    c.restore();
  });
}

function stroke(ctx, x, y, len, ang, w, color) {
  wrapDraw(ctx, (c) => {
    c.strokeStyle = color;
    c.lineWidth = w;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    c.stroke();
  });
}

function polyline(ctx, pts, w, color) {
  wrapDraw(ctx, (c) => {
    c.strokeStyle = color;
    c.lineWidth = w;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.beginPath();
    pts.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py)));
    c.stroke();
  });
}

const pick = (rand, arr) => arr[Math.floor(rand() * arr.length)];

// ---------------- Yüzeyler ----------------

function paintGround(ctx, rand) {
  // Orman zemini: yosun öbekleri, toprak boşlukları, iğne yaprak çizgileri, kuru yapraklar
  // Sakin taban + az sayıda okunaklı şekil (kamuflaj gibi kalabalık olmasın)
  ctx.fillStyle = '#4f672e';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 16; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 16 + rand() * 20, '#4b4029', 8, 0.7, rand() * 6);
  for (let i = 0; i < 38; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 20 + rand() * 30, '#46602b', 9, 0.8, rand() * 6);
  for (let i = 0; i < 30; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 12 + rand() * 20, '#5b7533', 8, 0.8, rand() * 6);
  for (let i = 0; i < 420; i++) stroke(ctx, rand() * SIZE, rand() * SIZE, 7 + rand() * 8, rand() * Math.PI, 1.6, pick(rand, ['#6d5535', '#7f6442', '#5f4a30']));
  for (let i = 0; i < 60; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 5 + rand() * 4, pick(rand, ['#7f6339', '#8f6a3d']), 5, 0.45, rand() * 6);
  for (let i = 0; i < 120; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 2 + rand() * 2, '#6f8a42', 5);
}

function paintRock(ctx, rand) {
  // Kaya: düz boyanmış yüzey parçaları, çatlaklar ve aydınlık kenarlar, liken lekeleri
  ctx.fillStyle = '#76736c';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 42; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 30 + rand() * 45, pick(rand, ['#837f77', '#6b6861', '#8e8a81', '#7a776f']), 5, 0.8, rand() * 6);
  for (let i = 0; i < 26; i++) {
    const pts = [];
    let x = rand() * SIZE, y = rand() * SIZE, a = rand() * Math.PI * 2;
    for (let k = 0; k < 6; k++) { pts.push([x, y]); a += (rand() - 0.5) * 1.2; x += Math.cos(a) * (12 + rand() * 18); y += Math.sin(a) * (12 + rand() * 18); }
    polyline(ctx, pts, 2.5, '#45423c');
    polyline(ctx, pts.map(([px, py]) => [px - 2, py - 2]), 1.5, '#a39f94');
  }
  for (let i = 0; i < 30; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 4 + rand() * 7, pick(rand, ['#8c975a', '#a3a16b']), 7);
}

function paintBark(ctx, rand) {
  // Çam kabuğu: dikey kabuk plakaları, aralarında koyu yarıklar, plakaların sol kenarında ışık
  ctx.fillStyle = '#2c1e14';
  ctx.fillRect(0, 0, SIZE, SIZE);
  const cols = 9;
  for (let cI = 0; cI < cols; cI++) {
    let y = rand() * SIZE;
    const x0 = (cI / cols) * SIZE;
    while (y < SIZE * 2) {
      const h = 40 + rand() * 60, w = SIZE / cols - 6 - rand() * 6;
      const x = x0 + 3 + rand() * 4;
      const col = pick(rand, ['#5c3f29', '#6b4a31', '#523823']);
      wrapDraw(ctx, (c) => {
        c.fillStyle = col;
        c.beginPath();
        c.moveTo(x + 4, y); c.lineTo(x + w - 3, y + 3); c.lineTo(x + w, y + h - 6); c.lineTo(x + w - 5, y + h); c.lineTo(x + 2, y + h - 3); c.lineTo(x, y + 6);
        c.closePath(); c.fill();
        c.fillStyle = '#7f5c3d';
        c.fillRect(x + 1, y + 6, 3, h - 14);
      });
      y += h + 4 + rand() * 5;
    }
  }
}

function paintBirch(ctx, rand) {
  // Huş: açık gövde, yatay koyu izler (lentisel), hafif gri bantlar
  ctx.fillStyle = '#dcd6c8';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 18; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 30 + rand() * 40, '#c9c2b3', 6, 0.18, 0);
  for (let i = 0; i < 70; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 10 + rand() * 26, pick(rand, ['#2d2925', '#3f3a34']), 6, 0.2 + rand() * 0.15, (rand() - 0.5) * 0.2);
  for (let i = 0; i < 60; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 3 + rand() * 3, '#8f887d', 5, 0.5);
}

function paintNeedles(ctx, rand) {
  // Çam iğneleri: aşağı doğru açılan iğne demetleri, uçlarında açık renk
  ctx.fillStyle = '#3a5835'; // orta ton taban: güneşte siyah görünmesin
  ctx.fillRect(0, 0, SIZE, SIZE);
  // Farklı boyda, düzensiz açılı küçük demetler: damga gibi tekrar etmesin
  for (let i = 0; i < 700; i++) {
    const x = rand() * SIZE, y = rand() * SIZE;
    const col = pick(rand, ['#557d47', '#62894f', '#4a6e40', '#5a8049']);
    const size = 0.5 + rand() * 0.9;
    const spread = 0.18 + rand() * 0.16;
    const tilt = (rand() - 0.5) * 0.9;
    const count = 3 + Math.floor(rand() * 4);
    for (let k = 0; k < count; k++) {
      const a = Math.PI / 2 + tilt + (k - (count - 1) / 2) * spread + (rand() - 0.5) * 0.2;
      const len = (9 + rand() * 8) * size;
      stroke(ctx, x, y, len, a, 1.8, col);
      if (rand() < 0.35) stroke(ctx, x + Math.cos(a) * len * 0.7, y + Math.sin(a) * len * 0.7, len * 0.3, a, 1.6, '#86a85a');
    }
  }
}

function paintLeaves(ctx, rand) {
  // Yapraklar: sivri uçlu yaprak şekilleri, koyu aralar, tepe kenarında ışık
  ctx.fillStyle = '#3d5626';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 420; i++) {
    const x = rand() * SIZE, y = rand() * SIZE, r = 9 + rand() * 7, rot = rand() * Math.PI * 2;
    const col = pick(rand, ['#5f8034', '#6f933c', '#53742e', '#7c9f44']);
    wrapDraw(ctx, (c) => {
      c.save(); c.translate(x, y); c.rotate(rot);
      c.fillStyle = col;
      c.beginPath(); c.moveTo(-r, 0); c.quadraticCurveTo(0, -r * 0.55, r, 0); c.quadraticCurveTo(0, r * 0.55, -r, 0); c.fill();
      c.strokeStyle = '#8aa851'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(-r * 0.6, -r * 0.18); c.quadraticCurveTo(0, -r * 0.45, r * 0.7, -r * 0.05); c.stroke();
      c.restore();
    });
  }
}

function paintWood(ctx, rand) {
  // Kesik odun: halkalar ve ışınsal çatlaklar
  ctx.fillStyle = '#a88b62';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let cI = 0; cI < 3; cI++) {
    const cx = rand() * SIZE, cy = rand() * SIZE;
    for (let r = 10; r < 170; r += 9 + rand() * 7) {
      wrapDraw(ctx, (c) => { c.strokeStyle = '#8b6f4e'; c.lineWidth = 2; c.beginPath(); c.ellipse(cx, cy, r, r * 0.92, 0, 0, Math.PI * 2); c.stroke(); });
    }
    for (let k = 0; k < 4; k++) stroke(ctx, cx, cy, 60 + rand() * 80, rand() * Math.PI * 2, 2, '#5e4632');
  }
}

function paintMoss(ctx, rand) {
  ctx.fillStyle = '#556e30';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 160; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 8 + rand() * 14, pick(rand, ['#4a6129', '#62803a', '#6f8c41']), 8);
  for (let i = 0; i < 300; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 2 + rand() * 2, '#88a34f', 5);
}

function paintMacro(ctx, rand) {
  // Tekrarı kırmak için büyük, yumuşak kenarlı lekeler (renk değil, iki zemin örneği arasında seçim maskesi)
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 14; i++) {
    const x = rand() * SIZE, y = rand() * SIZE, r = 50 + rand() * 80;
    wrapDraw(ctx, (c) => {
      const g = c.createRadialGradient(x, y, r * 0.55, x, y, r);
      g.addColorStop(0, '#fff');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    });
  }
}

function paintMeadow(ctx, rand) {
  // Çayır zemini: sakin yeşil taban, geniş açık/koyu lekeler, kısa çimen demetleri, birkaç kuru sap ve çakıl.
  // Arazide köşe rengiyle (biyom tonu) çarpılır: burada yalnızca şekil ve ton farkı önemli.
  ctx.fillStyle = '#6c8a3c';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 22; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 34 + rand() * 46, pick(rand, ['#668437', '#739241']), 9, 0.75, rand() * 6);
  for (let i = 0; i < 9; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 16 + rand() * 20, '#7d7a48', 8, 0.6, rand() * 6);
  for (let i = 0; i < 260; i++) {
    const x = rand() * SIZE, y = rand() * SIZE, c = pick(rand, ['#5b7932', '#7c9a46', '#62813a']);
    const n = 3 + Math.floor(rand() * 3);
    for (let k = 0; k < n; k++) stroke(ctx, x, y, 6 + rand() * 7, -Math.PI / 2 + (k - (n - 1) / 2) * 0.35 + (rand() - 0.5) * 0.3, 1.6, c);
  }
  for (let i = 0; i < 40; i++) stroke(ctx, rand() * SIZE, rand() * SIZE, 6 + rand() * 6, rand() * Math.PI, 1.4, '#a09a5a');
  for (let i = 0; i < 26; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 2 + rand() * 2.5, pick(rand, ['#8c877a', '#9a9585']), 6, 0.8);
}

function paintSand(ctx, rand) {
  // Kum: sıcak açık taban, rüzgâr dalgacıkları, koyu lekeler, küçük çakıllar
  ctx.fillStyle = '#c4b083';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 26; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 26 + rand() * 40, pick(rand, ['#cbb98e', '#b9a47a']), 8, 0.55, rand() * 0.4);
  for (let i = 0; i < 22; i++) {
    const y0 = rand() * SIZE, x0 = rand() * SIZE, len = 80 + rand() * 120, pts = [];
    for (let k = 0; k <= 8; k++) pts.push([x0 + (len * k) / 8, y0 + Math.sin(k * 1.1 + i) * 4]);
    polyline(ctx, pts, 2, '#b09b70');
  }
  for (let i = 0; i < 45; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 2 + rand() * 3, pick(rand, ['#9c8f74', '#a89a7c']), 6, 0.8);
}

function paintSnow(ctx, rand) {
  // Kar: açık taban, serin mavi gölgeli birikintiler, rüzgâr izleri, parlak noktalar
  ctx.fillStyle = '#d3dbe2';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 20; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 30 + rand() * 50, '#c4cfda', 9, 0.45, rand() * 0.3);
  for (let i = 0; i < 24; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 24 + rand() * 40, '#dfe6ec', 9, 0.5, rand() * 0.3);
  for (let i = 0; i < 30; i++) stroke(ctx, rand() * SIZE, rand() * SIZE, 30 + rand() * 50, (rand() - 0.5) * 0.3, 2, '#c9d3dd');
  for (let i = 0; i < 70; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 1.5 + rand() * 1.5, '#f0f4f7', 5);
}

function paintMetal(ctx, rand) {
  // Hangar sacı: dikey oluklu paneller, yatay panel ekleri ve perçinler, hafif yıpranma izleri
  ctx.fillStyle = '#7f8991';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let x = 0; x < SIZE; x += 16) {
    ctx.fillStyle = '#8e98a0'; ctx.fillRect(x + 2, 0, 6, SIZE);
    ctx.fillStyle = '#6c757d'; ctx.fillRect(x + 11, 0, 3, SIZE);
  }
  for (let i = 0; i < 10; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 20 + rand() * 30, 'rgba(96,104,111,0.35)', 7, 2.2, 0);
  for (const y of [0, 256]) {
    ctx.fillStyle = '#545c63'; ctx.fillRect(0, y, SIZE, 4);
    ctx.fillStyle = '#a2abb2'; ctx.fillRect(0, y + 4, SIZE, 2);
    for (let x = 8; x < SIZE; x += 32) { ctx.fillStyle = '#4b5258'; ctx.fillRect(x, y + 9, 3, 3); }
  }
}

function paintConcrete(ctx, rand) {
  // Beton plaka: plakalar arası derzler, açık/koyu dökme lekeleri, ince çatlaklar, yağ lekeleri
  ctx.fillStyle = '#8c8a84';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 30; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 22 + rand() * 40, pick(rand, ['#95938c', '#84827c']), 8, 0.8, rand() * 6);
  for (let i = 0; i < 6; i++) blob(ctx, rand, rand() * SIZE, rand() * SIZE, 10 + rand() * 16, '#77756f', 9, 0.7, rand() * 6);
  for (let i = 0; i < 12; i++) {
    const pts = [];
    let x = rand() * SIZE, y = rand() * SIZE, a = rand() * Math.PI * 2;
    for (let k = 0; k < 5; k++) { pts.push([x, y]); a += (rand() - 0.5) * 1.2; x += Math.cos(a) * (10 + rand() * 14); y += Math.sin(a) * (10 + rand() * 14); }
    polyline(ctx, pts, 1.5, '#6f6d67');
  }
  ctx.fillStyle = '#66645f';
  for (const p of [0, 256]) { ctx.fillRect(p, 0, 3, SIZE); ctx.fillRect(0, p, SIZE, 3); }
}

// Maden katmanları yalnızca doku paketinden gelir; dosya yüklenene kadar düz renk
const solidPainter = (hex) => (ctx) => { ctx.fillStyle = hex; ctx.fillRect(0, 0, SIZE, SIZE); };
const PAINTERS = [paintGround, paintRock, paintBark, paintBirch, paintNeedles, paintLeaves, paintWood, paintMoss, paintMacro,
  paintMeadow, paintSand, paintSnow, paintMetal, paintConcrete,
  solidPainter('#c8743c'), solidPainter('#8a7a70'), solidPainter('#7fe0f0'), solidPainter('#6e6862')];

let cached = null;
let cachedData = null;
const means = [];
const single = new Map();

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** Bir katmanın ortalama rengi (doğrusal uzayda). Arazide köşe rengini korumak için kullanılır. */
export function surfaceMean(layer) {
  surfaceTextures();
  return means[layer];
}

/** Tek bir katmanı normal 2B doku olarak verir (UV'li yüzeyler için: pist, hangar). */
export function surfaceTexture2D(layer) {
  surfaceTextures();
  if (single.has(layer)) return single.get(layer);
  const n = SIZE * SIZE * 4;
  const tex = new THREE.DataTexture(cachedData.slice(layer * n, (layer + 1) * n), SIZE, SIZE);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  single.set(layer, tex);
  return tex;
}

/** Tüm yüzey dokularını içeren doku dizisi (tek sefer üretilir). */
export function surfaceTextures() {
  if (cached) return cached;
  const layers = PAINTERS.length;
  const data = new Uint8Array(SIZE * SIZE * 4 * layers);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  PAINTERS.forEach((paint, i) => {
    ctx.clearRect(0, 0, SIZE, SIZE);
    paint(ctx, mulberry32(1000 + i * 77));
    const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
    data.set(px, i * SIZE * SIZE * 4);
    let r = 0, g = 0, b = 0;
    for (let k = 0; k < px.length; k += 16) { r += toLinear(px[k] / 255); g += toLinear(px[k + 1] / 255); b += toLinear(px[k + 2] / 255); }
    const cnt = px.length / 16;
    means[i] = new THREE.Vector3(r / cnt, g / cnt, b / cnt);
  });
  cachedData = data;
  const tex = new THREE.DataArrayTexture(data, SIZE, SIZE, layers);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;   // uzakta titremeden okunur
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  cached = tex;
  loadPackTextures();
  return tex;
}

// Doku paketi (assets/Textures, CC0): çizilen katmanlar dosyalar yüklenince bunlarla değiştirilir.
// Yüklenemeyen katman çizilmiş haliyle kalır. 'macro' (büyük leke maskesi) çizilmiş kalır.
const P1 = 'assets/Textures/SBS - Tiny Texture Pack - 512x512/512x512/';
const P2 = 'assets/Textures/SBS - Tiny Texture Pack 2 - 512x512/512x512/';
const PACK = {
  [SURF.ground]: P1 + 'Grass/Grass_03',     // orman zemini: yosunlu toprak
  [SURF.rock]: P2 + 'Stone/Stone_05',       // kaya
  [SURF.bark]: P1 + 'Wood/Wood_10',         // ağaç kabuğu
  [SURF.birch]: P1 + 'Wood/Wood_17',        // huş: açık, lekeli
  [SURF.needles]: P1 + 'Grass/Grass_20',
  [SURF.leaves]: P1 + 'Grass/Grass_14',     // çalı yaprağı
  [SURF.wood]: P1 + 'Wood/Wood_19',         // kesik kütük yüzü (halkalar)
  [SURF.moss]: P1 + 'Grass/Grass_21',
  [SURF.meadow]: P1 + 'Grass/Grass_09',     // çayır (köşe rengiyle tonlanır)
  [SURF.sand]: P2 + 'Dirt/Dirt_11',
  [SURF.snow]: P2 + 'Elements/Elements_11',
  [SURF.metal]: P2 + 'Metal/Metal_05',      // hangar: oluklu sac
  [SURF.concrete]: P2 + 'Stone/Stone_07',   // pist betonu
  [SURF.copper]: P2 + 'Metal/Metal_13',     // bakır cevheri: turuncu-kahve, oksitli
  [SURF.iron]: P2 + 'Metal/Metal_11',       // demir cevheri: gri, pas lekeli
  [SURF.crystal]: P2 + 'Elements/Elements_19', // kristal: camgöbeği, kırık yüzeyli
  [SURF.vein]: P2 + 'Stone/Stone_11',       // maden damarı kayası: koyu mavimsi gri (cevherler öne çıksın)
};

function loadPackTextures() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const n = SIZE * SIZE * 4;
  for (const [key, file] of Object.entries(PACK)) {
    const i = +key;
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, SIZE, SIZE);
      ctx.drawImage(img, 0, 0, SIZE, SIZE);
      const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
      cachedData.set(px, i * n);
      let r = 0, g = 0, b = 0;
      for (let k = 0; k < px.length; k += 16) { r += toLinear(px[k] / 255); g += toLinear(px[k + 1] / 255); b += toLinear(px[k + 2] / 255); }
      const cnt = px.length / 16;
      means[i].set(r / cnt, g / cnt, b / cnt); // aynı nesne: shader uniform'u da güncellenir
      cached.needsUpdate = true;
      const s = single.get(i);
      if (s) { s.image.data.set(px); s.needsUpdate = true; }
    };
    img.onerror = () => console.warn('Doku yüklenemedi:', file);
    img.src = encodeURI(file + '-512x512.png');
  }
}
