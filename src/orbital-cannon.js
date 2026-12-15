import * as THREE from 'three';

// Yörünge topu: istasyonun altındaki kule. İstasyonun içindeki bilgisayardan kullanılır.
// Nişan: istasyonun yerel ekseninde, gezegene doğru (−Y) yönden iki açı (yana / ileri-geri).
// Kamera namlunun ucundan nişan yönüne bakar (dürbün). Sol tık: mermi; yere değince onImpact(nokta).
// Mermi gezegen çerçevesinde düz gider (hedef ateşlendiği anda hesaplanır; gezegen dönmez).

const MAX_AIM = 0.3;        // rad: namlu dikeyden en çok bu kadar yatar (~17°; gezegen istasyondan ~18°'lik bir daire görünür)
const SHELL_SPEED = 700;    // m/s
const RELOAD = 2.2;         // s
const FOV_MIN = 4, FOV_MAX = 45;

const _d = new THREE.Vector3(), _p = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3();
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _e = new THREE.Euler();
const DOWN = new THREE.Vector3(0, -1, 0);

export class OrbitalCannon {
  constructor({ station, planet, scene, camera, onImpact, onFire }) {
    this.st = station; this.planet = planet; this.scene = scene; this.camera = camera;
    this.onImpact = onImpact; this.onFire = onFire;
    this.active = false;
    this.ax = 0; this.az = 0;          // nişan açıları: yana (yerel Z çevresinde), ileri-geri (yerel X çevresinde)
    this.fov = 22;
    this.reload = 0;
    this.shells = [];
    this.aimDir = new THREE.Vector3(0, -1, 0); // dünya
    this.target = null;                // nişanın yerdeki noktası (yoksa null)
    this._prevClick = false;
    // Mermi görünümü: parlak turuncu çekirdek + iz çizgisi
    // Mermi görünümü: beyaz-sıcak çekirdek, turuncu parıltı, uzun plazma kuyruğu (üç kat koni), yolda kıvılcımlar
    const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false };
    this.shellGeo = new THREE.IcosahedronGeometry(1.1, 1);
    this.shellMat = new THREE.MeshBasicMaterial({ color: 0xfff4d6, fog: false });
    this.glowGeo = new THREE.IcosahedronGeometry(1, 1);
    this.glowMats = [new THREE.MeshBasicMaterial({ color: 0xffa24a, opacity: 0.55, ...add }), new THREE.MeshBasicMaterial({ color: 0xff5a2a, opacity: 0.22, ...add })];
    this.tailGeo = new THREE.ConeGeometry(1, 1, 10, 1, true).translate(0, 0.5, 0).rotateX(-Math.PI / 2); // taban mermide, uç geride (−Z)
    this.tailMats = [new THREE.MeshBasicMaterial({ color: 0xfff0c8, opacity: 0.9, side: THREE.DoubleSide, ...add }),
      new THREE.MeshBasicMaterial({ color: 0xff9a40, opacity: 0.45, side: THREE.DoubleSide, ...add }),
      new THREE.MeshBasicMaterial({ color: 0xff4a20, opacity: 0.2, side: THREE.DoubleSide, ...add })];
    this.sparkGeo = new THREE.OctahedronGeometry(0.5, 0);
    this.sparkMat = new THREE.MeshBasicMaterial({ color: 0xffc070, opacity: 1, ...add });
    this.flashMat = new THREE.MeshBasicMaterial({ color: 0xffe0a0, opacity: 1, ...add });
    this.sparks = []; this.flashes = [];
    // Arayüz: nişangâh ve bilgi satırı
    const el = this.el = document.createElement('div');
    Object.assign(el.style, { position: 'fixed', inset: '0', pointerEvents: 'none', display: 'none', zIndex: 6, color: '#ffb27a', font: '600 14px system-ui, sans-serif', textShadow: '0 1px 2px #000' });
    el.innerHTML = `
      <div style="position:absolute;inset:0;background:radial-gradient(circle at 50% 50%, transparent 38%, rgba(10,8,6,0.82) 62%)"></div>
      <div style="position:absolute;left:50%;top:50%;width:120px;height:120px;margin:-60px 0 0 -60px;border:2px solid rgba(255,138,74,0.9);border-radius:50%"></div>
      <div style="position:absolute;left:50%;top:50%;width:2px;height:240px;margin:-120px 0 0 -1px;background:linear-gradient(#ff8a4a00,#ff8a4ad0 40%,#ff8a4a00 46%,#ff8a4a00 54%,#ff8a4ad0 60%,#ff8a4a00)"></div>
      <div style="position:absolute;left:50%;top:50%;width:240px;height:2px;margin:-1px 0 0 -120px;background:linear-gradient(90deg,#ff8a4a00,#ff8a4ad0 40%,#ff8a4a00 46%,#ff8a4a00 54%,#ff8a4ad0 60%,#ff8a4a00)"></div>
      <div data-k="title" style="position:absolute;left:50%;top:24px;transform:translateX(-50%);letter-spacing:3px;font-size:15px">YÖRÜNGE TOPU</div>
      <div data-k="info" style="position:absolute;left:50%;bottom:64px;transform:translateX(-50%);white-space:nowrap"></div>
      <div style="position:absolute;left:50%;bottom:36px;transform:translateX(-50%);white-space:nowrap;color:#e9e3d3;font-weight:500;font-size:13px">Fare nişan · Sol tık ateş · Tekerlek yakınlaştır · E bilgisayardan kalk</div>`;
    document.body.appendChild(el);
    this.info = el.querySelector('[data-k="info"]');
  }

  enter() {
    this.active = true;
    this._fov0 = this.camera.fov;
    this._prevClick = true; // girerken basılı olan tık ateş etmesin
    this.el.style.display = '';
  }

  exit() {
    if (!this.active) return;
    this.active = false;
    this.el.style.display = 'none';
    this.camera.fov = this._fov0; this.camera.updateProjectionMatrix();
  }

  /** Nişan doğrultusu boyunca gezegen yüzeyini (ya da denizi) bul */
  _ray(from, dir) {
    const P = this.planet;
    const surf = (p) => { _u.copy(p).normalize(); return Math.max(P.surfaceRadius(_u.x, _u.y, _u.z), P.seaLevel); };
    let prev = 0;
    for (let s = 8; s < 8000; s += 8) {
      _p.copy(from).addScaledVector(dir, s);
      if (_p.length() <= surf(_p)) {
        let lo = prev, hi = s;
        for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; _p.copy(from).addScaledVector(dir, m); if (_p.length() <= surf(_p)) hi = m; else lo = m; }
        return from.clone().addScaledVector(dir, hi);
      }
      prev = s;
    }
    return null;
  }

  update(dt, input, mouse) {
    this.reload = Math.max(0, this.reload - dt);
    this._updateShells(dt);
    const C = this.st.cannon;
    if (this.active) {
      // Nişan: dürbün yakınlaştıkça fare daha ince ayar yapar
      const k = 0.0016 * (this.fov / FOV_MAX);
      this.ax += mouse.dx * k; this.az -= mouse.dy * k;
      const a = Math.hypot(this.ax, this.az);
      if (a > MAX_AIM) { this.ax *= MAX_AIM / a; this.az *= MAX_AIM / a; } // nişan dairesel sınırda kalır
      if (mouse.wheel) this.fov = THREE.MathUtils.clamp(this.fov * (mouse.wheel > 0 ? 1.15 : 1 / 1.15), FOV_MIN, FOV_MAX);
    } else {
      // Kullanılmıyorken namlu yavaşça dik aşağı döner; zaten sıfırdaysa matris güncellemesine gerek yok
      if (Math.abs(this.ax) < 1e-4 && Math.abs(this.az) < 1e-4) {
        this.ax = this.az = 0;
        return;
      }
      this.ax *= Math.exp(-0.8 * dt); this.az *= Math.exp(-0.8 * dt);
    }
    _q.setFromEuler(_e.set(this.az, 0, this.ax));
    C.pivot.quaternion.copy(_q);                                  // namlu (yerelde −Y) nişana döner
    if (!this.active) return;
    this.st.model.updateMatrixWorld(true);
    const muzzle = C.muzzle.getWorldPosition(_w);
    this.aimDir.copy(DOWN).applyQuaternion(_q).applyQuaternion(this.st.model.quaternion).normalize();
    this.target = this._ray(muzzle, this.aimDir);
    // Kamera: namlunun ucundan nişan yönüne; ekranın üstü istasyonun gidiş yönü (−Z)
    const cam = this.camera;
    cam.position.copy(muzzle).addScaledVector(this.aimDir, 3);
    _u.set(0, 0, -1).applyQuaternion(this.st.model.quaternion);
    _m.lookAt(cam.position, _d.copy(cam.position).add(this.aimDir), _u);
    cam.quaternion.setFromRotationMatrix(_m);
    cam.up.copy(_u);
    if (cam.fov !== this.fov) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    // Ateş: sol tık (basış anında), dolum bitmişse
    const click = input.mouseHeld(0);
    if (click && !this._prevClick && this.reload <= 0) this.fire(muzzle);
    this._prevClick = click;
    const dist = this.target ? `Hedef ${Math.round(this.target.distanceTo(muzzle))} m` : 'Hedef yok';
    const rel = this.reload > 0 ? `dolduruluyor ${this.reload.toFixed(1)} sn` : 'HAZIR';
    const t = `${dist} · ${rel} · yakınlık ×${(FOV_MAX / this.fov).toFixed(1)}`;
    if (this.info.textContent !== t) this.info.textContent = t;
  }

  fire(muzzle = this.st.cannon.muzzle.getWorldPosition(new THREE.Vector3())) {
    this.reload = RELOAD;
    const from = muzzle.clone(), dir = this.aimDir.clone();
    const to = this.target ? this.target.clone() : from.clone().addScaledVector(dir, 6000);
    const mesh = new THREE.Group();
    mesh.add(new THREE.Mesh(this.shellGeo, this.shellMat));
    const g1 = new THREE.Mesh(this.glowGeo, this.glowMats[0]); g1.scale.setScalar(2.6);
    const g2 = new THREE.Mesh(this.glowGeo, this.glowMats[1]); g2.scale.setScalar(5.5);
    mesh.add(g1, g2);
    // Kuyruk: gidiş yönünün tersine uzayan iç içe koniler (yerel +Z = gidiş yönü)
    const tails = [[0.9, 1], [1.9, 0.7], [3.2, 0.45]].map(([w, l], i) => { const c = new THREE.Mesh(this.tailGeo, this.tailMats[i]); c.userData = { w, l }; mesh.add(c); return c; });
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    mesh.traverse((o) => { o.frustumCulled = false; });
    this.scene.add(mesh);
    this.shells.push({ from, dir, to, hit: !!this.target, T: from.distanceTo(to) / SHELL_SPEED, t: 0, mesh, tails, spark: 0 });
    // Namlu ağzı parlaması
    const f = new THREE.Mesh(this.glowGeo, this.flashMat); f.position.copy(from); f.frustumCulled = false;
    this.scene.add(f); this.flashes.push({ m: f, t: 0 });
    if (this.onFire) this.onFire(from);
    this.fov = Math.min(FOV_MAX, this.fov * 1.06); // geri tepme hissi
  }

  _updateShells(dt) {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.t += dt;
      const k = Math.min(1, s.t / s.T);
      s.mesh.position.lerpVectors(s.from, s.to, k);
      // Kuyruk uzunluğu: namludan çıkınca hızla uzar (en çok ~140 m), hafifçe titrer
      const len = Math.min(140, s.t * SHELL_SPEED) * (0.9 + 0.1 * Math.random());
      for (const c of s.tails) c.scale.set(c.userData.w, c.userData.w, len * c.userData.l);
      s.mesh.children[1].scale.setScalar(2.4 + Math.random() * 0.6);
      // Yol boyunca kıvılcımlar
      s.spark += dt;
      while (s.spark > 0.02) {
        s.spark -= 0.02;
        const m = new THREE.Mesh(this.sparkGeo, this.sparkMat.clone()); m.frustumCulled = false;
        m.position.copy(s.mesh.position).addScaledVector(s.dir, -Math.random() * 20);
        const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(14);
        this.scene.add(m); this.sparks.push({ m, v, t: 0, life: 0.5 + Math.random() * 0.5 });
      }
      if (k >= 1) {
        this.scene.remove(s.mesh);
        this.shells.splice(i, 1);
        if (s.hit && this.onImpact) this.onImpact(s.to);
      }
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i]; p.t += dt;
      p.m.position.addScaledVector(p.v, dt);
      const a = 1 - p.t / p.life;
      p.m.material.opacity = Math.max(0, a); p.m.scale.setScalar(0.4 + a);
      if (a <= 0) { this.scene.remove(p.m); p.m.material.dispose(); this.sparks.splice(i, 1); }
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]; f.t += dt;
      const a = 1 - f.t / 0.25;
      f.m.scale.setScalar(2 + f.t * 40); this.flashMat.opacity = Math.max(0, a);
      if (a <= 0) { this.scene.remove(f.m); this.flashes.splice(i, 1); }
    }
  }
}
