import * as THREE from 'three';
import { Planet } from './planet.js';
import { fbm, smoothstep, mulberry32 } from './noise.js';
import { MOON_BODY } from './orbit.js';

// Ay: küçük, havasız, kraterli bir uydu. Gezegenle aynı arazi altyapısını kullanır (yürünebilir üçgenler,
// yüzey sorgusu), ama su, orman ve çimen yoktur. Renkler gri tonlarda, yüzeyler düz gölgeli (low poly).

export const MOON_R = MOON_BODY.R;
// Ayın yeri (gezegen merkezine göre, m): sabit durur, gezegenin çekim alanının epey dışında
export const MOON_POS = new THREE.Vector3(0.55, 0.42, -0.72).normalize().multiplyScalar(11000); // çekim alanları arasında ~5 km çekimsiz boşluk

const C = {
  light: new THREE.Color(0xb9b4aa),
  mid: new THREE.Color(0x938e86),
  dark: new THREE.Color(0x6b6862),
  crater: new THREE.Color(0x7c7871),
  rim: new THREE.Color(0xcac5bb),
};

export class Moon extends Planet {
  constructor() {
    super({ seed: 9001, radius: MOON_R });
    // Gezegenin doku katmanları (çayır/kaya) ayda olmaz: düz gölgeli, tepe renkli yalın malzeme
    this.terrain.material.dispose();
    this.terrain.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, flatShading: true });
    this.name = 'Ay';
  }

  _craterList() {
    if (this._craters) return this._craters;
    const rnd = mulberry32(4711);
    const list = [];
    for (let i = 0; i < 46; i++) {
      // Rastgele yön, birkaç büyük ve çok sayıda küçük krater
      const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      const big = i < 6;
      list.push({ x: s * Math.cos(a), y: u, z: s * Math.sin(a), r: big ? 0.22 + rnd() * 0.16 : 0.05 + rnd() * 0.09, d: big ? 7 + rnd() * 3 : 2.5 + rnd() * 3 });
    }
    this._craters = list;
    return list;
  }

  heightAt(x, y, z) {
    let h = 7 + fbm(this.nCont, x * 1.6, y * 1.6, z * 1.6, 3) * 5 + this.nDetail(x * 30, y * 30, z * 30) * 0.4;
    for (const c of this._craterList()) {
      const d = Math.hypot(x - c.x, y - c.y, z - c.z) / c.r; // krater merkezine uzaklık (yarıçap biriminde)
      if (d > 1.35) continue;
      if (d < 1) h -= c.d * (1 - d * d) * smoothstep(1, 0.75, d) + c.d * 0.15 * smoothstep(0.75, 1, d); // çanak
      h += c.d * 0.35 * Math.exp(-((d - 1) ** 2) / 0.02); // kenar sırtı
    }
    return Math.max(1, h);
  }

  _faceColor(out, h, slope, dx, dy, dz) {
    const n = fbm(this.nBiome, dx * 4, dy * 4, dz * 4, 3);
    out.copy(C.mid).lerp(C.light, smoothstep(-0.3, 0.4, n)); // geniş açık / koyu ovalar
    if (h < 4) out.lerp(C.crater, smoothstep(4, 1.5, h) * 0.8); // krater tabanları
    if (slope < 0.85) out.lerp(slope < 0.7 ? C.dark : C.rim, 0.6); // yamaçlar
    out.lerp(C.dark, Math.max(0, this.nDetail(dx * 60, dy * 60, dz * 60)) * 0.25);
  }

  _buildWater() {}         // ayda su yok
  update() {}
  grassColor() { return false; }
  forestAt() { return -1; }
  dryAt() { return 0; }
}
