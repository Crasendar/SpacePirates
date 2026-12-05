import * as THREE from 'three';
import { wind } from './wind.js';
import { airThrust, ATMO_TOP } from './orbit.js';
const _wind = new THREE.Vector3();
import { colored, merge } from './geo-utils.js';

// V-22 Osprey benzeri tiltrotor: kanat uçlarındaki motorlar dikeyken helikopter gibi kalkar ve havada
// asılı kalır; motorlar öne döndüğünde uçak gibi hızlı uçar. Kontroller arkade (GTA benzeri):
//  Helikopter modu: W/S yüksel/alçal (bırakınca irtifayı korur), ↑/↓ burun (ileri/geri gider),
//                   ←/→ yatış (yana kayar ve döner), A/D yerinde dönüş.
//  Uçak modu:       W/S gaz, ↑/↓ burun, ←/→ yatış, A/D dümen. Yavaşlarsa irtifa kaybeder.
//  X: motor yönü (helikopter ⇄ uçak, ~4 sn). G: tekerlek. Yerde yalnızca helikopter modu.
// Model yerel ekseni: ileri = −z, yukarı = +y, sağ = +x; orijin tekerleklerin yere değdiği nokta.

const G = 9.81;
const ROTOR_R = 5.6;
const NAC_X = 7.1, NAC_Y = 3.55, NAC_Z = -0.6;   // motor dönme ekseni (kanat ucu)
const BODY_BOTTOM = 0.7;                          // tekerlekler kapalıyken en alt nokta
const TILT_TIME = 4;                              // motorların tam dönmesi (sn)

const C_BODY = 0xb9c0c4, C_BELLY = 0x9ea6ab, C_DARK = 0x50575c, C_BLADE = 0x3a3e42, C_GLASS = 0x26343d;

const _u = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _bu = new THREE.Vector3();
const _v = new THREE.Vector3(), _t = new THREE.Vector3(), _w = new THREE.Vector3();
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (x) => x * x * (3 - 2 * x);

