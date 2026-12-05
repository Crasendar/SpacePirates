import * as THREE from 'three';
import { surfaceTexture2D, SURF, SURF_METERS } from './textures.js';

// Pist ve yanındaki beton alanlar: gezegenin kavisine uyan şeritler. Zemin elle boyanmış beton dokusu
// (UV = pist koordinatları, metre). Pist koyu asfalt tonunda; apron, hangar zemini ve helikopter pisti açık beton.
// Arazi planet.createRunway() ile önceden düzleştirilir.

const ASPHALT = new THREE.Color(0x4a4d52); // koyu arduvaz asfalt (araçların koyu parçalarına yakın)
const CONCRETE = new THREE.Color(0xb8b4aa);
const PAD = new THREE.Color(0xa9a8a2);
const PAINT = new THREE.Color(0xc4c0b4);
const YELLOW = new THREE.Color(0xc9a23a);
const DARK = new THREE.Color(0x2e2f31);
const SCORCH = new THREE.Color(0x45403a);
const PAD_CONCRETE = new THREE.Color(0x9c998f); // fırlatma rampası: biraz koyu, yanık beton

/** Pist koordinatlarında (s: boyuna, w: yanal) dörtgenleri küre yüzeyine yerleştiren yardımcı. */
export function stripBuilder(runway, lift) {
  const pos = [], col = [], uv = [];
  const r = runway.R + runway.H + lift;
  const d = new THREE.Vector3();
  const P = (s, w) => runway.dirAt(s, w, d).multiplyScalar(r).toArray();
  const m = SURF_METERS[SURF.concrete];
  // Üçgen sırası: dışa (yukarı) baksın. Bir kez denenir, gerekirse tüm dörtgenlerde ters çevrilir.
  const n0 = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const p00 = new THREE.Vector3(...P(0, 0)), p01 = new THREE.Vector3(...P(0, 1)), p11 = new THREE.Vector3(...P(1, 1));
  n0.crossVectors(a.subVectors(p01, p00), b.subVectors(p11, p00));
  const flip = n0.dot(p00) < 0;
  const api = {
    /** Dörtgen: köşeler [s, w], sırası c00, c10 (+s yönü), c11, c01 (+w yönü); çift doğrusal bölünür. */
    poly([c00, c10, c11, c01], color, segLen = 4) {
      const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ns = Math.max(1, Math.ceil(Math.max(len(c00, c10), len(c01, c11)) / segLen));
      const nw = Math.max(1, Math.ceil(Math.max(len(c00, c01), len(c10, c11)) / segLen));
      const at = (u, v) => [
        (1 - u) * (1 - v) * c00[0] + u * (1 - v) * c10[0] + u * v * c11[0] + (1 - u) * v * c01[0],
        (1 - u) * (1 - v) * c00[1] + u * (1 - v) * c10[1] + u * v * c11[1] + (1 - u) * v * c01[1],
      ];
      for (let i = 0; i < ns; i++) {
        for (let j = 0; j < nw; j++) {
          const a = at(i / ns, j / nw), b = at(i / ns, (j + 1) / nw), c = at((i + 1) / ns, (j + 1) / nw), d = at((i + 1) / ns, j / nw);
          const tris = [a, b, c, a, c, d];
          if (flip) { [tris[1], tris[2]] = [tris[2], tris[1]]; [tris[4], tris[5]] = [tris[5], tris[4]]; }
          for (const [s, w] of tris) {
            pos.push(...P(s, w));
            uv.push(s / m, w / m);
            col.push(color.r, color.g, color.b);
          }
        }
      }
    },
    quad(s0, s1, w0, w1, color, segLen = 4) {
      api.poly([[s0, w0], [s1, w0], [s1, w1], [s0, w1]], color, segLen);
    },
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      return g;
    },
  };
  return api;
}

/** Pist boyası: kenar çizgileri, orta kesikli çizgi, iki uçta eşik çizgileri. wc: pist ekseninin w'si. */
function paintRunway(paint, L, W, wc) {
  paint.quad(-L / 2 + 2, L / 2 - 2, wc - W / 2 + 0.5, wc - W / 2 + 0.9, PAINT);
  paint.quad(-L / 2 + 2, L / 2 - 2, wc + W / 2 - 0.9, wc + W / 2 - 0.5, PAINT);
  for (let s = -L / 2 + 22; s < L / 2 - 22; s += 12) paint.quad(s, s + 6, wc - 0.25, wc + 0.25, PAINT, 6);
  for (const end of [-1, 1]) {
    const s0 = end < 0 ? -L / 2 + 3 : L / 2 - 13;
    for (let i = 0; i < 6; i++) {
      const w = -W / 2 + 1.6 + i * ((W - 3.2) / 5.5);
      if (Math.abs(w + 0.5) < 0.8) continue; // ortada boşluk
      paint.quad(s0, s0 + 10, wc + w, wc + w + 0.9, PAINT, 10);
    }
  }
}

