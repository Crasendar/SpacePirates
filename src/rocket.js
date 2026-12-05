import * as THREE from 'three';
import { colored, merge } from './geo-utils.js';
import { makeEngineFlame } from './engine-flame.js';
import { gravity, airDensity, spaceFactor, elements, SpaceState } from './orbit.js';

// Dikey kalkışlı roket "Ufuk-1": fırlatma rampasından burnu yukarıda kalkar, eğilerek (yerçekimi dönüşü)
// atmosferden çıkar ve yörüngeye oturur. Uzay fiziği Gezgin'le aynı (SpaceState).
// Gövde eksenleri: burun −Z, taban z = 0 (konum = taban noktası). Rampada burun gezegenin yukarısını gösterir;
// gövdenin −Y ekseni "eğilme yönü"dür (↑ ile burun o yana yatar, yatay uçuşta −Y yere bakar).

const MAIN_ACC = 38;      // tam gaz ivmesi (m/s², ~3.9 g)
const DRAG = 0.0008;      // deniz seviyesinde hava sürtünmesi
const RATES = { pitch: 0.55, yaw: 0.45, roll: 0.9 }; // atmosferde dönüş hızları (rad/s)
const SUBSTEPS = 4;
const LEN = 26.4;         // boy (m) — Gezgin takılınca gerçek boy this.len'dir
const ADAPTER = 1.7;      // Gezgin bağlantı konisi boyu
const BOOSTER = 17.2 + ADAPTER; // ana itici (birinci kademe + kademe arası + bağlantı konisi) boyu
const SHIP_TAIL = 5.3;    // Gezgin'in kuyruk gövdesinin bittiği yer (yerel z); motor ağzı bunun arkasında, koninin içinde
const SPENT_LIFE = 40;    // uzayda kalan ayrılmış ana itici bu kadar saniye sonra kaybolur (atmosferde yere düşüp patlar)

const C_HULL = 0xe9e3d3, C_ACCENT = 0xdf6a2e, C_DARK = 0x3b3f46, C_BLACK = 0x26282c;

const PROBES = [
  { p: new THREE.Vector3(0, 0, -LEN), label: 'burun' },
  { p: new THREE.Vector3(0, 0, -13), label: 'gövde' },
  { p: new THREE.Vector3(0, 0, -6), label: 'gövde' },
  { p: new THREE.Vector3(3.0, 0, -1.4), label: 'kanatçık' },
  { p: new THREE.Vector3(-3.0, 0, -1.4), label: 'kanatçık' },
  { p: new THREE.Vector3(0, 3.0, -1.4), label: 'kanatçık' },
  { p: new THREE.Vector3(0, -3.0, -1.4), label: 'kanatçık' },
];

const _q = new THREE.Quaternion(), _a = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3();
const _f = new THREE.Vector3(), _t = new THREE.Vector3(), _m = new THREE.Matrix4(), _g = new THREE.Vector3();
const _qc = new THREE.Quaternion(), _up0 = new THREE.Vector3(), _up1 = new THREE.Vector3();

/** Z ekseni boyunca silindir/koni (ön ucu −Z). zc: merkez */
function tube(rFront, rBack, len, zc, seg = 12, open = false) {
  const g = new THREE.CylinderGeometry(rFront, rBack, len, seg, 1, open);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, zc);
  return g;
}