/** Kesitlerden gövde: her kesit [z, yMerkez, yarıGenişlik, yarıYükseklik]; yuvarlatılmış sekizgen profil. */
function loft(sections, xOff = 0, belly = true) {
  const N = 10;
  const ring = ([z, yc, hw, hh]) => {
    const pts = [];
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2 + Math.PI / N;
      const c = Math.cos(a), s = Math.sin(a);
      pts.push([xOff + hw * Math.sign(c) * Math.abs(c) ** 0.7, yc + hh * Math.sign(s) * Math.abs(s) ** 0.7, z]);
    }
    return pts;
  };
  const rings = sections.map(ring);
  const pos = [], col = [];
  const cBody = new THREE.Color(C_BODY), cBelly = new THREE.Color(C_BELLY);
  const push = (p, yc) => { pos.push(...p); const c = belly && p[1] < yc - 0.25 ? cBelly : cBody; col.push(c.r, c.g, c.b); };
  for (let i = 0; i < rings.length - 1; i++) {
    const A = rings[i], B = rings[i + 1], yc = (sections[i][1] + sections[i + 1][1]) / 2;
    for (let k = 0; k < N; k++) {
      const a0 = A[k], a1 = A[(k + 1) % N], b0 = B[k], b1 = B[(k + 1) % N];
      for (const p of [a0, b1, b0, a0, a1, b1]) push(p, yc); // dışa bakan sıra (ters sıra gövdenin içini gösteriyordu)
    }
  }
  // Uç kapakları
  for (const [R, sec, flip] of [[rings[0], sections[0], true], [rings[rings.length - 1], sections[sections.length - 1], false]]) {
    const c = [xOff, sec[1], sec[0]];
    for (let k = 0; k < N; k++) {
      const p0 = R[k], p1 = R[(k + 1) % N];
      for (const p of flip ? [c, p1, p0] : [c, p0, p1]) push(p, sec[1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** (z, y) düzleminde çokgen, x boyunca kalınlık: dikey kuyruk gibi parçalar için. */
function finGeo(points, thickness, x) {
  const s = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thickness, bevelEnabled: false });
  g.rotateY(-Math.PI / 2); // şekil x → dünya z, kalınlık → −x
  g.translate(x + thickness / 2, 0, 0);
  return g;
}

function bladeGeo() {
  const g = new THREE.BoxGeometry(ROTOR_R - 0.4, 0.07, 0.6).toNonIndexed();
  g.translate((ROTOR_R - 0.4) / 2 + 0.4, 0, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), k = 1 - 0.45 * (x / ROTOR_R);
    p.setZ(i, p.getZ(i) * k + (x / ROTOR_R) * 0.08); // uca doğru incelir, hafif burulur
  }
  return g;
}

function buildOsprey() {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.65, metalness: 0.05 });
  const glassMat = new THREE.MeshStandardMaterial({ color: C_GLASS, flatShading: true, roughness: 0.15, metalness: 0.4 });
  const parts = [];
  // Gövde: küt burun, uzun kabin, yukarı kalkan kuyruk
  parts.push(loft([
    [-8.6, 1.55, 0.18, 0.16], [-8.1, 1.6, 0.75, 0.62], [-7.1, 1.75, 1.15, 0.95], [-5.8, 1.95, 1.32, 1.2],
    [-4.0, 2.0, 1.4, 1.3], [2.0, 2.0, 1.4, 1.3], [4.5, 2.25, 1.15, 1.05], [6.5, 2.6, 0.75, 0.65],
    [8.6, 2.85, 0.4, 0.35], [9.4, 2.9, 0.2, 0.2],
  ]));
  // Yan tekerlek yuvaları (sponson)
  for (const s of [-1, 1]) parts.push(loft([[-1.8, 0.95, 0.12, 0.12], [-1.2, 0.95, 0.5, 0.42], [2.8, 0.95, 0.5, 0.42], [3.6, 1.0, 0.15, 0.15]], s * 1.45));
  // Kanat ve kanat üstü kaporta
  const wing = new THREE.BoxGeometry(14.2, 0.38, 2.5);
  wing.translate(0, NAC_Y, NAC_Z);
  parts.push(colored(wing, C_BODY));
  const fair = new THREE.BoxGeometry(2.6, 0.55, 3.8);
  fair.translate(0, NAC_Y - 0.2, NAC_Z + 0.2);
  parts.push(colored(fair, C_BODY));
  // H kuyruk: yatay stabilize + iki dikey dümen
  const stab = new THREE.BoxGeometry(5.9, 0.2, 1.6);
  stab.translate(0, 2.95, 8.5);
  parts.push(colored(stab, C_BODY));
  for (const s of [-1, 1]) parts.push(colored(finGeo([[7.7, 1.5], [9.3, 1.5], [9.8, 4.7], [8.8, 4.7]], 0.2, s * 2.95), C_BODY));
  // Burun altı sensör, kuyruk ucu
  const pod = new THREE.SphereGeometry(0.28, 6, 4);
  pod.translate(0, 1.05, -7.7);
  parts.push(colored(pod, C_DARK));
  const body = new THREE.Mesh(merge(parts), mat);
  body.castShadow = body.receiveShadow = true;
  group.add(body);

  // Kokpit camları ve yan kapı (koyu)
  const glass = [];
  const ws = new THREE.BoxGeometry(1.9, 0.55, 1.1);
  ws.rotateX(-0.55);
  ws.translate(0, 2.45, -6.9);
  glass.push(colored(ws, C_GLASS));
  for (const s of [-1, 1]) {
    const w = new THREE.BoxGeometry(0.1, 0.5, 1.1);
    w.translate(s * 1.3, 2.4, -5.6);
    glass.push(colored(w, C_GLASS));
  }
  const door = new THREE.BoxGeometry(0.08, 1.5, 0.9);
  door.translate(1.41, 1.75, -3.6);
  glass.push(colored(door, 0x1f2428));
  group.add(new THREE.Mesh(merge(glass), glassMat));

  // Motorlar (kanat uçlarında, dönebilir) ve rotorlar
  const nacelles = [], rotors = [], discs = [];
  const nacGeo = merge([
    colored(new THREE.CylinderGeometry(0.72, 0.85, 5.0, 9).translate(0, 0.35, 0), C_BODY),
    colored(new THREE.CylinderGeometry(0.62, 0.62, 0.35, 9).translate(0, -2.3, 0), C_DARK),
    colored(new THREE.BoxGeometry(0.5, 1.6, 1.9).translate(0, -0.9, 0.25), C_BODY), // motor yanı kaporta
    colored(new THREE.ConeGeometry(0.55, 1.0, 9).translate(0, 3.35, 0), C_DARK),       // göbek
  ]);
  const blade = colored(bladeGeo(), C_BLADE);
  const bladeGeom = merge([0, 1, 2].map((i) => blade.clone().rotateY((i / 3) * Math.PI * 2)));
  const discMat = new THREE.MeshBasicMaterial({ color: 0x2a2e31, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(s * NAC_X, NAC_Y, NAC_Z);
    const nac = new THREE.Mesh(nacGeo, mat);
    nac.castShadow = true;
    pivot.add(nac);
    const rotor = new THREE.Mesh(bladeGeom, mat);
    rotor.position.y = 3.25;
    rotor.castShadow = true;
    pivot.add(rotor);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(ROTOR_R, 24).rotateX(-Math.PI / 2), discMat);
    disc.position.y = 3.25;
    pivot.add(disc);
    group.add(pivot);
    nacelles.push(pivot); rotors.push(rotor); discs.push(disc);
  }

  // İniş takımı: burun (çift teker) + iki yan yuva (çift teker). Katlanınca öne doğru yuvaya girer.
  const wheelGeo = colored(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 10).rotateZ(Math.PI / 2), 0x2b2b2b);
  const legGeo = colored(new THREE.CylinderGeometry(0.08, 0.08, 0.6, 6), 0x7d8488);
  const legs = [];
  for (const [x, y, z] of [[0, 1.0, -6.6], [-1.45, 0.95, 1.0], [1.45, 0.95, 1.0]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    const g = merge([legGeo.clone().translate(0, -0.3, 0), wheelGeo.clone().translate(-0.2, -y + 0.45, 0), wheelGeo.clone().translate(0.2, -y + 0.45, 0)]);
    pivot.add(new THREE.Mesh(g, mat));
    group.add(pivot);
    legs.push(pivot);
  }
  return { group, nacelles, rotors, discs, discMat, legs };
}

