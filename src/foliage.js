import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyWind } from './wind.js';
import { chainShader } from './shading.js';

// Yapraklar: köşeli bloklar yerine elle boyanmış, kenarları kesik (alpha test) yaprak kartlarından kümeler.
// Kartların normalleri kümenin merkezinden dışarı doğrudur: küme tek parça, yumuşak ve kabarık aydınlanır.
// İçte koyu bir "çekirdek" boşlukları doldurur (hacim hissi). Kümenin üstü açık, altı koyu tonlanır.
// İki doku atlası: geniş yaprak ve iğne yaprak. Her atlasın sol yarısı kesik kart, sağ yarısı opak dolgu.

const ATLAS_W = 512, ATLAS_H = 256;

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Tek bir yaprak: sivri uçlu, iki tonlu (ışık alan yarı açık), ortasında damar. */
function drawLeaf(ctx, x, y, ang, len, wid, dark, light) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  const leaf = () => {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.45, -wid, len, 0);
    ctx.quadraticCurveTo(len * 0.45, wid, 0, 0);
  };
  leaf();
  ctx.fillStyle = dark;
  ctx.fill();
  ctx.beginPath(); // üst yarı daha açık
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.45, -wid, len, 0);
  ctx.lineTo(0, 0);
  ctx.fillStyle = light;
  ctx.fill();
  ctx.strokeStyle = 'rgba(30,45,15,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(1, 0);
  ctx.lineTo(len * 0.85, 0);
  ctx.stroke();
  ctx.restore();
}

const BROAD = [['#2f5320', '#4a7a2c'], ['#3b6526', '#5f9136'], ['#4a772c', '#78a840'], ['#5a8a32', '#93bd52'], ['#36602a', '#55853a']];
const NEEDLE = ['#2e5532', '#3a6a3b', '#4a7d44', '#5e9350', '#7aac62'];

function broadAtlas() {
  const cv = document.createElement('canvas');
  cv.width = ATLAS_W; cv.height = ATLAS_H;
  const ctx = cv.getContext('2d');
  const r = rng(11);
  // Sol: yuvarlak hatlı yaprak öbeği (kenarları boş)
  for (let i = 0; i < 95; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 92;
    const x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d;
    const [dk, lt] = BROAD[Math.floor(r() * BROAD.length)];
    drawLeaf(ctx, x, y, a + (r() - 0.5) * 1.4, 22 + r() * 16, 8 + r() * 5, dk, lt);
  }
  // Sağ: opak dolgu (çekirdek için)
  ctx.fillStyle = '#2c4c1f';
  ctx.fillRect(256, 0, 256, 256);
  ctx.save();
  ctx.beginPath(); ctx.rect(256, 0, 256, 256); ctx.clip();
  for (let i = 0; i < 260; i++) {
    const [dk, lt] = BROAD[Math.floor(r() * 3)];
    drawLeaf(ctx, 256 + r() * 256, r() * 256, r() * Math.PI * 2, 20 + r() * 14, 7 + r() * 4, dk, lt);
  }
  ctx.restore();
  return cv;
}

function needleAtlas() {
  const cv = document.createElement('canvas');
  cv.width = ATLAS_W; cv.height = ATLAS_H;
  const ctx = cv.getContext('2d');
  const r = rng(23);
  // Sol: dal kartı. u = dal boyunca (gövde -> uç), v = enine. Uca doğru daralır.
  const twig = (x0, y0, ang, len, width, depth) => {
    const steps = Math.floor(len / 3);
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const x = x0 + Math.cos(ang) * len * t, y = y0 + Math.sin(ang) * len * t;
      const w = width * (1 - t * 0.75);
      for (const side of [-1, 1]) {
        const na = ang + side * (0.75 + r() * 0.35);
        const nl = w * (0.75 + r() * 0.35);
        ctx.strokeStyle = NEEDLE[Math.min(NEEDLE.length - 1, Math.floor(r() * 3 + t * 2.2))];
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(na) * nl, y + Math.sin(na) * nl);
        ctx.stroke();
      }
      if (depth > 0 && s % 7 === 3 && t < 0.7) {
        const side = s % 14 === 3 ? -1 : 1;
        twig(x, y, ang + side * 0.6, len * (1 - t) * 0.45, width * 0.7, depth - 1);
      }
    }
  };
  ctx.lineCap = 'round';
  twig(6, 128, 0, 244, 46, 1);
  ctx.strokeStyle = '#4a3624';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(4, 128); ctx.lineTo(200, 128); ctx.stroke();
  // Sağ: opak iğne dolgusu
  ctx.fillStyle = '#2a4a2e';
  ctx.fillRect(256, 0, 256, 256);
  ctx.save();
  ctx.beginPath(); ctx.rect(256, 0, 256, 256); ctx.clip();
  for (let i = 0; i < 1400; i++) {
    const x = 256 + r() * 256, y = r() * 256, a = Math.PI / 2 + (r() - 0.5) * 1.6, l = 6 + r() * 8;
    ctx.strokeStyle = NEEDLE[Math.floor(r() * NEEDLE.length)];
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
  }
  ctx.restore();
  return cv;
}

