import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from './noise.js';

/** Geometriyi indekssiz yapar, tek renkli köşe rengi ekler (birleştirmeye hazır). */
export function colored(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** Renksiz parça: sadece konum (malzeme rengini kullanan meshler için). */
export function plain(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  return g;
}

export function merge(parts) {
  const g = mergeGeometries(parts);
  g.computeVertexNormals(); // indekssiz -> düz gölgeli
  g.computeBoundingSphere();
  return g;
}

/**
 * Köşeleri düzensiz itilir (aynı konumdaki köşeler aynı miktarda, böylece çatlak oluşmaz).
 * Mükemmel geometrik şekilleri doğal, organik şekillere çevirir.
 */
export function jitter(g, amount, seed) {
  const rand = mulberry32(seed);
  const pos = g.attributes.position;
  const offsets = new Map();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    let o = offsets.get(key);
    if (!o) offsets.set(key, (o = [(rand() - 0.5) * amount, (rand() - 0.5) * amount, (rand() - 0.5) * amount]));
    pos.setXYZ(i, x + o[0], y + o[1], z + o[2]);
  }
  return g;
}

/** Düzensiz, basık, organik bir kaya. Tabanı y≈-0.45, tepesi y≈1.1. */
export function rockGeometry(seed, hex) {
  const rand = mulberry32(seed);
  const g = colored(new THREE.IcosahedronGeometry(1, 1), hex);
  const pos = g.attributes.position;
  const offsets = new Map();
  // Birkaç büyük "çıkıntı" yönü: kaya yuvarlak top yerine yamru yumru olur
  const bumps = Array.from({ length: 4 }, () =>
    new THREE.Vector3(rand() - 0.5, rand() * 0.6, rand() - 0.5).normalize());
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    let s = offsets.get(key);
    if (s === undefined) {
      v.set(x, y, z).normalize();
      s = 0.82 + rand() * 0.22;
      for (const b of bumps) s += Math.max(0, v.dot(b) - 0.5) * 0.35;
      offsets.set(key, s);
    }
    pos.setXYZ(i, x * s, Math.max(y * s * 0.7 + 0.25, -0.45), z * s);
  }
  return merge([g]);
}