// Çarpışma noktaları (yerel): burun, kuyruk, kanat uçları. Motor altları ve rotor uçları motor açısına göre eklenir.
const PROBES = [
  { p: new THREE.Vector3(0, 1.6, -8.7), label: 'burun' },
  { p: new THREE.Vector3(-2.95, 4.7, 9.6), label: 'kuyruk' }, { p: new THREE.Vector3(2.95, 4.7, 9.6), label: 'kuyruk' },
  { p: new THREE.Vector3(-2.95, 1.6, 9.0), label: 'kuyruk' }, { p: new THREE.Vector3(2.95, 1.6, 9.0), label: 'kuyruk' },
  { p: new THREE.Vector3(0, 2.9, 9.5), label: 'kuyruk' },
];
// Oyuncunun içinden geçemeyeceği daireler (yerel x, z, yarıçap)
const COLLIDERS = [
  ...[-7.5, -6, -4.5, -3, -1.5, 0, 1.5, 3, 4.5, 6, 7.5].map((z) => [0, z, 1.45]),
  [-7.1, -0.6, 0.9], [7.1, -0.6, 0.9],
];

export class Osprey {
  constructor(planet) {
    this.planet = planet;
    this.name = 'V-22 Osprey';
    this.parts = buildOsprey();
    this.model = this.parts.group;
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.tilt = 0;        // 0 = motorlar dikey (helikopter), 1 = öne (uçak)
    this.tiltGoal = 0;
    this.rpm = 0;         // rotor devri 0..1
    this.power = 0;       // uçak modunda gaz
    this.throttle = 0;    // gösterge/ses için
    this.onGround = true;
    this.occupied = false;
    this.gearDown = true;
    this.gearT = 1;
    this.spin = 0;
    this.onCrash = null;
    this.camDistance = 30;
    this.camHeight = 2.8;
    this.boardText = 'E — Osprey\'e bin';
    this.exitText = 'E — Osprey\'den in';
    this.keysHelp = 'W/S yüksel/alçal (uçak modunda W gaz, S fren) · ↑/↓ burun · ←/→ yatış · A/D dön · X motorlar (helikopter ⇄ uçak) · G tekerlek · Fare: etrafa bak';
    this.colliders = COLLIDERS.map(() => ({ position: new THREE.Vector3(), radius: 0, disabled: false }));
    this.home = null;
  }

