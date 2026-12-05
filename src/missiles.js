import * as THREE from 'three';
import { makeEngineFlame } from './engine-flame.js';

// Jet füzeleri: Shift ile kanat altından sırayla (sol/sağ) atılır, arkasından alev ve duman izi çıkar,
// yere, suya, ağaca, kayaya, binaya ya da başka bir araca çarptığı yerde patlar.
// Takılma olmasın diye füzeler ve duman parçaları açılışta bir kez kurulur, sonra yeniden kullanılır.

const POOL = 8;            // aynı anda uçabilecek füze sayısı
const COOLDOWN = 0.45;     // iki atış arası (s)
const BOOST = 260;         // jet hızının üstüne eklenen hız (m/s)
const ACCEL = 140;         // motor ivmesi (m/s²)
const LIFE = 7;            // yakıt bitince (s) havada kendiliğinden patlar
const SMOKE = 160;         // duman izi parça havuzu
const _u = new THREE.Vector3(), _h = new THREE.Vector3(), _v = new THREE.Vector3(), _d = new THREE.Vector3(), _t = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);

function buildMissile(bodyMat, darkMat, tipMat) {
  const g = new THREE.Group();
  // Model +Z'ye doğru uzanır (burun +Z); grup quaternion'u yönü verir
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 2.4, 8).rotateX(Math.PI / 2), bodyMat);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.45, 8).rotateX(Math.PI / 2), tipMat);
  nose.position.z = 1.42;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.12, 8).rotateX(Math.PI / 2), darkMat);
  band.position.z = 0.75;
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.16, 8).rotateX(Math.PI / 2), darkMat);
  nozzle.position.z = -1.26;
  g.add(body, nose, band, nozzle);
  for (let i = 0; i < 4; i++) { // arka kanatçıklar (+ biçiminde)
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.24, 0.42), darkMat);
    fin.position.set(0, 0.22, -0.95);
    const holder = new THREE.Group();
    holder.rotation.z = i * Math.PI / 2;
    holder.add(fin);
    g.add(holder);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const flame = makeEngineFlame(0.14, 0.9);
  flame.group.position.z = -1.34;
  flame.group.rotation.y = Math.PI; // alev arkaya (−Z) çıksın
  g.add(flame.group);
  g.visible = false;
  return { group: g, flame, active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), t: 0, owner: null, smokeAcc: 0 };
}