function buildRocket() {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.55, metalness: 0.15, side: THREE.DoubleSide });
  const parts = [];
  // Motor çanı (taban z = 0) ve motor bölmesi
  parts.push(colored(tube(0.7, 1.05, 1.0, -0.5, 12, true), C_DARK));
  parts.push(colored(tube(1.38, 1.45, 1.4, -1.7), C_DARK));
  // Birinci kademe
  parts.push(colored(tube(1.35, 1.35, 13.6, -9.2), C_HULL));
  parts.push(colored(tube(1.37, 1.37, 0.7, -4.2), C_BLACK));
  parts.push(colored(tube(1.37, 1.37, 0.5, -14.6), C_ACCENT));
  // Kademe arası ve Gezgin bağlantı konisi: gövde çapından Gezgin'in kuyruk çapına daralır,
  // Gezgin'in motor ağzı bunun içinde kalır (ayrılınca itici ile birlikte düşer)
  parts.push(colored(tube(1.35, 1.35, 1.2, -16.6), C_BLACK));
  parts.push(colored(tube(1.04, 1.37, ADAPTER, -17.2 - ADAPTER / 2, 12), C_HULL));
  parts.push(colored(tube(1.06, 1.1, 0.3, -17.2 - ADAPTER + 0.15, 12), C_ACCENT));
  parts.push(colored(tube(1.4, 1.4, 0.35, -17.25), C_ACCENT));
  // Bağlantı kelepçeleri (dört yanda)
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const g = new THREE.BoxGeometry(0.28, 0.22, ADAPTER + 0.5);
    g.translate(Math.cos(a) * 1.22, Math.sin(a) * 1.22, -17.2 - ADAPTER / 2);
    parts.push(colored(g, C_DARK));
  }
  // Dört kanatçık (tabanda)
  for (let i = 0; i < 4; i++) {
    const s = new THREE.Shape([[-1.0, 1.3], [-6.0, 1.3], [-2.6, 3.0], [-1.0, 3.0]].map(([z, y]) => new THREE.Vector2(z, y)));
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.18, bevelEnabled: false });
    g.rotateY(-Math.PI / 2); // şekil (z, y) → gövde (z, y)
    g.translate(0.09, 0, 0);
    g.rotateZ((i * Math.PI) / 2 + Math.PI / 4);
    parts.push(colored(g, i % 2 ? C_ACCENT : C_DARK));
  }
  // Yazı yerine küçük işaret şeritleri
  for (const z of [-7.5, -10.5]) parts.push(colored(tube(1.36, 1.36, 0.18, z), C_BLACK));
  const body = new THREE.Mesh(merge(parts), mat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);
  const main = makeEngineFlame(0.75);
  main.group.position.set(0, 0, 0);
  group.add(main.group);
  return { group, main };
}

export class Rocket {
  constructor(planet) {
    this.planet = planet;
    this.name = 'Ufuk-1 roketi';
    this.isShip = true;   // uzay aracı: jet sesi, sürtünme efekti, uzay HUD'u
    this.isRocket = true;
    this.parts = buildRocket();
    this.model = this.parts.group;
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.rate = new THREE.Vector3();
    this.throttle = 0;
    this.onGround = true;
    this.occupied = false;
    this.active = true;
    this.gearDown = true; // göstergeler için (roketin tekerleği yok)
    this.gearT = 1;
    this.stalled = false;
    this.onCrash = null;
    this.home = null;
    this.orbit = null;
    this.camDistance = 42;
    this.camHeight = 0;
    this.camMax = 400;
    this.heatSize = 10;
    this.boardText = 'E — Rokete bin';
    this.exitText = 'E — Roketten in';
    this.keysHelp = 'W gaz (basılı tut) · S gazı hızlı azalt · X motoru kes · ↑/↓ burnu eğ (↑: yörüngeye doğru yatır) · ' +
      'A/D sapma · ←/→ kendi ekseninde dön · Fare: etrafa bak, tekerlek: uzaklaş · Yörünge için ~200 m\'den sonra burnu yavaşça yatır · ' +
      'Uzayda sürtünme yok: dönüş ve itki bırakınca sürer · R dönüşü durdur';
    this.colliders = [{ position: new THREE.Vector3(), radius: 0, disabled: false }];
    this._t = 0;
    this.space = new SpaceState();
    this.onAtmosphere = null;
    this.len = LEN;
    this.payload = null;  // üstte taşınan Gezgin (kademe ayırınca ayrı araç olur)
    this.docked = false;
    this.spent = false;   // ayrılmış, sürücüsüz düşen ana itici
    this.spentT = 0;
    this.onGone = null;   // ayrılan ana itici kayboldu
  }

  /** Gezgin'i ana iticinin üstüne bağlar (burnu yukarıda, karnı roketin eğilme yönüne bakar: eksenler aynı). */
  attachPayload(ship) {
    this.payload = ship;
    ship.gearDown = false; ship.gearT = 0; ship._animate(0); // iniş takımları kapalı
    ship.model.position.set(0, 0, 0); ship.model.quaternion.identity(); ship.model.updateMatrixWorld(true);
    const box = new THREE.Box3(), b = new THREE.Box3();
    ship.model.traverse((o) => { if (o.isMesh && o.castShadow) box.union(b.setFromObject(o)); }); // alevler hariç gövde
    // Gezgin'in gövde ekseni (x = y = 0) roketin ekseniyle aynı; kuyruğu koninin ucuna oturur
    this._payOff = new THREE.Vector3(0, 0, -BOOSTER - SHIP_TAIL);
    this.len = this._lenFull = BOOSTER + SHIP_TAIL - box.min.z;
    this.keysHelp = 'F kademe ayır: ana itici düşer, Gezgin\'le devam edilir · ' + this.keysHelp;
    this._dock();
  }