  get up() { return _u.copy(this.position).normalize(); }
  get forward() { return new THREE.Vector3(0, 0, -1).applyQuaternion(this.quat); }
  get speed() { return this.velocity.length(); }
  get altitude() { return this.position.length() - this.planet.seaLevel; }
  get heightAboveGround() {
    const d = _v.copy(this.position).normalize();
    return this.position.length() - Math.max(this.planet.surfaceRadius(d.x, d.y, d.z), this.planet.seaLevel);
  }
  get stalled() { return !this.onGround && this.tilt > 0.6 && this.velocity.dot(this.forward) < 36; }
  get modeText() {
    if (this.tilt < 0.03) return 'Helikopter';
    if (this.tilt > 0.97) return 'Uçak';
    return `Geçiş %${Math.round(this.tilt * 100)}`;
  }

  canBoard(p) { return !this.occupied && this.position.distanceTo(p) < 7; }
  canExit() { return this.onGround && this.speed < 2; }
  exitPoint() {
    return new THREE.Vector3(2.6, 0.3, -3.6).applyQuaternion(this.quat).add(this.position);
  }
  toggleGear() {
    if (this.onGround) return false;
    this.gearDown = !this.gearDown;
    return true;
  }
  /** X: motorları çevir. Yerde motorlar öne dönemez (rotorlar yere çarpar). */
  toggleMode() {
    if (this.onGround) return false;
    this.tiltGoal = this.tiltGoal > 0.5 ? 0 : 1;
    if (this.tiltGoal === 1) this.power = Math.max(this.power, 0.7);
    return true;
  }

  /** spot: { d: yön, heading: burun yönü } */
  park(spot = this.home) {
    const d = spot.d.clone().normalize();
    const ground = this.planet.surfaceRadius(d.x, d.y, d.z);
    this.position.copy(d).multiplyScalar(ground);
    this.velocity.set(0, 0, 0);
    this.tilt = this.tiltGoal = 0;
    this.power = 0;
    if (!this.occupied) this.rpm = 0;
    this.onGround = true;
    this.gearDown = true;
    this.gearT = 1;
    this._orient(d, spot.heading);
    this._sync();
  }

  _orient(up, heading) {
    _f.copy(heading).addScaledVector(up, -heading.dot(up)).normalize();
    _r.crossVectors(_f, up).normalize();
    _m.makeBasis(_r, up, _t.copy(_f).negate());
    this.quat.setFromRotationMatrix(_m);
  }

  _crash(reason) {
    this.crashAt = this.position.clone(); // patlama kaza yerinde (park konumu sıfırlamadan önce)
    this.park();
    this._reset = true;
    if (this.onCrash) this.onCrash(reason);
  }

