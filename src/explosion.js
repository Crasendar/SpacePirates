import * as THREE from 'three';

// Stilize low-poly patlama: ateş topu, yükselen duman, saçılan enkaz, ışık parlaması ve yerde şok halkası.
// Dünya uzayında çalışır (yukarı = gezegen merkezinden dışarı).
// Takılma olmasın diye her şey açılışta bir kez kurulur ve yeniden kullanılır: patlama anında sahneye yeni
// ışık ya da malzeme eklenmez (eklenirse three.js bütün shader'ları yeniden derler → oyun donar).
// Işık sahnede hep durur (kapalıyken şiddeti 0); patlama parçaları açılışta birkaç kare görünmez şekilde
// çizilip shader'ları önceden derlenir.

const GRAV = 9.8;
const FIRE_COLORS = [0xfff1b0, 0xffc04a, 0xff8a2a, 0xf25a1e];
const DEBRIS_COLORS = [0xe9e3d3, 0xdf6a2e, 0x3b3f46, 0x26282c];
const POOL = 4;        // aynı anda en fazla dört patlama (beşincisi en eskisinin yerine geçer; füzeler art arda patlayabilir)
const N_FIRE = 12, N_SMOKE = 14, N_DEBRIS = 22;
const LIFE = 11;

const fireGeo = new THREE.IcosahedronGeometry(1, 1);
const smokeGeo = new THREE.IcosahedronGeometry(1, 1);
const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
const ringGeo = new THREE.RingGeometry(0.8, 1, 32).rotateX(-Math.PI / 2);
const _v = new THREE.Vector3(), _c = new THREE.Color(), Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);