  _dock() {
    const s = this.payload;
    if (!s) return;
    this.docked = true;
    this.spent = false;
    s.occupied = false;
    s.active = false;
    s.velocity.set(0, 0, 0); s.rate.set(0, 0, 0);
    s.throttle = 0; s.hoverA = 0; s.onGround = false;
    s.gearDown = false; s.gearT = 0; s._animate(0);
    s.space.reset();
    s.orbit = null;
  }

  /** Kademe ayırma: Gezgin aynı hız ve duruşla serbest kalır, ana itici sürücüsüz düşer. Yerde olmaz. */
  separate() {
    if (!this.docked || !this.payload || this.onGround) return false;
    const s = this.payload;
    this._sync();
    this.docked = false;
    this.spent = true;
    this.spentT = 0;
    const f = this.forward;
    s.velocity.copy(this.velocity).addScaledVector(f, 3); // ayırma yayları: Gezgin öne, itici geriye
    this.velocity.addScaledVector(f, -2);
    s.quat.copy(this.quat);
    s.rate.copy(this.rate);
    s.throttle = this.throttle;
    s.onGround = false;
    s.space.inSpace = this.space.inSpace;
    s.space.capture = this.space.capture;
    s.space.spin.copy(this.space.spin);
    s.orbit = this.orbit;
    s.reentry = this.reentry;
    this.throttle = 0;
    this.len = BOOSTER;
    this.rate.set(0.12, 0, 0.35); // boş itici yavaşça takla atar
    this.space.spin.copy(this.rate);
    return true;
  }

  get up() { return _u.copy(this.position).normalize(); }
  get forward() { return new THREE.Vector3(0, 0, -1).applyQuaternion(this.quat); }
  get speed() { return this.velocity.length(); }
  get altitude() { return this.position.length() - this.planet.seaLevel; }
  get spaceAcc() { return MAIN_ACC; }
  get spaceThrottleRate() { return 1.6; }
  _groundR(d) { return Math.max(this.planet.surfaceRadius(d.x, d.y, d.z), this.planet.seaLevel); }
  get heightAboveGround() {
    const d = _t.copy(this.position).normalize();
    return this.position.length() - this._groundR(d);
  }
  get camPitch() { return 0.15 + 0.9 * spaceFactor(this.altitude); }
  get freeCam() { return this.space.inSpace; }
  get inSpace() { return this.space.inSpace; }
  get capture() { return this.space.capture; }
  get soundThrottle() { return this.throttle; }

  /** Kamera için ileri yön: dik dururken eğilme yönü (yatay), yatınca burun. Kamera hep roketin "arkasında" kalır. */
  camForward() {
    const U = this.up, nose = this.forward;
    const tilt = _a.set(0, -1, 0).applyQuaternion(this.quat); // eğilme yönü
    const h1 = nose.clone().addScaledVector(U, -nose.dot(U));
    const h2 = tilt.addScaledVector(U, -tilt.dot(U));
    const f = h1.addScaledVector(h2, 0.35);
    if (this.inSpace && f.lengthSq() < 0.01) return nose;
    return f.lengthSq() > 1e-6 ? f.normalize() : nose;
  }
  camUpVec() { return this.up.clone(); }
  /** Kamera roketin ortasının etrafında döner */
  camPivot() { return this.position.clone().addScaledVector(this.forward, this.len * 0.45); }
  heatCenter() { return this.position.clone().addScaledVector(this.forward, this.len * 0.5); }

  canBoard(p) { return !this.occupied && this.position.distanceTo(p) < 5.5; }
  canExit() { return this.onGround && this.speed < 1.5; }
  exitPoint() { return new THREE.Vector3(0, 4.5, -0.5).applyQuaternion(this.quat).add(this.position); }
  toggleGear() { return true; } // tekerlek yok
  toggleMode() { this.throttle = 0; return true; }

  /** spot: { d, heading }: burun yukarı, eğilme yönü heading */
  park(spot = this.home) {
    const d = spot.d.clone().normalize();
    this.position.copy(d).multiplyScalar(this._groundR(d));
    this.velocity.set(0, 0, 0);
    this.rate.set(0, 0, 0);
    this.throttle = 0;
    this.onGround = true;
    this._upright(d, spot.heading, this.quat);
    this.orbit = null;
    this.space.reset();
    if (this.payload) { this._dock(); this.len = this._lenFull; } // yeni roket: Gezgin yeniden üstte
    this._sync();
  }