  update(dt, input) {
    dt = Math.min(dt, 0.05);
    const k = (c) => (input.down(c) ? 1 : 0);
    const occ = this.occupied ? 1 : 0;
    this._reset = false;
    // Rotor devri: binince yavaşça açılır, inince yavaşça durur
    this.rpm += ((occ ? 1 : 0) - this.rpm) * Math.min(1, dt * (occ ? 0.7 : 0.35));
    const lift = smooth(clamp((this.rpm - 0.55) / 0.4, 0, 1)) * airThrust(this.altitude); // ince havada rotorlar taşıyamaz
    this.tilt = clamp(this.tilt + clamp(this.tiltGoal - this.tilt, -dt / TILT_TIME, dt / TILT_TIME), 0, 1);
    const t = smooth(this.tilt);

    const liftIn = occ * (k('KeyW') - k('KeyS'));
    const pitchIn = occ * (k('ArrowDown') - k('ArrowUp')); // ↓ burun yukarı (Kartal ile aynı)
    const rollIn = occ * (k('ArrowRight') - k('ArrowLeft'));
    const yawIn = occ * (k('KeyD') - k('KeyA'));
    // Uçak modunda gaz Kartal gibi: W basılı ~0.6 sn'de %100; bırakınca %100'den %0'a 10 sn, S ile 5 sn
    if (t > 0.5 && occ) {
      if (k('KeyW')) this.power = Math.min(1, this.power + 1.6 * dt);
      else this.power = Math.max(0, this.power - (k('KeyS') ? 0.2 : 0.1) * dt);
    } else if (!occ) this.power = Math.max(0, this.power - dt);
    const airBrake = occ && t > 0.5 ? k('KeyS') : 0; // uçak modunda S: hava freni
    this.throttle = t > 0.5 ? this.power : this.rpm * (0.55 + 0.35 * liftIn);

    const U = this.up.clone();
    const f = _f.set(0, 0, -1).applyQuaternion(this.quat);
    const r = _r.set(1, 0, 0).applyQuaternion(this.quat);
    const bu = _bu.set(0, 1, 0).applyQuaternion(this.quat);
    const pitchUp = Math.asin(clamp(f.dot(U), -1, 1));
    const rollRight = -Math.asin(clamp(r.dot(U), -1, 1));

    // ---- Duruş (burun, yatış, dönüş) ----
    let pr, rr, yr;
    if (this.onGround) {
      pr = -pitchUp * 4; rr = -rollRight * 4; yr = yawIn * 0.6;
    } else {
      // Helikopter: girdi hedef açı verir, bırakınca kendiliğinden düzelir
      const hp = (pitchIn * 0.32 - pitchUp) * 2.5, hr = (rollIn * 0.38 - rollRight) * 2.5, hy = yawIn * 0.9 + rollRight * 0.6;
      // Uçak: girdi dönme hızı verir; yatış dönüşü uçağın kaldırma kuvvetiyle gelir
      const ap = pitchIn * 0.85, ar = rollIn * 1.5, ay = yawIn * 0.3;
      pr = hp + (ap - hp) * t; rr = hr + (ar - hr) * t; yr = hy + (ay - hy) * t;
    }
    this.quat.multiply(_q.setFromAxisAngle(X, pr * dt));
    this.quat.multiply(_q.setFromAxisAngle(Z, -rr * dt));
    this.quat.premultiply(_q.setFromAxisAngle(U, -yr * dt));
    this.quat.normalize();

    // ---- Kuvvetler ----
    f.set(0, 0, -1).applyQuaternion(this.quat);
    r.set(1, 0, 0).applyQuaternion(this.quat);
    bu.set(0, 1, 0).applyQuaternion(this.quat);
    const v = this.velocity;
    const vUp = v.dot(U);
    const vH = _v.copy(v).addScaledVector(U, -vUp);
    // Helikopter: gövde eğimi yatay ivme verir; dikey hız W/S hedefine çekilir (bırakınca asılı kalır)
    const fH = _t.copy(f).addScaledVector(U, -f.dot(U));
    if (fH.lengthSq() > 1e-6) fH.normalize();
    const rH = _w.copy(r).addScaledVector(U, -r.dot(U));
    if (rH.lengthSq() > 1e-6) rH.normalize();
    // W/S dikey hız hedefi; yere yaklaşırken alçalma kendiliğinden yumuşar (iniş yardımı)
    let vTarget = liftIn * 7;
    if (vTarget < 0 && !this.onGround) vTarget = Math.max(vTarget, -(1.5 + Math.max(0, this.heightAboveGround) * 0.5));
    const aHeli = new THREE.Vector3()
      .addScaledVector(fH, -pitchUp * G * 1.3 * lift)
      .addScaledVector(rH, rollRight * G * 1.3 * lift)
      .addScaledVector(U, (vTarget - vUp) * 2.2 * lift - G * (1 - lift))
      .addScaledVector(vH, -0.12);
    // Uçak: itki + sürtünme + yerçekimi + hızla artan kaldırma
    const sp = v.length();
    const fwdSpeed = Math.max(0, v.dot(f));
    const aPlane = new THREE.Vector3()
      .addScaledVector(f, this.power * 13 * lift)
      // Tekerlekler açıkken sürtünme %38 fazla -> seyir hızı %15 düşük (Kartal ile aynı); S hava freni
      .addScaledVector(v, -0.0016 * sp * (1 + 0.384 * this.gearT) * (1 + 1.5 * airBrake))
      .addScaledVector(U, -G)
      .addScaledVector(bu, G * Math.min(1.15, (fwdSpeed / 42) ** 2) * airThrust(this.altitude)); // ince havada kanat taşımaz
    v.addScaledVector(aHeli, (1 - t) * dt).addScaledVector(aPlane, t * dt);
    // Atmosferin sonu tavan: Osprey uzaya çıkamaz (üstüne savrulursa güçlü biçimde geri çekilir)
    const over = this.altitude - ATMO_TOP;
    if (over > 0) v.addScaledVector(U, -Math.min(60, over * 0.5) * dt - Math.max(0, vUp) * 2 * dt);
    // Uçak modunda hız yönü burna doğru döner (kanat etkisi)
    const sp2 = v.length();
    if (t > 0.01 && sp2 > 1) {
      const dir = _t.copy(v).divideScalar(sp2);
      dir.lerp(f, (1 - Math.exp(-1.6 * dt * Math.min(1, sp2 / 30))) * t).normalize();
      v.copy(dir).multiplyScalar(sp2);
    }

    const oldUp = U.clone();
    this.position.addScaledVector(v, dt);
    if (!this.onGround) this.position.addScaledVector(wind.at(oldUp, _wind), dt * 0.6); // hafif rüzgâr sürüklenmesi
    // Gezegenin yukarısı değişti: yön ve hızı birlikte taşı
    _q.setFromUnitVectors(oldUp, this.up);
    this.quat.premultiply(_q);
    v.applyQuaternion(_q);

    // ---- Yer ----
    const up = this.up.clone();
    const terrain = this.planet.surfaceRadius(up.x, up.y, up.z);
    const ground = Math.max(terrain, this.planet.seaLevel);
    const lowOff = BODY_BOTTOM * (1 - this.gearT);
    const low = this.position.length() + lowOff - ground;
    if (low <= 0) {
      if (!this.onGround) {
        const impact = -v.dot(up);
        if (terrain < this.planet.seaLevel - 0.3) return this._crash('suya düştü');
        if (this.tilt > 0.3) return this._crash('pervaneler yere çarptı');
        if (this.gearT < 0.9) return this._crash('tekerlekler kapalıyken indi');
        if (impact > 7) return this._crash('çok sert indi');
        if (Math.abs(pitchUp) > 0.4 || Math.abs(rollRight) > 0.4) return this._crash('yan yattı');
        this.onGround = true;
      }
      this.position.copy(up).multiplyScalar(ground - lowOff);
      const vu = v.dot(up);
      if (vu < 0) v.addScaledVector(up, -vu);
      const vh = _v.copy(v).addScaledVector(up, -v.dot(up));
      v.addScaledVector(vh, -(1 - Math.exp(-3 * dt))); // tekerlek sürtünmesi
    } else if (low > 0.05) {
      this.onGround = false;
    }

    this._checkCollisions();
    if (this._reset) return;
    this._animate(dt);
    this._sync();
  }