export class Missiles {
  /** planet: çarpışma için (surfaceRadius, seaLevel, forEachObstacleNear); onHit(pos, label) patlamayı yapar */
  constructor(scene, planet, onHit) {
    this.scene = scene;
    this.planet = planet;
    this.onHit = onHit;
    this.onFire = null;
    this.cool = 0;
    this.side = 1;
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xdcdcd4, flatShading: true, roughness: 0.6, metalness: 0.2 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x3a3e44, flatShading: true, roughness: 0.7 });
    const tipMat = new THREE.MeshStandardMaterial({ color: 0xc8582a, flatShading: true, roughness: 0.6 });
    this.list = [];
    for (let i = 0; i < POOL; i++) {
      const m = buildMissile(bodyMat, darkMat, tipMat);
      scene.add(m.group);
      this.list.push(m);
    }
    // Duman izi: gri, yavaşça büyüyüp solan küçük parçalar (tek malzeme, saydamlık parça başına ölçekle verilir)
    this.smokeGeo = new THREE.IcosahedronGeometry(1, 0);
    this.smoke = [];
    for (let i = 0; i < SMOKE; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: 0xd8d6d0, flatShading: true, roughness: 1, transparent: true, opacity: 0.6, depthWrite: false });
      const s = new THREE.Mesh(this.smokeGeo, mat);
      s.visible = false;
      s.frustumCulled = false;
      scene.add(s);
      this.smoke.push({ mesh: s, t: 0, life: 1, vel: new THREE.Vector3() });
    }
    this.smokeI = 0;
  }

  /** Jet ateşler (sol tık basılıyken her karede çağrılabilir; bekleme süresini kendisi tutar) */
  tryFire(jet) {
    if (this.cool > 0) return false;
    const m = this.list.find((x) => !x.active) || this.list.reduce((a, b) => (a.t > b.t ? a : b));
    if (m.active) this._explode(m, null); // havuz doluysa en eski füze patlar
    this.cool = COOLDOWN;
    this.side = -this.side;
    const q = jet.quat;
    // Kanat altı askı noktası (jetin yarı genişliğinin ~%30'u, gövdenin biraz altı)
    const halfSpan = jet.c && jet.c.EXIT_X ? jet.c.EXIT_X - 1.5 : 5;
    _v.set(this.side * Math.max(1.6, halfSpan * 0.4), jet.onGround ? 0.1 : -0.9, 0).applyQuaternion(q);
    m.pos.copy(jet.position).add(_v);
    const fwd = _d.copy(jet.forward);
    m.vel.copy(jet.velocity && jet.velocity.lengthSq() > 1 ? jet.velocity : fwd.clone().multiplyScalar(jet.speed || 0));
    m.vel.addScaledVector(fwd, 25); // fırlatma: hemen jetin önüne geçsin
    m.dir = fwd.clone();
    m.speed = m.vel.length();
    m.sMax = (jet.speed || 0) + BOOST;
    m.t = 0;
    m.owner = jet;
    m.active = true;
    m.smokeAcc = 0;
    m.group.visible = true;
    m.group.position.copy(m.pos);
    m.group.quaternion.setFromUnitVectors(Z, fwd);
    if (this.onFire) this.onFire(m.pos);
    return true;
  }

  update(dt) {
    this.cool = Math.max(0, this.cool - dt);
    for (const m of this.list) if (m.active) this._step(m, dt);
    for (const s of this.smoke) {
      if (!s.mesh.visible) continue;
      s.t += dt;
      const k = s.t / s.life;
      if (k >= 1) { s.mesh.visible = false; continue; }
      s.mesh.position.addScaledVector(s.vel, dt);
      s.vel.multiplyScalar(Math.exp(-1.5 * dt));
      s.mesh.scale.setScalar(0.35 + k * 2.2);
      s.mesh.material.opacity = 0.55 * (1 - k) * (1 - k);
    }
  }

  _step(m, dt) {
    m.t += dt;
    const fwd = m.dir;
    // Motor yanarken hızlanır (en çok jet hızı + BOOST)
    m.speed = Math.min(m.speed + ACCEL * dt, m.sMax);
    // Gezegen küçük: füze uçaklar gibi yerin kavisini izler. Ufka göre dalış/tırmanış açısı korunur,
    // yön gezegenin çevresinde taşınır; yerçekimi açıyı yavaşça aşağı büker.
    const up0 = _u.copy(m.pos).normalize();
    let gamma = Math.asin(Math.max(-1, Math.min(1, fwd.dot(up0))));
    _h.copy(fwd).addScaledVector(up0, -fwd.dot(up0));
    if (_h.lengthSq() < 1e-8) _h.set(1, 0, 0).addScaledVector(up0, -up0.x);
    _h.normalize();
    const prev = _v.copy(m.pos);
    m.pos.addScaledVector(fwd, m.speed * dt);
    m.vel.copy(fwd).multiplyScalar(m.speed);
    const up1 = _u.copy(m.pos).normalize();
    _h.addScaledVector(up1, -_h.dot(up1)).normalize();
    gamma -= (2.5 * Math.cos(gamma) / Math.max(60, m.speed)) * dt;
    fwd.copy(_h).multiplyScalar(Math.cos(gamma)).addScaledVector(up1, Math.sin(gamma)).normalize();
    // Çarpışma: önceki konumdan yeni konuma kadar parçalı denetim (hızlı füze ince ağaçların içinden geçmesin)
    const dist = prev.distanceTo(m.pos);
    const n = Math.max(1, Math.ceil(dist / 3));
    for (let i = 1; i <= n; i++) {
      // Denetlenen nokta füzenin burnu: gövde yere / engele gömülmeden patlar
      const p = _t.copy(prev).lerp(m.pos, i / n).addScaledVector(fwd, 1.6);
      const hit = m.t > 0.08 && this._hitAt(p, m.owner);
      if (hit) {
        m.pos.copy(p);
        if (hit === 'yer' || hit === 'su') { // patlama tam yüzeyde (içinde değil)
          const d = _d.copy(p).normalize();
          m.pos.copy(d).multiplyScalar(Math.max(this.planet.surfaceRadius(d.x, d.y, d.z), this.planet.seaLevel) + 0.3);
        }
        this._explode(m, hit);
        return;
      }
    }
    if (m.t > LIFE) { this._explode(m, 'havada'); return; }
    m.group.position.copy(m.pos);
    m.group.quaternion.setFromUnitVectors(Z, fwd);
    m.flame.update(1, dt);
    // Duman izi
    m.smokeAcc += dt * 40;
    while (m.smokeAcc >= 1) {
      m.smokeAcc -= 1;
      const s = this.smoke[this.smokeI];
      this.smokeI = (this.smokeI + 1) % SMOKE;
      s.mesh.visible = true;
      s.t = 0;
      s.life = 1.6 + Math.random() * 0.8;
      s.mesh.position.copy(m.pos).addScaledVector(fwd, -1.6 - Math.random() * 1.2);
      s.vel.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(2);
      s.mesh.scale.setScalar(0.35);
    }
  }

  /** Bu noktada bir şeye çarpıyor mu? Çarptığı şeyin adını verir. */
  _hitAt(w, owner) {
    const planet = this.planet;
    const r = w.length();
    const d = _d.copy(w).divideScalar(r);
    const terrain = planet.surfaceRadius(d.x, d.y, d.z);
    if (r < Math.max(terrain, planet.seaLevel) + 0.15) return terrain < planet.seaLevel ? 'su' : 'yer'; // füze yarıçapı kadar pay
    if (r - Math.max(terrain, planet.seaLevel) > 60) return null; // engeller yerin yakınında
    let hit = null;
    const t = new THREE.Vector3();
    planet.forEachObstacleNear(w, (o) => {
      if (hit || o.disabled || o.owner === owner) return;
      t.subVectors(w, o.position);
      const horiz = t.addScaledVector(d, -t.dot(d)).length();
      const h = r - o.position.length();
      if (o.top) { if (h < o.top && h > -1 && horiz < o.radius) hit = o.label || 'kaya'; return; }
      const height = o.radius * 18; // ağaç
      if (h < 0 || h > height) return;
      const reach = h < 1.5 ? o.radius : o.radius * 4.5 * (1 - (h - 1.5) / (height - 1.5)) + o.radius;
      if (horiz < reach) hit = 'ağaç';
    });
    return hit;
  }

  _explode(m, label) {
    m.active = false;
    m.group.visible = false;
    m.flame.update(0, 0.016);
    if (label && this.onHit) this.onHit(m.pos.clone(), label);
  }
}