  /** Dik duruş: burun = up, gövde −Y = heading (yatay) */
  _upright(up, heading, out) {
    _f.copy(heading).addScaledVector(up, -heading.dot(up));
    if (_f.lengthSq() < 1e-8) _f.set(1, 0, 0).addScaledVector(up, -up.x);
    _f.normalize();
    const Y = _f.clone().negate(), Z = up.clone().negate();
    const X = new THREE.Vector3().crossVectors(Y, Z);
    _m.makeBasis(X, Y, Z);
    return out.setFromRotationMatrix(_m);
  }

  _crash(reason) {
    if (this.spent) { // ayrılmış ana itici yere düştü: patlar
      this._reset = true;
      this.spent = false;
      if (this.onGone) this.onGone(this.position.clone());
      return;
    }
    this.crashAt = this.position.clone(); // patlama kaza yerinde (park konumu sıfırlamadan önce)
    this.park();
    this._reset = true;
    if (this.onCrash) this.onCrash(reason);
  }

  update(dt, input) {
    dt = Math.min(dt, 0.05);
    this._reset = false;
    this._t += dt;
    // Uzayda kalan boş itici bir süre sonra kaybolur; atmosferdeyse yere düşene kadar sürer
    if (this.spent && (this.spentT += dt) > SPENT_LIFE && this.space.inSpace) { this.spent = false; if (this.onGone) this.onGone(null); return; }
    const occ = this.occupied ? 1 : 0;
    const k = (c) => (occ && input.down(c) ? 1 : 0);
    // Gaz uçaklarla aynı: W basılı ~0.6 sn'de %100; bırakınca 10 sn'de, S ile 5 sn'de sıfır
    if (occ) {
      if (k('KeyW')) this.throttle = Math.min(1, this.throttle + 1.6 * dt);
      else this.throttle = Math.max(0, this.throttle - (k('KeyS') ? 0.2 : 0.1) * dt);
    } else this.throttle = 0;
    if (this.autoThrottle != null && this.space && this.space.inSpace) this.throttle = this.autoThrottle; // otopilot (düzlem eşleme)
    const pitchIn = k('ArrowDown') - k('ArrowUp');
    const rollIn = k('ArrowRight') - k('ArrowLeft');
    const yawIn = k('KeyD') - k('KeyA');
    const S = this.space, p = this.position, v = this.velocity;
    if (S.boundary(this, this.planet.seaLevel) === 'exit' && S.capture > 0) this.throttle = 0;
    if (S.capture > 0) S.capture = Math.max(0, S.capture - dt);

    if (S.inSpace) {
      S.rotate(this.quat, dt, pitchIn, yawIn, rollIn, k('KeyR'));
      if (S.capture > 0 && !pitchIn && !rollIn && !yawIn) S.alignPrograde(this.quat, p, v, dt);
      // C: burun yörünge çizgisi yönünde (ya da tersinde) kilitli; elle döndürünce kilit kalkar
      if (S.lock) { if (pitchIn || rollIn || yawIn) S.lock = null; else S.holdLock(this.quat, p, v, dt); }
      this.rate.copy(S.spin);
    } else {
      // Atmosfer: itki yönlendirme (gimbal) dönüş hızını belirler; bırakınca durur
      const goal = _a.set(pitchIn * RATES.pitch, -yawIn * RATES.yaw, -rollIn * RATES.roll);
      if (this.onGround) goal.set(0, 0, 0);
      this.rate.lerp(goal, 1 - Math.exp(-3 * dt));
      this.quat.multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), this.rate.x * dt));
      this.quat.multiply(_q.setFromAxisAngle(_v.set(0, 1, 0), this.rate.y * dt));
      this.quat.multiply(_q.setFromAxisAngle(_v.set(0, 0, 1), this.rate.z * dt));
      this.quat.normalize();
      S.spin.copy(this.rate);
    }

    const h = dt / SUBSTEPS;
    const upBefore = _up0.copy(p).normalize();
    for (let i = 0; i < SUBSTEPS; i++) {
      if (S.inSpace) {
        S.step(p, v, this.quat, h, this.throttle * MAIN_ACC);
      } else {
        gravity(p, _g);
        const f = _f.set(0, 0, -1).applyQuaternion(this.quat);
        const a = _a.copy(_g).addScaledVector(f, this.throttle * MAIN_ACC);
        const rho = airDensity(p.length() - this.planet.seaLevel);
        if (rho > 0) a.addScaledVector(v, -DRAG * rho * v.length());
        v.addScaledVector(a, h);
        p.addScaledVector(v, h);
        this._ground(h);
        if (this._reset) return;
      }
    }
    // Duruş yörüngeyle birlikte döner (gezegene göre aynı duruş)
    if (!this.onGround) this.quat.premultiply(_qc.setFromUnitVectors(upBefore, _up1.copy(p).normalize())).normalize();
    if (!this.onGround) this._checkHits();
    if (this._reset) return;
    this.orbit = this.onGround ? null : elements(p, v, this.planet.seaLevel, this.space);
    this.parts.main.update(this.throttle, dt);
    this._sync();
  }

  /** Tabanla yere temas: dik ve yavaşsa oturur, değilse kaza. */
  _ground(h) {
    const p = this.position, v = this.velocity;
    const U = _u.copy(p).normalize();
    const terrain = this.planet.surfaceRadius(U.x, U.y, U.z);
    const groundR = Math.max(terrain, this.planet.seaLevel);
    const low = p.length() - groundR;
    if (low < 0) {
      if (!this.onGround) {
        const impact = -v.dot(U);
        const hs = _t.copy(v).addScaledVector(U, -v.dot(U)).length();
        const tilt = this.forward.dot(U);
        if (terrain < this.planet.seaLevel - 0.3) return this._crash('suya düştü');
        if (tilt < 0.9) return this._crash('devrildi');
        if (impact > 8) return this._crash('çok sert indi');
        if (hs > 6) return this._crash('yere çok hızlı değdi');
        this.onGround = true;
      }
      p.copy(U).multiplyScalar(groundR);
      const vu = v.dot(U);
      if (vu < 0) v.addScaledVector(U, -vu);
      _t.copy(v).addScaledVector(U, -v.dot(U));
      v.addScaledVector(_t, -(1 - Math.exp(-8 * h)));
      // Yerde dik durur (eğilme yönü korunur)
      const tiltDir = _a.set(0, -1, 0).applyQuaternion(this.quat);
      this.quat.slerp(this._upright(U, tiltDir, _q), 1 - Math.exp(-6 * h));
    } else if (low > 0.05) {
      this.onGround = false;
    }
  }

  /** Gövde yere ya da bir engele çarptı mı */
  _checkHits() {
    const planet = this.planet;
    const d = new THREE.Vector3(), t = new THREE.Vector3();
    PROBES[0].p.z = -this.len; // burun: Gezgin takılıysa onun ucu
    for (const { p, label } of PROBES) {
      const w = p.clone().applyQuaternion(this.quat).add(this.position);
      const rr = w.length();
      d.copy(w).divideScalar(rr);
      const terrain = planet.surfaceRadius(d.x, d.y, d.z);
      if (rr < Math.max(terrain, planet.seaLevel)) return this._crash(terrain < planet.seaLevel ? `${label} suya çarptı` : `${label} yere çarptı`);
      if (rr - terrain > 40) continue;
      let hit = null;
      planet.forEachObstacleNear(w, (o) => {
        if (hit || o.disabled) return;
        t.subVectors(w, o.position);
        const dist = t.addScaledVector(d, -t.dot(d)).length();
        const hh = rr - o.position.length();
        if (o.top) { if (hh < o.top && dist < o.radius) hit = o.label || 'kayaya'; return; }
        const height = o.radius * 18;
        if (hh < 0 || hh > height) return;
        const reach = hh < 1.5 ? o.radius : o.radius * 4.5 * (1 - (hh - 1.5) / (height - 1.5)) + o.radius;
        if (dist < reach) hit = 'ağaca';
      });
      if (hit) return this._crash(`${label} ${hit} çarptı`);
    }
  }

  _sync() {
    this.model.position.copy(this.position);
    this.model.quaternion.copy(this.quat);
    const c = this.colliders[0];
    c.position.set(0, 0, -1).applyQuaternion(this.quat).add(this.position);
    c.radius = 1.7;
    c.disabled = this.occupied || !this.active;
    const s = this.payload;
    if (s && this.docked) { // taşınan Gezgin roketle birlikte
      s.position.copy(this._payOff).applyQuaternion(this.quat).add(this.position);
      s.quat.copy(this.quat);
      s.model.visible = this.active;
      s._sync();
    }
  }
}