  _checkCollisions() {
    if (this.speed < 0.5 && !this.occupied) return;
    const planet = this.planet;
    const pts = PROBES.map((p) => ({ w: p.p.clone().applyQuaternion(this.quat).add(this.position), label: p.label }));
    // Motor altı ve rotor uçları (motor açısına göre)
    const a = -this.tilt * Math.PI / 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const local = (s, x, y, z) => new THREE.Vector3(s * NAC_X + x, NAC_Y + y * ca - z * sa, NAC_Z + y * sa + z * ca);
    for (const s of [-1, 1]) {
      pts.push({ w: local(s, 0, -2.4, 0).applyQuaternion(this.quat).add(this.position), label: 'motor' });
      for (let i = 0; i < 8; i++) {
        const b = (i / 8) * Math.PI * 2;
        pts.push({ w: local(s, Math.cos(b) * ROTOR_R, 3.25, Math.sin(b) * ROTOR_R).applyQuaternion(this.quat).add(this.position), label: 'pervane' });
      }
    }
    const d = new THREE.Vector3(), t = new THREE.Vector3();
    for (const { w, label } of pts) {
      const rr = w.length();
      d.copy(w).divideScalar(rr);
      const terrain = planet.surfaceRadius(d.x, d.y, d.z);
      if (rr < Math.max(terrain, planet.seaLevel)) return this._crash(terrain < planet.seaLevel ? `${label} suya çarptı` : `${label} yere çarptı`);
      let hit = null;
      planet.forEachObstacleNear(w, (o) => {
        if (hit || o.disabled) return;
        t.subVectors(w, o.position);
        const dist = t.addScaledVector(d, -t.dot(d)).length();
        const h = rr - o.position.length();
        if (o.top) {
          if (h < o.top && dist < o.radius) hit = o.label || 'kayaya';
          return;
        }
        const height = o.radius * 18;
        if (h < 0 || h > height) return;
        const reach = h < 1.5 ? o.radius : o.radius * 4.5 * (1 - (h - 1.5) / (height - 1.5)) + o.radius;
        if (dist < reach) hit = 'ağaca';
      });
      if (hit) return this._crash(`${label} ${hit} çarptı`);
    }
  }

  _animate(dt) {
    const P = this.parts;
    for (const n of P.nacelles) n.rotation.x = -this.tilt * Math.PI / 2;
    this.spin += this.rpm * 24 * dt;
    P.rotors[0].rotation.y = this.spin;
    P.rotors[1].rotation.y = -this.spin; // iki rotor ters yöne döner
    P.discMat.opacity = clamp((this.rpm - 0.5) * 0.5, 0, 0.22); // hızlı dönerken hafif disk
    const goal = this.gearDown ? 1 : 0;
    if (goal > this.gearT) this.gearT = Math.min(1, this.gearT + dt / 2);
    else if (goal < this.gearT) this.gearT = Math.max(0, this.gearT - dt / 2); // eşitse dokunma (titreme yok)
    for (const leg of P.legs) leg.rotation.x = -smooth(1 - this.gearT) * (Math.PI / 2);
  }

  _sync() {
    this.model.position.copy(this.position);
    this.model.quaternion.copy(this.quat);
    COLLIDERS.forEach(([x, z, r], i) => {
      const c = this.colliders[i];
      c.position.set(x, 0, z).applyQuaternion(this.quat).add(this.position);
      c.radius = r;
      c.disabled = this.occupied;
    });
  }
}