export class Explosions {
  constructor(scene, planet) {
    this.scene = scene;
    this.planet = planet;
    this.debrisMats = DEBRIS_COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c, flatShading: true, roughness: 0.7 }));
    this.rigs = [];
    for (let i = 0; i < POOL; i++) this.rigs.push(this._makeRig());
    // Sürekli ışık: sayısı değişmez, shader yeniden derlenmez
    this.light = new THREE.PointLight(0xffa850, 0, 160, 1.6);
    scene.add(this.light);
    this._warm = 3; // ilk karelerde parçalar görünmez biçimde çizilir (shader ön derleme)
    for (const r of this.rigs) this._setWarm(r, true);
  }

  _makeRig() {
    const g = new THREE.Group();
    g.visible = false;
    this.scene.add(g);
    const rig = { g, t: LIFE + 1, up: new THREE.Vector3(), s: 1, fire: [], smoke: [], debris: [], active: false };
    for (let i = 0; i < N_FIRE; i++) {
      const m = new THREE.Mesh(fireGeo, new THREE.MeshBasicMaterial({ color: FIRE_COLORS[i % 4], transparent: true, fog: false }));
      g.add(m);
      rig.fire.push({ m, p0: new THREE.Vector3(), r: 1, delay: 0, base: FIRE_COLORS[i % 4] });
    }
    for (let i = 0; i < N_SMOKE; i++) {
      const m = new THREE.Mesh(smokeGeo, new THREE.MeshStandardMaterial({
        color: i % 3 ? 0x55514e : 0x77726d, flatShading: true, roughness: 1, transparent: true, opacity: 0, depthWrite: false,
      }));
      g.add(m);
      rig.smoke.push({ m, p0: new THREE.Vector3(), drift: new THREE.Vector3(), lift: 1, delay: 0, r: 1, rise: 1 });
    }
    for (let i = 0; i < N_DEBRIS; i++) {
      const m = new THREE.Mesh(debrisGeo, this.debrisMats[i % 4]);
      m.castShadow = true;
      g.add(m);
      rig.debris.push({ m, p0: new THREE.Vector3(), v: new THREE.Vector3(), spin: new THREE.Vector3(), rest: false, size: 1, sc: new THREE.Vector3() });
    }
    rig.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffe2b0, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    g.add(rig.ring);
    return rig;
  }

  /** Ön derleme: parçalar her yerde çizilsin (görünmez: saydamlık 0 / çok küçük) */
  _setWarm(rig, on) {
    rig.g.visible = on;
    rig.g.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = !on;
      if (on) o.scale.setScalar(1e-4);
    });
  }

  /** pos: patlama noktası (dünya), s: büyüklük çarpanı */
  spawn(pos, s = 1) {
    if (this._warm > 0) { this._warm = 0; for (const r of this.rigs) this._setWarm(r, false); }
    // Boştaki ya da en eski düzeneği kullan
    const rig = this.rigs.find((r) => !r.active) || this.rigs.reduce((a, b) => (a.t > b.t ? a : b));
    const up = rig.up.copy(pos).normalize();
    const t1 = new THREE.Vector3().crossVectors(up, Math.abs(up.y) < 0.9 ? Y : X).normalize();
    const t2 = new THREE.Vector3().crossVectors(up, t1);
    const rnd = (a) => (Math.random() * 2 - 1) * a;
    const around = (out, r, h) => out.copy(pos).addScaledVector(t1, rnd(r)).addScaledVector(t2, rnd(r)).addScaledVector(up, h);
    rig.s = s;
    rig.t = 0;
    rig.active = true;
    rig.g.visible = true;
    rig.fire.forEach((f, i) => {
      around(f.p0, 3.5 * s * (1 - i / 16), (2 + (i / 11) * 9 + Math.random() * 2) * s); // alttan yukarı ateş sütunu
      f.r = (3 + Math.random() * 3) * s * (1.15 - i / 24);
      f.delay = (i / 11) * 0.18 + Math.random() * 0.05;
    });
    rig.smoke.forEach((sm, i) => {
      around(sm.p0, 4 * s, (2 + Math.random() * 6) * s);
      sm.lift = i % 3 === 0 ? 0.15 : 0.5 + Math.random() * 0.5;
      sm.delay = 0.15 + Math.random() * 0.6;
      sm.r = (3.5 + Math.random() * 3) * s;
      sm.rise = (4 + Math.random() * 4) * s;
      sm.drift.copy(t1).multiplyScalar(rnd(1.2)).addScaledVector(t2, rnd(1.2));
    });
    for (const d of rig.debris) {
      d.size = (0.3 + Math.random() * 0.9) * s;
      d.sc.set(d.size, d.size * (0.3 + Math.random()), d.size * (0.5 + Math.random()));
      d.m.scale.copy(d.sc);
      around(d.p0, 1.5 * s, 1.5 * s);
      d.v.copy(up).multiplyScalar((8 + Math.random() * 18) * s).addScaledVector(t1, rnd(16) * s).addScaledVector(t2, rnd(16) * s);
      d.spin.set(rnd(8), rnd(8), rnd(8));
      d.rest = false;
      d.m.visible = true;
    }
    rig.ring.position.copy(pos).addScaledVector(up, 0.4);
    rig.ring.quaternion.setFromUnitVectors(Y, up);
    this.light.position.copy(pos).addScaledVector(up, 5 * s);
    this.light.distance = 160 * s;
    this._lightRig = rig;
    this._step(rig, 0);
    return rig;
  }

  update(dt) {
    if (this._warm > 0 && --this._warm === 0) for (const r of this.rigs) this._setWarm(r, false);
    for (const rig of this.rigs) if (rig.active) this._step(rig, dt);
    const lr = this._lightRig;
    this.light.intensity = lr && lr.active ? 4000 * lr.s * Math.max(0, 1 - lr.t / 0.7) ** 2 : 0;
  }

  _step(e, dt) {
    const t = (e.t += dt);
    // Hepsi geçen süreye göre hesaplanır (kare hızından bağımsız)
    // Ateş topu: hızla büyür, sonra kızıllaşıp küçülür
    for (const f of e.fire) {
      const k = Math.max(0, t - f.delay);
      const grow = Math.min(1, k / 0.3);
      const fade = Math.max(0, Math.min(1, (k - 0.4) / 1.2));
      f.m.scale.setScalar(f.r * (0.2 + 0.8 * grow * (2 - grow)) * (1 - fade * 0.5) + 0.001);
      f.m.material.opacity = 1 - fade;
      f.m.material.color.setHex(f.base).lerp(_c.set(0x6a1a08), fade * 0.8);
      f.m.position.copy(f.p0).addScaledVector(e.up, k * 4 * e.s);
      f.m.visible = fade < 1;
    }
    // Duman: yükselir, genişler, solar
    for (const sm of e.smoke) {
      const k = t - sm.delay;
      sm.m.visible = k > 0;
      if (k <= 0) continue;
      const life = Math.min(1, k / 9);
      sm.m.scale.setScalar(sm.r * (0.5 + Math.sqrt(life) * 1.0));
      sm.m.material.opacity = 0.7 * Math.min(1, k / 0.4) * (1 - life) ** 1.5;
      const rise = (sm.rise * sm.lift * 9 * (1 - (1 - life) ** 2)) / 2; // yavaşlayarak yükselir
      sm.m.position.copy(sm.p0).addScaledVector(e.up, rise).addScaledVector(sm.drift, k);
    }
    // Enkaz: balistik uçuş (kapalı biçim), yere değince durur; sonunda küçülüp kaybolur
    for (const d of e.debris) {
      if (!d.rest) {
        const p = d.m.position.copy(d.p0).addScaledVector(d.v, t).addScaledVector(e.up, -0.5 * GRAV * t * t);
        d.m.rotation.set(d.spin.x * t, d.spin.y * t, d.spin.z * t);
        const r = p.length();
        _v.copy(p).divideScalar(r);
        const ground = Math.max(this.planet.surfaceRadius(_v.x, _v.y, _v.z), this.planet.seaLevel);
        if (t > 0.1 && r < ground + d.size * 0.3) { p.copy(_v).multiplyScalar(ground + d.size * 0.3); d.rest = true; }
      }
      const shrink = Math.max(0, 1 - Math.max(0, t - 8) / 2);
      d.m.scale.copy(d.sc).multiplyScalar(shrink);
      d.m.visible = shrink > 0;
    }
    const rk = Math.min(1, t / 0.8);
    e.ring.scale.setScalar(1 + rk * 32 * e.s);
    e.ring.material.opacity = 0.7 * (1 - rk);
    e.ring.visible = rk < 1;
    if (t > LIFE) { e.active = false; e.g.visible = false; }
  }
}