export function buildRunway(runway) {
  const group = new THREE.Group();
  const L = runway.length, W = runway.width, A = runway.areas, side = runway.side;
  const wAt = (b) => side * b;
  const wr = (b0, b1) => [Math.min(wAt(b0), wAt(b1)), Math.max(wAt(b0), wAt(b1))];

  const base = stripBuilder(runway, 0.012); // arazinin hemen üstünde (polygonOffset titremeyi önler): tekerlek ve füze fiziği arazi yüzeyini kullanır, görüntü onunla örtüşsün
  base.quad(-L / 2, L / 2, -W / 2, W / 2, ASPHALT);
  base.quad(A.runway2.s0, A.runway2.s1, A.runway2.w0, A.runway2.w1, ASPHALT);
  for (const k of ['taxi', 'hangar', 'hangar2', 'hangar3', 'tower']) base.quad(A[k].s0, A[k].s1, A[k].w0, A[k].w1, CONCRETE);
  base.quad(A.pad.s0, A.pad.s1, A.pad.w0, A.pad.w1, PAD_CONCRETE);
  base.quad(A.heli.s0, A.heli.s1, A.heli.w0, A.heli.w1, PAD);
  for (const k of ['taxiL', 'taxiR']) base.poly(A[k].poly, CONCRETE);
  const ground = new THREE.Mesh(
    base.build(),
    new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.9, flatShading: true, // doku yok (STYLE_GUIDE): düz renk
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, // arazi beton içinden görünmesin
    }),
  );
  ground.receiveShadow = true;
  group.add(ground);

  const paint = stripBuilder(runway, 0.025);
  paintRunway(paint, L, W, 0);
  paintRunway(paint, L, W, wAt(runway.runway2B));
  // Sarı taksi çizgileri: pist kenarından her hangarın ortasına ve kulenin önüne
  const line = (s, b0, b1) => paint.quad(s - 0.18, s + 0.18, ...wr(b0, b1), YELLOW, 4);
  for (const hs of runway.hangarS) line(hs, W / 2 + 0.5, 29);
  // Hangar girişleri: sarı-koyu uyarı şeridi
  for (const hs of runway.hangarS) {
    for (let s = hs - 13.4, k = 0; s < hs + 13.4; s += 1.2, k++) paint.quad(s, s + 1.2, ...wr(19.6, 20.4), k % 2 ? DARK : YELLOW, 2);
  }
  // Taksi yollarının orta çizgisi (çapraz)
  for (const k of ['taxiL', 'taxiR']) {
    // İki pist kenarındaki köşe çiftlerinin ortaları (köşe sırasından bağımsız)
    const P = [...A[k].poly].sort((a, b) => a[1] - b[1]);
    const m0 = [(P[0][0] + P[1][0]) / 2, P[0][1]], m1 = [(P[2][0] + P[3][0]) / 2, P[2][1]];
    paint.poly([[m0[0] - 0.2, m0[1]], [m0[0] + 0.2, m0[1]], [m1[0] + 0.2, m1[1]], [m1[0] - 0.2, m1[1]]], YELLOW, 4);
  }
  // Fırlatma rampası: ortada alev kanalı (koyu), çevresinde sarı güvenlik çizgisi
  {
    const ps = runway.padS, pb = -33;
    paint.quad(ps - 3.2, ps + 3.2, ...wr(pb - 3.2, pb + 3.2), DARK, 2);
    paint.quad(ps - 2.2, ps + 2.2, ...wr(pb - 12, pb - 3.2), SCORCH, 2); // alev yönlendirici kanal
    const r = 11;
    paint.quad(ps - r, ps + r, ...wr(pb - r - 0.4, pb - r), YELLOW);
    paint.quad(ps - r, ps + r, ...wr(pb + r, pb + r + 0.4), YELLOW);
    paint.quad(ps - r - 0.4, ps - r, ...wr(pb - r, pb + r), YELLOW);
    paint.quad(ps + r, ps + r + 0.4, ...wr(pb - r, pb + r), YELLOW);
  }
  const marks = new THREE.Mesh(
    paint.build(),
    new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12,
    }),
  );
  marks.receiveShadow = true;
  group.add(marks);
  return group;
}