const materials = {};
/** 'broad' (geniş yaprak) ya da 'needle' (iğne yaprak) malzemesi; ortak, bir kez oluşturulur. */
export function leafMaterial(kind) {
  if (materials[kind]) return materials[kind];
  const tex = new THREE.CanvasTexture(kind === 'needle' ? needleAtlas() : broadAtlas());
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({
    map: tex, vertexColors: true, roughness: 0.95, metalness: 0,
    alphaTest: 0.5, side: THREE.DoubleSide, alphaToCoverage: true,
  });
  // Kartın arka yüzü de aynı normalle aydınlansın (yoksa çift yüzde arka taraf kararır)
  chainShader(mat, 'leaf-noflip', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      'float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;');
  });
  applyWind(mat, { amp: 0.12, height: 7 });
  materials[kind] = mat;
  return mat;
}

/** Yaprak geometrisi toplayıcı: dörtgen kartlar ve çekirdekler; normaller elle verilir. */
export class LeafBuilder {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.extra = []; }

  /** corners: 4 köşe (sırayla), normals: 4 normal, uvs: [[u,v] x4], colors: 4 Color */
  quad(corners, normals, uvs, colors) {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = corners[i], n = normals[i], c = colors[i];
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push(uvs[i][0], uvs[i][1]);
      this.col.push(c.r, c.g, c.b);
    }
  }

  /** Yuvarlak yaprak kümesi: merkez c, yarıçaplar (rx, ry), kart sayısı count, ton tint. */
  blob(c, rx, ry, count, tint, rand) {
    const tc = new THREE.Color(tint);
    // Çekirdek: koyu, opak, küre normalli
    const core = new THREE.IcosahedronGeometry(1, 1).toNonIndexed();
    const p = core.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      this.pos.push(c.x + x * rx * 0.52, c.y + y * ry * 0.5, c.z + z * rx * 0.52);
      this.nor.push(x, y, z);
      this.uv.push(0.5 + 0.5 * (Math.atan2(z, x) / (Math.PI * 2) + 0.5), 0.5 + y * 0.5);
      const k = 0.5 + 0.18 * (y * 0.5 + 0.5);
      this.col.push(tc.r * k, tc.g * k, tc.b * k);
    }
    const dir = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3(), b = new THREE.Vector3();
    const center = new THREE.Vector3(), tmp = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < count; i++) {
      // Üst yarıya biraz daha çok kart (ışık alan, görünen taraf)
      dir.set(rand() * 2 - 1, rand() * 2 - 0.75, rand() * 2 - 1);
      if (dir.lengthSq() < 0.01) dir.set(0, 1, 0);
      dir.normalize();
      const d = 0.55 + rand() * 0.5;
      center.set(c.x + dir.x * rx * d, c.y + dir.y * ry * d, c.z + dir.z * rx * d);
      n.copy(dir).add(tmp.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(1.1)).normalize();
      t.set(1, 0, 0);
      if (Math.abs(n.x) > 0.9) t.set(0, 0, 1);
      t.cross(n).normalize();
      t.applyAxisAngle(n, rand() * Math.PI * 2);
      b.crossVectors(n, t);
      const s = (rx + ry) * 0.5 * (0.55 + rand() * 0.35);
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => center.clone().addScaledVector(t, u * s).addScaledVector(b, v * s));
      const normals = corners.map((q) => new THREE.Vector3((q.x - c.x) / rx, (q.y - c.y) / ry + 0.25, (q.z - c.z) / rx).normalize());
      const colors = corners.map((q) => {
        const h = Math.min(1, Math.max(0, ((q.y - c.y) / ry) * 0.5 + 0.5));
        return tc.clone().multiplyScalar(0.62 + 0.5 * h);
      });
      this.quad(corners, normals, [[0, 0], [0.5, 0], [0.5, 1], [0, 1]], colors);
    }
  }

  /** Çam katmanı: koyu koni çekirdek + gövdeden dışarı sarkan dal kartları. yc: katman merkezi. */
  conifer(yc, r, h, tint, rand, rot) {
    const tc = new THREE.Color(tint);
    // Çekirdek koni
    const segs = 9;
    const top = yc + h * 0.5, bot = yc - h * 0.45;
    for (let i = 0; i < segs; i++) {
      const a0 = rot + (i / segs) * Math.PI * 2, a1 = rot + ((i + 1) / segs) * Math.PI * 2;
      const rr = r * 0.48;
      const P = [new THREE.Vector3(0, top, 0), new THREE.Vector3(Math.cos(a0) * rr, bot, -Math.sin(a0) * rr), new THREE.Vector3(Math.cos(a1) * rr, bot, -Math.sin(a1) * rr)];
      const N = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(a0), 0.7, -Math.sin(a0)).normalize(), new THREE.Vector3(Math.cos(a1), 0.7, -Math.sin(a1)).normalize()];
      const U = [[0.75, 1], [0.5 + 0.5 * i / segs, 0], [0.5 + 0.5 * (i + 1) / segs, 0]];
      for (let k = 0; k < 3; k++) {
        this.pos.push(P[k].x, P[k].y, P[k].z);
        this.nor.push(N[k].x, N[k].y, N[k].z);
        this.uv.push(U[k][0], U[k][1]);
        const kk = k === 0 ? 0.55 : 0.42;
        this.col.push(tc.r * kk, tc.g * kk, tc.b * kk);
      }
    }
    // Dal kartları: iki halka (alttaki uzun, üstteki kısa ve yarım adım kaymış)
    const rings = [[Math.round(7 + r * 3.5), 1.08, 0.3, 0], [Math.round(5 + r * 2.5), 0.72, 0.62, 0.5]];
    for (const [count, lenK, yk, shift] of rings) {
      for (let k = 0; k < count; k++) {
        const a = rot + ((k + shift) / count) * Math.PI * 2 + (rand() - 0.5) * 0.4;
        const dir = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
        const side = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
        const L = r * lenK * (0.95 + rand() * 0.2);
        const y0 = bot + h * yk;
        const droop = h * (0.35 + rand() * 0.2) * lenK;
        const w = L * 0.5;
        // Dal kemer gibi: önce hafif yükselir, sonra sarkar (iki parça)
        const pts = [0, 0.5, 1].map((s) => new THREE.Vector3().copy(dir).multiplyScalar(0.08 * r + L * s).setY(y0 + droop * (0.15 * s - s * s)));
        const nrm = [0, 0.5, 1].map((s) => new THREE.Vector3().copy(dir).multiplyScalar(0.35 + 0.4 * s).setY(1).normalize());
        const twist = (rand() - 0.5) * 0.5; // kart düz değil, hafif yan yatık
        for (let sgm = 0; sgm < 2; sgm++) {
          const pa = pts[sgm], pb = pts[sgm + 1];
          const wa = w * (sgm === 0 ? 0.55 : 0.9), wb = w * (sgm === 0 ? 0.9 : 0.75);
          const off = (ww) => side.clone().multiplyScalar(ww).setY(twist * ww);
          const corners = [pa.clone().sub(off(wa)), pb.clone().sub(off(wb)), pb.clone().add(off(wb)), pa.clone().add(off(wa))];
          const normals = [nrm[sgm], nrm[sgm + 1], nrm[sgm + 1], nrm[sgm]];
          const u0 = sgm * 0.25, u1 = u0 + 0.25;
          const ca = tc.clone().multiplyScalar(0.82 + 0.22 * sgm), cb = tc.clone().multiplyScalar(0.95 + 0.25 * sgm);
          this.quad(corners, normals, [[u0, 0], [u1, 0], [u1, 1], [u0, 1]], [ca, cb, cb, ca]);
        }
      }
    }
  }

  /** Ağacın tepesi: çapraz dikey kartlar (sivri uç). */
  spire(y0, height, width, tint, rot) {
    const tc = new THREE.Color(tint);
    for (let k = 0; k < 3; k++) {
      const a = rot + (k / 3) * Math.PI;
      const side = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(width);
      const b = new THREE.Vector3(0, y0, 0), t = new THREE.Vector3(0, y0 + height, 0);
      const n = new THREE.Vector3(0, 1, 0);
      const corners = [b.clone().sub(side), b.clone().add(side), t.clone().add(side.clone().multiplyScalar(0.15)), t.clone().sub(side.clone().multiplyScalar(0.15))];
      // u dal boyunca: kartın alt ucu gövde tarafı
      this.quad(corners, [n, n, n, n], [[0, 0], [0, 1], [0.5, 1], [0.5, 0]], [tc.clone().multiplyScalar(0.75), tc.clone().multiplyScalar(0.75), tc.clone().multiplyScalar(1.05), tc.clone().multiplyScalar(1.05)]);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

/** Gövde geometrisine yaprak geometrisini iliştirir (örnekleme sırasında ikiz mesh oluşturulur). */
export function withLeaves(solid, leaves, kind) {
  solid.userData.leaves = leaves;
  solid.userData.leafKind = kind;
  return solid;
}

/** Gövde InstancedMesh'inin aynı konumlarında yaprak InstancedMesh'i oluşturur ve sahneye ekler. */
export function addLeafTwin(mesh, parent) {
  const lg = mesh.geometry.userData.leaves;
  if (!lg) return null;
  const twin = new THREE.InstancedMesh(lg, leafMaterial(mesh.geometry.userData.leafKind), mesh.count);
  twin.instanceMatrix.array.set(mesh.instanceMatrix.array);
  twin.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) twin.instanceColor = new THREE.InstancedBufferAttribute(mesh.instanceColor.array.slice(), 3);
  twin.castShadow = true;
  twin.receiveShadow = false;
  twin.computeBoundingSphere();
  parent.add(twin);
  return twin;
}

export { mergeGeometries };
