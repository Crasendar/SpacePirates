import * as THREE from 'three';
import { wind } from './wind.js';

// Havadaki rüzgâr çizgileri: kameranın çevresinde, rüzgârın estiği yönde süzülen ince, yarı saydam
// beyaz şeritler. Hafif dalgalı bir yol boyunca uzayıp kaybolurlar. Sayıları ve görünürlükleri
// rüzgârın hızına bağlıdır (sakin havada görünmezler). Stil: sade, yumuşak; parlama/bulanıklık yok.

const COUNT = 36;        // aynı anda en fazla şerit
const SEGS = 18;         // şerit başına bölüt
const SPREAD = 34;       // kameradan yatay uzaklık (m)

const _up = new THREE.Vector3(), _dir = new THREE.Vector3(), _side = new THREE.Vector3();
const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _toCam = new THREE.Vector3(), _w = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3();

export class WindStreaks {
  constructor(scene, planet) {
    this.planet = planet;
    const verts = COUNT * (SEGS + 1) * 2;
    this.pos = new Float32Array(verts * 3);
    this.col = new Float32Array(verts * 4);
    const idx = [];
    for (let s = 0; s < COUNT; s++) {
      const o = s * (SEGS + 1) * 2;
      for (let i = 0; i < SEGS; i++) {
        const a = o + i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    this.geo = g;
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
    this.items = Array.from({ length: COUNT }, () => ({ age: 0, life: 0, alive: false }));
    this._spawnTimer = 0;
  }

  _spawn(it, camPos) {
    _up.copy(camPos).normalize();
    wind.at(_up, _dir);
    if (_dir.lengthSq() < 1e-6) return;
    _dir.normalize();
    _side.crossVectors(_up, _dir).normalize();
    it.L = 7 + Math.random() * 8;                       // görünen şerit boyu
    it.speed = 5 + wind.speed * 3;                     // görsel hız (gerçek rüzgârdan hızlı: okunur olsun)
    it.life = 2.6 + Math.random() * 1.6;
    it.age = 0;
    it.seed = Math.random() * 100;
    it.amp = 0.3 + Math.random() * 0.6;
    it.curl = Math.random() < 0.25 ? 1 : 0;            // bazıları küçük bir kıvrım yapar
    it.width = 0.08 + Math.random() * 0.07;
    it.dir = _dir.clone();
    it.side = _side.clone();
    it.up = _up.clone();
    // Başlangıç: kameranın çevresinde, rüzgârın geldiği tarafa biraz kaydırılmış
    const a = Math.random() * Math.PI * 2, r = 6 + Math.sqrt(Math.random()) * SPREAD;
    _p.copy(camPos)
      .addScaledVector(_dir, Math.cos(a) * r - it.speed * it.life * 0.4)
      .addScaledVector(_side, Math.sin(a) * r)
      .addScaledVector(_up, (Math.random() - 0.35) * 14);
    // Yerin altına girmesin
    const d = _t.copy(_p).normalize();
    const ground = Math.max(this.planet.surfaceRadius(d.x, d.y, d.z), this.planet.seaLevel) + 1.2;
    if (_p.length() < ground) _p.copy(d).multiplyScalar(ground + Math.random() * 6);
    it.start = _p.clone();
    it.alive = true;
  }

  _path(it, u, out) {
    const s = it.seed;
    out.copy(it.start).addScaledVector(it.dir, u)
      .addScaledVector(it.up, Math.sin(u * 0.32 + s) * it.amp)
      .addScaledVector(it.side, Math.sin(u * 0.17 + s * 1.7) * it.amp * 1.4);
    if (it.curl) { // yolun ortasında küçük bir halka
      const c = u - it.speed * it.life * 0.5, R = 1.1;
      const k = Math.exp(-(c * c) / 6);
      const ang = c * 1.2;
      out.addScaledVector(it.up, Math.sin(ang) * R * k).addScaledVector(it.dir, (Math.cos(ang) - 1) * R * k * 0.8);
    }
    return out;
  }

  update(dt, camera) {
    const strength = Math.min(1, Math.max(0, (wind.speed - 0.7) / 2.3)); // sakinde görünmez
    const wanted = Math.round(COUNT * (0.25 + 0.75 * strength));
    // Doğma hızı süreye bağlı (kare hızından bağımsız): saniyede ~12 şerit
    this._spawnTimer = Math.min(6, this._spawnTimer + dt * 12);
    let alive = 0;
    for (const it of this.items) if (it.alive) alive++;
    for (const it of this.items) {
      if (!it.alive && alive < wanted && this._spawnTimer >= 1 && strength > 0) {
        this._spawn(it, camera.position);
        it.age = Math.random() * it.life * 0.3; // hepsi aynı anda başlamasın
        this._spawnTimer -= 1;
        alive++;
      }
    }
    const camPos = camera.position;
    let v = 0;
    for (const it of this.items) {
      let lifeA = 0;
      if (it.alive) {
        it.age += dt;
        if (it.age >= it.life) it.alive = false;
        const n = it.age / it.life;
        lifeA = Math.min(1, n / 0.2) * Math.min(1, (1 - n) / 0.3) * (0.3 + 0.4 * strength);
      }
      const head = (it.age || 0) * (it.speed || 0), tail = head - (it.L || 0);
      for (let i = 0; i <= SEGS; i++) {
        const k = i / SEGS;
        if (lifeA <= 0) {
          for (let j = 0; j < 2; j++, v++) { this.pos.fill(0, v * 3, v * 3 + 3); this.col[v * 4 + 3] = 0; }
          continue;
        }
        const u = tail + (head - tail) * k;
        this._path(it, u, _a);
        this._path(it, u + 0.3, _b);
        _t.subVectors(_b, _a).normalize();
        _toCam.subVectors(camPos, _a).normalize();
        _w.crossVectors(_t, _toCam).normalize().multiplyScalar(it.width * (0.4 + 0.6 * Math.sin(Math.PI * k)));
        const alpha = lifeA * Math.sin(Math.PI * k) ** 1.5; // uçlarda incelip kaybolur
        for (const sg of [-1, 1]) {
          this.pos[v * 3] = _a.x + _w.x * sg;
          this.pos[v * 3 + 1] = _a.y + _w.y * sg;
          this.pos[v * 3 + 2] = _a.z + _w.z * sg;
          this.col[v * 4] = 0.96; this.col[v * 4 + 1] = 0.97; this.col[v * 4 + 2] = 1.0;
          this.col[v * 4 + 3] = alpha;
          v++;
        }
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}
