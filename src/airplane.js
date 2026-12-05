import * as THREE from 'three';
import { wind } from './wind.js';
import { smoothstep } from './noise.js';
import { airThrust, SpaceState, elements, spaceFactor, ATMO_TOP, ATMO_THIN } from './orbit.js';
const _wind = new THREE.Vector3();

// Uçuş: GTA 5 tarzı kolay (arcade) uçuş.
// - Uçak tuşa anında tepki verir ve burnunun gösterdiği yere gider.
// - Kumandalar bırakılınca kendiliğinden düz uçuşa döner; yatış dönüş yaptırır.
// - Yalnızca çok yavaşlarsa burun düşer ve alçalır. İniş bağışlayıcıdır.
// - Yön ve hız gezegenin "yukarı"sıyla birlikte taşınır: düz uçuş gezegenin etrafını dolaşır.
// Tuşlar (GTA 5 düzeni): W/S gaz, A/D dümen, ↑/↓ burun (↓ burun yukarı), ←/→ yatış, Boşluk fren.
// Gövde eksenleri: X sağ, Y yukarı, Z arka (burun -Z).

const VMAX = 62;              // tam gazda en yüksek hız (m/s) ≈ 223 km/s
const ACCEL = 4;              // tam gaz ivmesi (m/s²)
const DRAG_K = ACCEL / (VMAX * VMAX);
const V_FLY = 18;             // bunun altında uçak alçalmaya başlar (stall, ~65 km/sa)
const V_ROTATE = 27;          // yerde burun kaldırılıp kalkılabilen hız (~100 km/s)
const PITCH_RATE = 1.3, ROLL_RATE = 2.6, YAW_RATE = 0.45, TURN_RATE = 0.9; // rad/s
const STEER_RATE = 1.0, BRAKE = 10, ROLL_FRICTION = 0.5;
const GLIDE = 6;              // gaz sıfırken süzülme oranı (ileri / alçalma)
const IDLE_DRAG = 0.025;      // gaz kısıkken pervane freni (1/s)
const CLIMB_LOSS = 6;         // tırmanırken hız kaybı (m/s² · sin(eğim))
const GEAR_H = 1.6;           // yerdeyken gövde merkezinin yerden yüksekliği (yaklaşık)
// Kuyruk tekerlekli düzen (2. Dünya Savaşı avcı uçakları gibi)
const CG_SHIFT = 1.2;
const MAIN_Y = -1.75, MAIN_Z = -0.45, MAIN_X = 1.6;
const TAIL_Y = -0.55, TAIL_Z = 5.4;
const GROUND_PITCH = Math.atan2(TAIL_Y - MAIN_Y, TAIL_Z - MAIN_Z); // durarken burun ~12° yukarıda
/** Ana tekerlekler yerdeyken, burun açısı φ için gövde merkezinin yerden yüksekliği. */
const groundHeight = (phi) => -MAIN_Y * Math.cos(phi) + MAIN_Z * Math.sin(phi);

const Y = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _u2 = new THREE.Vector3();
const _m = new THREE.Matrix4();

export function buildPlane() {
  const g = new THREE.Group();
  const mat = (hex, extra = {}) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.55, flatShading: true, ...extra });
  const white = mat(0xd8d2c6), red = mat(0xb3362c), dark = mat(0x26282c), grey = mat(0x7c8288), metal = mat(0xa7adb3, { metalness: 0.4 });
  const flapC = mat(0xc9c3b7);
  const glass = mat(0x7fb6d4, { roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.72 });
  const skin = mat(0xcf9670), hair = mat(0x9a4824);
  const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, parent = g) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    o.scale.set(sx, sy, sz);
    o.castShadow = true;
    o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  const pivot = (x, y, z, parent = g) => {
    const p = new THREE.Group();
    p.position.set(x, y, z);
    parent.add(p);
    return p;
  };
  // Burun -Z yönünde. Gövde: burundan kuyruğa incelen profil (döndürülmüş eğri)
  const profile = [
    [0.3, -4.15], [0.56, -3.95], [0.66, -3.4], [0.69, -2.4], [0.68, -1.2], [0.62, 0.2],
    [0.5, 1.6], [0.37, 2.8], [0.25, 3.9], [0.1, 4.45], [0.0, 4.5],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  add(new THREE.LatheGeometry(profile, 14), white, 0, 0, 0, Math.PI / 2, 0, 0, 0.95, 1, 1.06);
  // Motor kaportası, pervane göbeği, egzozlar
  add(new THREE.CylinderGeometry(0.67, 0.6, 0.9, 14), red, 0, 0, -3.55, Math.PI / 2, 0, 0, 0.96, 1, 1.07);
  add(new THREE.ConeGeometry(0.26, 0.6, 12), red, 0, 0, -4.42, -Math.PI / 2);
  for (const sx of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.05, 0.06, 0.45, 6), dark, sx * 0.58, -0.32, -2.85, Math.PI / 2 - 0.3);
  }
  // Kokpit: cam, çerçeve, pilot (oyuncu içerideyken görünür)
  add(new THREE.SphereGeometry(0.5, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), glass, 0, 0.42, -1.05, 0, 0, 0, 0.9, 0.85, 2.0);
  add(new THREE.TorusGeometry(0.45, 0.035, 6, 16, Math.PI), grey, 0, 0.42, -1.75, 0, 0, 0, 1, 0.85, 1);
  add(new THREE.BoxGeometry(0.06, 0.04, 1.9), grey, 0, 0.85, -1.05);
  const pilot = pivot(0, 0.3, -0.85);
  add(new THREE.SphereGeometry(0.17, 10, 8), skin, 0, 0.32, 0, 0, 0, 0, 0.94, 1.1, 1, pilot);
  add(new THREE.SphereGeometry(0.18, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 0.36, 0.01, -0.3, 0, 0, 1, 1.05, 1.03, pilot);
  add(new THREE.SphereGeometry(0.15, 8, 6), hair, 0, 0.2, -0.08, 0, 0, 0, 0.9, 1, 0.7, pilot);
  // Anten ve kuyruk konisi detayı
  add(new THREE.CylinderGeometry(0.015, 0.025, 0.55, 5), dark, 0, 0.75, 1.3, -0.35);

  // Kanatlar: hafif yukarı açılı (dihedral); dış arka kısım kanatçık, iç arka kısım flap
  const ailerons = [], brakes = [];
  for (const sx of [-1, 1]) {
    const wing = pivot(sx * 0.5, -0.32, 0);
    wing.rotation.z = sx * 0.06;
    add(new THREE.BoxGeometry(5.3, 0.15, 1.35), white, sx * 2.65, 0, -1.08, 0, 0, 0, 1, 1, 1, wing);   // ana kanat
    add(new THREE.CylinderGeometry(0.075, 0.075, 5.3, 8), white, sx * 2.65, 0, -1.75, 0, 0, Math.PI / 2, 1, 1, 1, wing); // hücum kenarı
    add(new THREE.BoxGeometry(2.6, 0.1, 0.36), flapC, sx * 1.3, -0.01, -0.22, 0, 0, 0, 1, 1, 1, wing); // flap
    const sp = pivot(sx * 2.35, 0.08, -1.3, wing); // hava freni (kanat üstü spoyler): ön kenarından kalkar
    add(new THREE.BoxGeometry(1.5, 0.04, 0.42), flapC, 0, 0, 0.21, 0, 0, 0, 1, 1, 1, sp);
    brakes.push(sp);
    const hinge = pivot(sx * 3.95, 0, -0.4, wing); // kanatçık menteşesi
    add(new THREE.BoxGeometry(2.6, 0.09, 0.36), red, 0, 0, 0.18, 0, 0, 0, 1, 1, 1, hinge);
    ailerons.push(hinge);
    add(new THREE.BoxGeometry(0.5, 0.17, 1.4), red, sx * 5.4, 0, -1.05, 0, 0, 0, 1, 1, 1, wing);      // kanat ucu
    const light = mat(sx < 0 ? 0xff3b30 : 0x34c759, { emissive: sx < 0 ? 0xff2a1f : 0x22c24a, emissiveIntensity: 1.2 });
    add(new THREE.SphereGeometry(0.07, 8, 6), light, sx * 5.68, 0, -1.6, 0, 0, 0, 1, 1, 1, wing);
  }

  // Yatay kuyruk + irtifa dümenleri
  const elevators = [];
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(1.9, 0.09, 0.6), white, sx * 1.05, 0.08, 3.65);
    const hinge = pivot(sx * 1.05, 0.08, 3.95);
    add(new THREE.BoxGeometry(1.9, 0.07, 0.38), red, 0, 0, 0.19, 0, 0, 0, 1, 1, 1, hinge);
    elevators.push(hinge);
  }
  // Dikey kuyruk + yön dümeni
  const finGeo = new THREE.BoxGeometry(0.1, 1.45, 0.95, 1, 2, 1);
  const fp = finGeo.attributes.position;
  for (let i = 0; i < fp.count; i++) if (fp.getY(i) > 0) fp.setZ(i, fp.getZ(i) * 0.7 + 0.35); // geriye ok açısı
  finGeo.computeVertexNormals();
  add(finGeo, white, 0, 0.9, 3.55);
  const rudder = pivot(0, 0.9, 4.03);
  add(new THREE.BoxGeometry(0.08, 1.35, 0.4), red, 0, 0, 0.2, 0, 0, 0, 1, 1, 1, rudder);

  // İniş takımı: her ayak üstteki menteşeden katlanır (ana ayaklar içe, burun ayağı geriye)
  const legs = [];
  const wheels = [];
  const makeLeg = (x, z, axis, dir, pivotY, delay, contactY, wr = 0.3) => {
    const len = pivotY - (contactY + wr); // menteşeden tekerlek merkezine
    const p = pivot(x, pivotY, z);
    p.userData.final = true; // konumu zaten ağırlık merkezine göre
    add(new THREE.CylinderGeometry(0.05, 0.05, len, 6), metal, 0, -len / 2, 0, 0, 0, 0, 1, 1, 1, p);
    const wheel = pivot(0, -len, 0, p);
    wheel.scale.setScalar(wr / 0.3);
    add(new THREE.CylinderGeometry(0.3, 0.3, 0.18, 12), dark, 0, 0, 0, 0, 0, Math.PI / 2, 1, 1, 1, wheel);
    add(new THREE.CylinderGeometry(0.13, 0.13, 0.2, 8), grey, 0, 0, 0, 0, 0, Math.PI / 2, 1, 1, 1, wheel); // jant
    add(new THREE.BoxGeometry(0.06, 0.05, 0.3), grey, 0, 0.11, 0, 0, 0, 0, 1, 1, 1, wheel); // dönüşü gösteren çubuk
    wheels.push(wheel);
    legs.push({ pivot: p, axis, dir, delay });
  };
  // Modeli kaydır: ağırlık merkezi (0,0,0) kanadın ön kısmında kalsın
  for (const c of g.children) c.position.z += CG_SHIFT;
  // Önce ana ayaklar içe (kanadın altına) katlanır, ardından kuyruk tekerleği gövdeye çekilir
  makeLeg(-1.6, MAIN_Z, 'z', 1, -0.38, 0, MAIN_Y);          // sol ana ayak
  makeLeg(1.6, MAIN_Z, 'z', -1, -0.38, 0, MAIN_Y);          // sağ ana ayak
  makeLeg(0, TAIL_Z, 'x', -1, -0.2, 0.3, TAIL_Y, 0.15);     // kuyruk tekerleği (küçük)

  const prop = pivot(0, 0, -4.55 + CG_SHIFT); // kaydırmadan sonra oluşturulduğu için elle
  for (const a of [0, Math.PI]) {
    const blade = add(new THREE.BoxGeometry(0.2, 1.4, 0.05), dark, 0, 0.7, 0, 0, 0.25, 0, 1, 1, 1, prop);
    blade.position.applyAxisAngle(new THREE.Vector3(0, 0, 1), a);
    blade.rotation.z = a;
  }
  return { group: g, prop, legs, wheels, ailerons, elevators, rudder, brakes, pilot };
}

// Dünyaya çarpabilecek noktalar (uçağın yerel koordinatlarında). Tekerlekler zemin teması için ayrı ele alınır.
const PROBES = [
  [0, 0, -4.75, 'pervane'], [0, 1.35, -4.55, 'pervane'], [0, -1.35, -4.55, 'pervane'],
  [1.35, 0, -4.55, 'pervane'], [-1.35, 0, -4.55, 'pervane'],
  [5.75, 0, -1.05, 'kanat'], [-5.75, 0, -1.05, 'kanat'], [3, -0.15, -1.05, 'kanat'], [-3, -0.15, -1.05, 'kanat'],
  [0, -0.65, -2.5, 'gövde'], [0, -0.6, 0, 'gövde'], [0, -0.35, 2.5, 'gövde'], [0, 0.9, -1.0, 'kokpit'],
  [0, 0, 4.5, 'kuyruk'], [0, 1.65, 4.2, 'kuyruk'], [2, 0.08, 4.0, 'kuyruk'], [-2, 0.08, 4.0, 'kuyruk'],
].map(([x, y, z, label]) => ({ p: new THREE.Vector3(x, y, z + CG_SHIFT), label }));

// Oyuncunun içinden geçemeyeceği daireler (uçağın yerel koordinatlarında): gövde, kanatlar, kuyruk
const COLLIDERS = [
  ...[-4, -2.5, -1, 0.5, 2, 3.5].map((z) => [0, z, 0.75]),
  ...[1.7, 3.3, 4.9].flatMap((x) => [[x, -0.9, 0.85], [-x, -0.9, 0.85]]),
  [1.4, 3.6, 0.55], [-1.4, 3.6, 0.55],
];

/** Kartal: tek motorlu, kuyruk tekerlekli pervaneli uçak. Jetler aynı alanlarla kendi değerlerini verir (jets.js). */
export const KARTAL = {
  name: 'Kartal', build: buildPlane, camDistance: 16,
  VMAX, ACCEL, DRAG_K, V_FLY, V_ROTATE, PITCH_RATE, ROLL_RATE, YAW_RATE, TURN_RATE, STEER_RATE, BRAKE, ROLL_FRICTION,
  CLIMB_LOSS, GEAR_H, CG_SHIFT, MAIN_Y, MAIN_Z, MAIN_X, TAIL_Y, TAIL_Z, GROUND_PITCH, PROBES, COLLIDERS, groundHeight,
};

export class Airplane {
  constructor(planet, runway, cfg = KARTAL) {
    this.planet = planet;
    this.runway = runway;
    this.c = cfg;
    const parts = cfg.build();
    this.model = parts.group;
    this.prop = parts.prop;
    this.parts = parts;
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.heading = new THREE.Vector3(); // yerdeyken teğet burun yönü
    this.s = 0;                         // ileri hız (m/s)
    this.space = new SpaceState();      // uçaklar uzaya çıkamaz (yalnızca Gezgin); durum hep 'atmosfer'
    this.canOrbit = false;
    this.orbit = null;
    this.groundPitch = this.c.GROUND_PITCH;
    this.rotatePitch = 0;               // kalkışta kaldırılan burun açısı
    this.gPitch = 0; this.gRoll = 0;     // yerdeyken arazinin tekerleklere göre eğimi
    this.throttle = 0;
    this.onGround = true;
    this.occupied = false;
    this.stalled = false;
    this.gearDown = true;
    this.gearT = 1;
    this.ctrl = { pitch: 0, roll: 0, yaw: 0 };
    this.propSpeed = 0;
    this.wheelSpin = 0;
    this.wheelAngle = 0;
    this.onCrash = null;
    this.colliders = cfg.COLLIDERS.map(() => ({ position: new THREE.Vector3(), radius: 0, disabled: false }));
    this.name = cfg.name;
    this.active = true; // false: dünyadan kaldırıldı (hangardan yeniden çağrılabilir)
    this.boardText = 'E — Uçağa bin';
    this.exitText = 'E — Uçaktan in';
    this.camDistance = cfg.camDistance;
    this.keysHelp = 'W gaz (basılı tut) · S fren / hava freni · A/D dümen · ↑/↓ burun · ←/→ yatış · G tekerlek · Fare: etrafa bak';
    // X: jetlerde motoru kes (gaz hemen sıfır)
    if (cfg.jet) this.toggleMode = () => { this.throttle = 0; return true; };
    if (cfg.jet) this.keysHelp = this.keysHelp.replace('G tekerlek', 'G tekerlek · X motoru kes · Shift füze');
    this.keysHelp += ` · ${ATMO_THIN} m üstünde hava incelir: motor ve kanatlar güç kaybeder, uçak uzaya çıkamaz`;
    this.park();
  }

  /** Pistin başı (doğma noktası tarafındaki uç), piste bakarak. */
  runwaySpot() {
    const rw = this.runway;
    const sd = rw.sd || 1; // kalkış ucu: doğma noktası tarafı
    return { d: rw.dirAt(rw.startS ?? rw.length / 2 - 16, 0), heading: rw.T.clone().multiplyScalar(-sd) };
  }

  /** Verilen yere (varsayılan: pistin başı) verilen yöne bakacak şekilde park et. */
  park(spot = this.runwaySpot()) {
    const rw = this.runway;
    const d = spot.d.clone();
    this.heading.copy(spot.heading).addScaledVector(d, -spot.heading.dot(d)).normalize();
    this.s = 0;
    if (this.space) this.space.reset();
    this.orbit = null;
    this.rotatePitch = 0;
    this.toT = null;
    this.groundPitch = this.c.GROUND_PITCH;
    this.gPitch = 0; this.gRoll = 0;
    this.position.copy(d).multiplyScalar(this.planet.radius + rw.H + 0.012 + this.c.groundHeight(this.c.GROUND_PITCH));
    this.velocity.set(0, 0, 0);
    this.throttle = 0;
    this.onGround = true;
    this.gearDown = true;
    this.gearT = 1;
    this._orientGround(d, this.c.GROUND_PITCH);
    this._sync();
  }

  get up() {
    return _u.copy(this.position).normalize();
  }
  get forward() {
    return new THREE.Vector3(0, 0, -1).applyQuaternion(this.quat);
  }
  get speed() {
    return this.velocity.length();
  }
  get inSpace() { return this.space.inSpace; }
  get capture() { return this.space.capture; }
  /** Uzayda kamera serbest ve yukarıdan bakar, daha uzağa çekilebilir */
  get freeCam() { return this.space.inSpace; }
  get camPitch() { return this.c.jet ? 0.2 + 0.85 * spaceFactor(this.altitude) : 0.2; }
  get camMax() { return this.space.inSpace ? 400 : 50; }
  get groundSpeed() {
    return this.onGround ? this.s : 0;
  }
  get altitude() {
    return this.position.length() - this.planet.seaLevel;
  }
  /** Zeminden yükseklik (tekerlek altı). */
  get heightAboveGround() {
    const d = _v.copy(this.position).normalize();
    const ground = Math.max(this.planet.surfaceRadius(d.x, d.y, d.z), this.planet.seaLevel);
    return this.position.length() - this.c.GEAR_H - ground;
  }

  canBoard(playerPos) {
    return !this.occupied && this.position.distanceTo(playerPos) < 9;
  }
  canExit() {
    return this.onGround && this.speed < 3;
  }
  exitPoint() {
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.quat);
    return this.position.clone().addScaledVector(right, -(this.c.EXIT_X || 3)).addScaledVector(this.forward, -2.5 - this.c.CG_SHIFT);
  }

  /** G: iniş takımını aç/kapat. Yerdeyken kapatılamaz. */
  toggleGear() {
    if (this.onGround) return false;
    this.gearDown = !this.gearDown;
    return true;
  }

  _crash(reason) {
    this.crashAt = this.position.clone(); // patlama kaza yerinde (park konumu sıfırlamadan önce)
    this.park();
    this._reset = true;
    if (this.onCrash) this.onCrash(reason);
  }

  _orientGround(up, phi) {
    _f.copy(this.heading).multiplyScalar(Math.cos(phi)).addScaledVector(up, Math.sin(phi));
    _r.crossVectors(_f, up).normalize();
    const pu = new THREE.Vector3().crossVectors(_r, _f);
    _m.makeBasis(_r, pu, _f.clone().negate());
    this.quat.setFromRotationMatrix(_m);
  }

  update(dt, input) {
    const k = (code) => (input.down(code) ? 1 : 0);
    if (this.occupied) {
      // W basılı: ~0.6 sn'de %100. W bırakılınca gaz yavaşça düşer: %100'den %0'a 10 sn.
      // S basılıyken daha hızlı düşer: %100'den %0'a 5 sn (S ayrıca yerde fren, havada hava freni).
      if (k('KeyW')) this.throttle = Math.min(1, this.throttle + 1.6 * dt);
      else this.throttle = Math.max(0, this.throttle - (k('KeyS') ? 0.2 : 0.1) * dt);
    } else {
      this.throttle = Math.max(0, this.throttle - dt);
    }
    if (this.autoThrottle != null && this.space && this.space.inSpace) this.throttle = this.autoThrottle; // otopilot (düzlem eşleme)
    const occ = this.occupied ? 1 : 0;
    const pitchIn = occ * (k('ArrowDown') - k('ArrowUp'));   // ↓ burun yukarı (GTA düzeni)
    const rollIn = occ * (k('ArrowRight') - k('ArrowLeft'));
    const yawIn = occ * (k('KeyD') - k('KeyA'));
    // S: yerde fren, havada hava freni (Boşluk da yerde fren)
    const brake = this.occupied ? Math.max(k('Space'), k('KeyS')) : 1;
    this.airBrake = this.occupied ? k('KeyS') : 0;

    this._reset = false;
    // Jetler: atmosferin (ATMO_TOP, 1500 m) üstünde Newton fiziğiyle uzay uçuşu
    if (this.canOrbit && !this.onGround) {
      const S = this.space;
      const ev = S.boundary(this, this.planet.seaLevel);
      if (ev === 'exit' && S.capture > 0) this.throttle = 0;
      if (ev === 'enter') this.s = Math.max(0, this.velocity.dot(this.forward)); // havada yeniden kanatla uçar
      if (S.capture > 0) S.capture = Math.max(0, S.capture - dt);
      if (S.inSpace) {
        this._updateSpace(dt, pitchIn, rollIn, yawIn, k('KeyR') * occ);
        this.orbit = elements(this.position, this.velocity, this.planet.seaLevel, this.space);
        this._animate(dt, pitchIn, rollIn, yawIn);
        this._sync();
        return;
      }
    }
    // Frenli tam gaz kalkışı: Boşluk basılıyken gaz %90+ ise motor ~2 sn'de dolar;
    // fren bırakılınca biriken güç uçağı ileri fırlatır (anlık hız + birkaç saniye ek itki)
    const hold = this.occupied && this.onGround && k('Space') && this.throttle > 0.9 && this.s < 3;
    if (hold) this.launchCharge = Math.min(1, (this.launchCharge || 0) + dt / 2);
    else if (this.launchCharge > 0) {
      if (this.onGround && this.occupied && this.throttle > 0.9) {
        this.s += 8 * this.launchCharge;           // anlık fırlama
        this.launchBoost = 2.5 * this.launchCharge; // ek itki süresi (sn)
        if (this.onLaunch) this.onLaunch(this.launchCharge);
      }
      this.launchCharge = 0;
    }
    if (this.launchBoost > 0) this.launchBoost = Math.max(0, this.launchBoost - dt);
    const oldUp = this.up.clone();
    if (this.onGround) this._updateGround(dt, pitchIn, yawIn, brake);
    else this._updateAir(dt, pitchIn, rollIn, yawIn);
    if (this._reset) return;

    // Gezegenin yukarısı değişti: yön ve hızı birlikte taşı
    _q.setFromUnitVectors(oldUp, this.up);
    this.quat.premultiply(_q);
    this.velocity.applyQuaternion(_q);
    this.heading.applyQuaternion(_q);

    this._checkCollisions();
    if (this._reset) return;
    this.orbit = this.canOrbit && !this.onGround ? elements(this.position, this.velocity, this.planet.seaLevel, this.space) : null;
    const propTarget = this.occupied ? 10 + 70 * this.throttle : 0;
    this.propSpeed += (propTarget - this.propSpeed) * Math.min(1, dt * (this.occupied ? 3 : 0.8));
    if (this.propSpeed < 0.05) this.propSpeed = 0;
    this.prop.rotation.z += dt * this.propSpeed;
    this._animate(dt, pitchIn, rollIn, yawIn);
    this._sync();
  }

  /** Uzay: sürtünme yok; dönüş eylemsizlikli, itki burun yönünde, yerçekimiyle yörünge. */
  _updateSpace(dt, pitchIn, rollIn, yawIn, stabilize) {
    const S = this.space;
    S.rotate(this.quat, dt, pitchIn, yawIn, rollIn, stabilize);
    if (S.capture > 0 && !pitchIn && !rollIn && !yawIn) S.alignPrograde(this.quat, this.position, this.velocity, dt);
    // C: burun yörünge çizgisi yönünde (ya da tersinde) kilitli; elle döndürünce kilit kalkar
    if (S.lock) { if (pitchIn || rollIn || yawIn) S.lock = null; else S.holdLock(this.quat, this.position, this.velocity, dt); }
    const n = 4, h = dt / n;
    const up0 = this.up.clone();
    for (let i = 0; i < n; i++) S.step(this.position, this.velocity, this.quat, h, this.throttle * this.c.ACCEL);
    // Gövde yönü yörüngeyle birlikte döner (gezegene göre aynı duruş); hız Newton'a göre kalır
    this.quat.premultiply(_q.setFromUnitVectors(up0, this.up)).normalize();
    this.s = this.velocity.dot(this.forward);
    this.stalled = false;
  }

  _updateGround(dt, pitchIn, yawIn, brake) {
    const up = this.up.clone();
    let s = this.s;
    const boost = this.launchBoost > 0 ? 1 + 1.5 * Math.min(1, this.launchBoost) : 1; // frenli kalkış ek itkisi
    s += (this.throttle * this.c.ACCEL * boost - this.c.DRAG_K * s * s - (s > 0 ? this.c.ROLL_FRICTION + brake * this.c.BRAKE : 0)) * dt;
    if (s < 0.05 && this.throttle < 0.02) s = 0;
    s = Math.max(0, s);
    this.s = s;
    // A/D: kuyruk tekerleği + dümen ile yönlendirme
    this.heading.applyAxisAngle(up, -yawIn * this.c.STEER_RATE * Math.min(1, 0.3 + s / 10) * dt);
    // Hızlandıkça kuyruk kendiliğinden kalkar; kalkış hızında ↓ ile burun kaldırılır
    const tailUp = Math.min(1, s / 15);
    if (s > this.c.V_ROTATE * 0.8) this.rotatePitch += pitchIn * (this.c.jet ? 0.32 : 0.6) * dt; // jetlerde burun yerde daha yavaş kalkar
    else this.rotatePitch -= 0.6 * dt;
    this.rotatePitch = Math.min(0.25, Math.max(0, this.rotatePitch));
    const phi = this.c.GROUND_PITCH * (1 - tailUp) + this.rotatePitch;

    this.position.addScaledVector(this.heading, s * dt);
    const d = this.position.clone().normalize();
    const terrain = this.planet.surfaceRadius(d.x, d.y, d.z);
    if (terrain < this.planet.seaLevel - 0.3) return this._crash('suya girdi');
    this.heading.addScaledVector(d, -this.heading.dot(d)).normalize();
    // Tekerleklere göre denge: iki ana tekerlek ve kuyruk tekerleğinin altındaki zemin yüksekliği
    const right = _r.crossVectors(this.heading, d).normalize();
    const base = _v.copy(d).multiplyScalar(terrain);
    const at = (x, z) => { // x: sağa, z: geriye (model ekseni)
      const q = _f.copy(base).addScaledVector(right, x).addScaledVector(this.heading, -z).normalize();
      return Math.max(this.planet.surfaceRadius(q.x, q.y, q.z), this.planet.seaLevel - 0.3);
    };
    const hL = at(-this.c.MAIN_X, this.c.MAIN_Z), hR = at(this.c.MAIN_X, this.c.MAIN_Z), hT = at(0, this.c.TAIL_Z);
    const hMain = (hL + hR) / 2;
    const pitchT = Math.atan((hMain - hT) / (this.c.TAIL_Z - this.c.MAIN_Z)); // kuyruk aşağıdaysa burun yukarı
    const rollT = Math.atan2(hR - hL, this.c.MAIN_X * 2);          // sağ tekerlek yüksekse sağ kanat yukarı
    // Süspansiyon: açılar hızlıca ama yumuşak izlenir (tümseklerde hafif yaylanma)
    const ks = Math.min(1, dt * 9);
    this.gPitch += (pitchT - this.gPitch) * ks;
    this.gRoll += (rollT - this.gRoll) * ks;
    // Eğimde hız: yokuş yukarı yavaşlar, aşağı hızlanır (dururken kendi kendine kaymaz)
    if (s > 1) this.s = Math.max(0, this.s - 9.8 * Math.sin(this.gPitch) * 0.6 * dt);
    this.position.copy(d).multiplyScalar(hMain + this.c.groundHeight(phi) / Math.cos(this.gRoll));
    this._orientGround(d, phi + this.gPitch);
    this.quat.multiply(_q.setFromAxisAngle(_u2.set(0, 0, 1), this.gRoll));

    if (s > this.c.V_ROTATE && this.rotatePitch > 0.05) {
      // Kalkış
      this.onGround = false;
      this.glideSink = 0;
      // Kalkış geçişi: uçuş yolu burnu hemen değil, giderek izler (ilk anda burun kalkar, uçak yavaşça yükselir)
      this.toT = 0;
      this.pathDir = (this.pathDir || new THREE.Vector3()).copy(this.heading).addScaledVector(d, this.c.jet ? 0.02 : 0.05).normalize();
      this.velocity.copy(this.pathDir).multiplyScalar(s);
    } else {
      this.velocity.copy(this.heading).multiplyScalar(s);
    }
  }

  _updateAir(dt, pitchIn, rollIn, yawIn) {
    const up = this.up.clone();
    const f = this.forward;
    const pitchAngle = Math.asin(Math.max(-1, Math.min(1, f.dot(up))));
    let s = this.s;
    // Tekerlekler açıkken sürtünme %38 fazla: hız sürtünmenin kareköküyle ters orantılı, yani seyir hızı
    // tekerlek kapalıya göre %15 düşük (1 / 0.85² ≈ 1.384). S: hava freni.
    const drag = this.c.DRAG_K * 0.85 * (1 + 0.384 * this.gearT) * (1 + 1.5 * (this.airBrake || 0));
    // Gaz kısılınca pervane / motor da frenler (rölanti sürtünmesi)
    // Yükseldikçe hava incelir: motorlar (pervane de jet de havayla çalışır) güç kaybeder, atmosfer sonunda sıfır
    const thin = spaceFactor(this.altitude); // 0: normal hava, 1: atmosferin sonu
    const thrustA = this.throttle * this.c.ACCEL * airThrust(this.altitude);
    const dragA = drag * s * s + IDLE_DRAG * (1 - this.throttle) * s;
    // İnce havada tırmanış daha pahalı (kanat taşımaz): hız kaybı tam yerçekimine yaklaşır
    const climbLoss = this.c.CLIMB_LOSS + (9.8 - this.c.CLIMB_LOSS) * thin;
    s += (thrustA - dragA - climbLoss * Math.sin(pitchAngle)) * dt;
    s = Math.max(0, s);
    // Güç yetmezliği: itki sürtünmeyi karşılamıyorsa uçak süzülerek alçalır (gaz sıfırken ~GLIDE:1).
    // Seyir gazında itki = sürtünme olduğundan düz uçuşu etkilemez.
    const power = dragA > 0.01 ? Math.min(1, thrustA / dragA) : 1;
    const glideGoal = (s / (this.c.GLIDE || GLIDE)) * (1 - power);
    this.glideSink = (this.glideSink || 0) + (glideGoal - (this.glideSink || 0)) * Math.min(1, dt * 1.5);
    this.s = s;
    const eff = Math.min(1, Math.max(0.3, s / 25)); // yavaşken kumanda zayıflar

    // Kumandalar: doğrudan dönüş hızları (gövde eksenlerinde)
    // Kalkıştan sonraki ilk saniyelerde burun daha yumuşak döner (yerdeki burun kaldırma hızından uçuştakine geçiş)
    const toK = this.toT == null ? 1 : this.c.jet ? smoothstep(0, 5, this.toT) : smoothstep(0, 3, this.toT);
    this.quat.multiply(_q.setFromAxisAngle(_r.set(1, 0, 0), pitchIn * this.c.PITCH_RATE * eff * ((this.c.jet ? 0.18 : 0.4) + (this.c.jet ? 0.82 : 0.6) * toK) * dt));
    this.quat.multiply(_q.setFromAxisAngle(_r.set(0, 0, 1), -rollIn * this.c.ROLL_RATE * eff * dt));
    this.quat.multiply(_q.setFromAxisAngle(_r.set(0, 1, 0), -yawIn * this.c.YAW_RATE * eff * dt));
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.quat);
    const bank = right.dot(up); // sağ kanat aşağıdaysa negatif
    // Kendiliğinden düzelme. Jetler (uçuş bilgisayarı) hız yeterliyse bırakılan duruşu korur;
    // hız tutunma hızına (V_FLY) yaklaştıkça düzelme kademeli geri gelir, altında burun düşer.
    const lvl = this.c.jet ? Math.min(1, Math.max(0, (1.6 * this.c.V_FLY - s) / (0.6 * this.c.V_FLY))) : 1;
    if (!rollIn) this.quat.multiply(_q.setFromAxisAngle(_r.set(0, 0, 1), -bank * 1.6 * Math.max(lvl, 0.45) * dt)); // yan yatma hep yavaşça düzelir
    if (!pitchIn) this.quat.multiply(_q.setFromAxisAngle(_r.set(1, 0, 0), -pitchAngle * 0.6 * lvl * dt));
    // Yatış -> dönüş
    this.quat.premultiply(_q.setFromAxisAngle(up, bank * this.c.TURN_RATE * eff * dt));
    // Çok yavaşsa burun düşer ve alçalır
    let sink = this.glideSink;
    this.stalled = s < this.c.V_FLY;
    if (s < this.c.V_FLY) {
      const k2 = 1 - s / this.c.V_FLY;
      sink = k2 * 9;
      this.quat.multiply(_q.setFromAxisAngle(_r.set(1, 0, 0), -k2 * 0.6 * dt));
    }
    this.quat.normalize();
    // Piste oturma (GTA gibi): tekerlek açık, gaz düşük ve yere yakınken uçak yavaşça yere iner
    if (this.gearT > 0.9 && this.throttle < 0.3 && this.heightAboveGround < 5) sink += 1.6;
    // İnce hava: kanatlar uçağı taşıyamaz, uçak çöker (atmosferin sonunu geçemez)
    sink += thin * 14 + Math.max(0, this.altitude - ATMO_TOP) * 0.5;

    const nf = this.forward;
    let path = nf;
    if (this.toT != null) { // kalkış geçişi: uçuş yolu burnu gecikmeyle izler (gecikme 4 sn'de kaybolur)
      this.toT += dt;
      const T = this.c.jet ? 6.5 : 4.5; // jetlerde geçiş daha uzun ve yumuşak
      if (this.toT > T) this.toT = null;
      else {
        const k = (this.c.jet ? 0.4 : 1.1) + 8 * smoothstep(0.5, T, this.toT);
        path = this.pathDir.lerp(nf, 1 - Math.exp(-k * dt)).normalize();
        if (this.c.jet) { // jet: tırmanma açısı kalkıştan sonra yavaşça açılır (önce pistten sığ ayrılır)
          const cap = Math.sin((3 + 27 * smoothstep(0, T, this.toT)) * Math.PI / 180);
          const sg = path.dot(up);
          if (sg > cap) path.addScaledVector(up, -sg).normalize().multiplyScalar(Math.sqrt(1 - cap * cap)).addScaledVector(up, cap);
        }
      }
    }
    this.velocity.copy(path).multiplyScalar(s).addScaledVector(up, -sink);
    this.position.addScaledVector(this.velocity, dt);
    this.position.addScaledVector(wind.at(up, _wind), dt * 0.6); // hafif rüzgâr uçağı yana sürükler

    // Yere / suya temas: bağışlayıcı iniş
    const d = this.position.clone().normalize();
    const terrain = this.planet.surfaceRadius(d.x, d.y, d.z);
    const ground = Math.max(terrain, this.planet.seaLevel);
    const phiNow = Math.asin(Math.max(-1, Math.min(1, nf.dot(d))));
    if (this.position.length() <= ground + this.c.groundHeight(Math.max(0, phiNow))) {
      const rgt = new THREE.Vector3(1, 0, 0).applyQuaternion(this.quat);
      if (terrain < this.planet.seaLevel - 0.3) return this._crash('suya düştü');
      if (this.gearT < 0.9) return this._crash('tekerlekler kapalıyken indi');
      if (-this.velocity.dot(d) > 12) return this._crash('çok sert iniş');
      if (Math.abs(rgt.dot(d)) > 0.6) return this._crash('kanat yere vurdu');
      if (phiNow < -0.35) return this._crash('burun üstü düştü');
      // Kalkıştan hemen sonra (ilk 1.5 sn) yere sürtünme iniş sayılmaz: tekerlekler yeniden piste değmesin (sekme)
      if (this.toT != null && this.toT < 1.5 && -this.velocity.dot(d) < 4) {
        this.position.copy(d).multiplyScalar(ground + this.c.groundHeight(Math.max(0, phiNow)) + 0.02);
        return;
      }
      // İniş
      this.toT = null;
      this.onGround = true;
      this.heading.copy(nf).addScaledVector(d, -nf.dot(d)).normalize();
      this.s = Math.max(0, this.velocity.dot(this.heading));
      this.rotatePitch = 0;
      const phi = this.c.GROUND_PITCH * (1 - Math.min(1, this.s / 15));
      this.position.copy(d).multiplyScalar(terrain + this.c.groundHeight(phi));
      this._orientGround(d, phi);
      this.stalled = false;
    }
  }

  /** Kumanda yüzeyleri, iniş takımı katlanması, pilot. */
  _animate(dt, pitchIn, rollIn, yawIn) {
    const P = this.parts;
    const k = 1 - Math.exp(-10 * dt);
    this.ctrl.pitch += (pitchIn - this.ctrl.pitch) * k;
    this.ctrl.roll += (rollIn - this.ctrl.roll) * k;
    this.ctrl.yaw += (yawIn - this.ctrl.yaw) * k;
    P.ailerons[0].rotation.x = this.ctrl.roll * 0.4;
    P.ailerons[1].rotation.x = -this.ctrl.roll * 0.4;
    for (const e of P.elevators) e.rotation.x = -this.ctrl.pitch * 0.45;
    for (const r of [].concat(P.rudder)) r.rotation.y = this.ctrl.yaw * 0.4; // jetlerde çift dikey kuyruk
    // Hava freni (S): paneller açılır
    this.brakeT = (this.brakeT || 0) + ((this.airBrake ? 1 : 0) - (this.brakeT || 0)) * (1 - Math.exp(-6 * dt));
    if (P.brakes) for (const b of P.brakes) b.rotation.x = -this.brakeT * 1.0;
    const goal = this.gearDown ? 1 : 0;
    const step = dt / 1.4;
    this.gearT = goal > this.gearT ? Math.min(goal, this.gearT + step) : Math.max(goal, this.gearT - step);
    const u = 1 - this.gearT;
    for (const leg of P.legs) {
      const kk = Math.min(1, Math.max(0, (u - leg.delay) / 0.7));
      leg.pivot.rotation[leg.axis] = kk * kk * (3 - 2 * kk) * (Math.PI / 2) * leg.dir;
      if (P.doors) leg.pivot.visible = kk < 0.97; // tamamen toplanınca gövdenin içinde (kapak kapalı)
    }
    // Takım kapakları: takım inerken önce açılır, takım toplanınca kapanır
    if (P.doors) for (const d of P.doors) {
      const open = Math.min(1, Math.max(0, this.gearT / 0.3)); // toplanırken son anda kapanır, inerken hemen açılır
      d.hinge.rotation.z = -d.e * open * open * (3 - 2 * open) * (Math.PI / 2) * 0.95; // açıkken aşağı sarkar
    }
    if (this.onGround) this.wheelSpin = this.s / 0.3;
    else this.wheelSpin *= Math.exp(-1.5 * dt);
    this.wheelAngle -= this.wheelSpin * dt;
    for (const w of P.wheels) w.rotation.x = this.wheelAngle;
    P.pilot.visible = this.occupied;
    if (P.updateFlames) P.updateFlames(this.occupied ? this.throttle : 0, dt); // jet egzoz alevi (gazla orantılı)
  }

  /**
   * Uçağın her parçası (pervane, kanatlar, gövde, kokpit, kuyruk) için: araziye/suya ya da
   * ağaç, kaya, maden gibi engellere değdi mi? Değdiyse kaza. Bulut, kar, çimen dahil değil.
   */
  _checkCollisions() {
    if (this.speed < 0.5 && !this.occupied) return;
    const planet = this.planet;
    const w = new THREE.Vector3(), d = new THREE.Vector3(), t = new THREE.Vector3();
    for (const probe of this.c.PROBES) {
      w.copy(probe.p).applyQuaternion(this.quat).add(this.position);
      const r = w.length();
      d.copy(w).divideScalar(r);
      // Zemin / su
      const terrain = planet.surfaceRadius(d.x, d.y, d.z);
      if (r < Math.max(terrain, planet.seaLevel)) {
        return this._crash(terrain < planet.seaLevel ? `${probe.label} suya çarptı` : `${probe.label} yere çarptı`);
      }
      // Ağaç / kaya / maden
      let hit = null;
      planet.forEachObstacleNear(w, (o) => {
        if (hit || o.disabled) return;
        t.subVectors(w, o.position);
        const dist = t.addScaledVector(d, -t.dot(d)).length();
        const h = r - o.position.length();
        if (o.top) {
          if (h < o.top && dist < o.radius) hit = o.label || 'kayaya';
          return;
        }
        // Ağaç: alt kısımda gövde, yukarıda daralan yaprak/dal konisi
        const height = o.radius * 18;
        if (h < 0 || h > height) return;
        const reach = h < 1.5 ? o.radius : o.radius * 4.5 * (1 - (h - 1.5) / (height - 1.5)) + o.radius;
        if (dist < reach) hit = 'ağaca';
      });
      if (hit) return this._crash(`${probe.label} ${hit} çarptı`);
    }
  }

  _sync() {
    this.model.position.copy(this.position);
    this.model.quaternion.copy(this.quat);
    // Çarpışma dairelerini uçakla birlikte taşı
    this.c.COLLIDERS.forEach(([x, z, r], i) => {
      const c = this.colliders[i];
      c.position.set(x, 0, z + this.c.CG_SHIFT).applyQuaternion(this.quat).add(this.position);
      c.radius = r;
      c.disabled = this.occupied || !this.active;
    });
  }
}

/**
 * Uçağı arkadan takip eden kamera.
 * - Fareyle bakış ufka göre sabit bir düzlemde: uçak yatsa da görüntü yalpalamaz, kamera hiç yana yatmaz.
 * - Konum her kare uçağa göre hesaplanır (geride kalıp kaymaz); yalnızca açılar yumuşatılır.
 * - Dönüşlerde kamera uçağın arkasına yumuşakça yönelir.
 * - Fare 2.5 sn hareketsiz kalırsa kamera arkaya döner.
 */
export class ChaseCamera {
  constructor(camera, planet) {
    this.camera = camera;
    this.planet = planet;
    this.fwd = new THREE.Vector3();     // yumuşatılmış burun yönü (3B: dalış/tırmanış dahil)
    this.camUp = new THREE.Vector3();   // yumuşatılmış kamera "yukarısı" (uçağın yatışını izler)
    this.lookYaw = 0;     // hedef açılar (fare)
    this.lookPitch = 0;
    this.yaw = 0;         // yumuşatılmış açılar
    this.pitch = 0;
    this.idle = 99;
    this.targetDistance = 16;
    this.distance = 16;
    this.fresh = true;
    this.shakeT = 0;      // sarsıntı: kalan süre
    this.shakeAmp = 0;
    this.shakeLen = 1;
  }

  /** Kamera sarsıntısı (ör. atmosferden çıkış): süre (s), şiddet (m) */
  shake(duration, amp) {
    this.shakeT = this.shakeLen = duration;
    this.shakeAmp = amp;
  }

  update(dt, plane, mouse) {
    const planetUp = plane.up.clone();
    const f = plane.camForward ? plane.camForward() : plane.forward; // roket: dik dururken yatay "arka"
    // Havadayken kamera uçağın kendi "yukarısını" izler: sağa/sola yatınca kamera da yatar.
    // Yerdeyken gezegenin yukarısı (taksi sırasında ufuk düz kalsın).
    const planeUp = plane.camUpVec ? plane.camUpVec() : new THREE.Vector3(0, 1, 0).applyQuaternion(plane.quat);
    const upGoal = plane.onGround ? planetUp : planeUp;

    if (this.fresh) {
      this.fwd.copy(f);
      this.camUp.copy(upGoal);
      this.lookYaw = this.yaw = this.lookPitch = this.pitch = 0;
      this.fresh = false;
    } else {
      // Burun yönü ve yatış yumuşakça izlenir (ani sarsıntı yok, ama gecikme de az)
      this.fwd.lerp(f, 1 - Math.exp(-5 * dt)).normalize();
      this.camUp.lerp(upGoal, 1 - Math.exp(-4 * dt));
      this.camUp.addScaledVector(this.fwd, -this.camUp.dot(this.fwd)); // burun yönüne dik kalsın
      if (this.camUp.lengthSq() < 1e-6) this.camUp.copy(planetUp);
      this.camUp.normalize();
    }
    const up = this.camUp;

    if (mouse && (mouse.dx || mouse.dy)) {
      // Yürürken kullanılan kamerayla aynı hassasiyet
      this.lookYaw -= mouse.dx * 0.0022;
      // Kamera aracın altına da geçebilir (toplam eğim ±85°); yerin altına inmez (aşağıda zemin sınırı)
      const base = plane.camPitch ?? 0.2;
      const lo = -1.48 - base, hi = 1.48 - base;
      this.lookPitch = Math.min(hi, Math.max(lo, this.lookPitch + mouse.dy * 0.0022));
      this.idle = 0;
    } else {
      this.idle += dt;
    }
    if (mouse && mouse.wheel) this.targetDistance = Math.min(plane.camMax || 50, Math.max(8, this.targetDistance + mouse.wheel * 2));
    if (this.idle > 2.5 && !plane.freeCam) { // yörüngede kamera bırakıldığı yerde kalır
      const k = 1 - Math.exp(-2.5 * dt);
      this.lookYaw -= Math.atan2(Math.sin(this.lookYaw), Math.cos(this.lookYaw)) * k;
      this.lookPitch -= this.lookPitch * k;
    }
    // Fare hareketi doğrudan uygulanır (yumuşatma "buzda kayma" gecikmesi yaratıyordu);
    // yumuşak geçiş yalnızca 2.5 sn sonra kameranın kendiliğinden arkaya dönüşünde var.
    this.yaw = this.lookYaw + (this.lookBack ? Math.PI : 0); // C: burnun önünden arkaya bakış
    this.pitch = this.lookPitch;
    this.distance += (this.targetDistance - this.distance) * (1 - Math.exp(-8 * dt));

    // Arkadan, hafif yukarıdan; fare açılarıyla uçağın etrafında
    // Kamera her yönde aynı noktanın (uçağın merkezinin biraz üstü) etrafında döner
    const pivot = plane.camPivot ? plane.camPivot() : plane.position.clone().addScaledVector(up, plane.camHeight || 1.2);
    // Burun aşağı dalarken kamera uçağın arkasında-üstünde kalır ve burnun baktığı yere bakar
    const back = this.fwd.clone().negate().applyAxisAngle(up, this.yaw);
    const side = new THREE.Vector3().crossVectors(up, back).normalize();
    back.applyAxisAngle(side, -Math.max(-1.48, Math.min(1.48, (plane.camPitch ?? 0.2) + this.pitch))); // uzayda kamera yukarıdan bakar (gezegen görünsün)
    const pos = pivot.clone().addScaledVector(back, this.distance);

    // zeminin altına girmesin
    const d = pos.clone().normalize();
    const ground = Math.max(this.planet.surfaceRadius(d.x, d.y, d.z), this.planet.seaLevel) + 1.5;
    if (pos.length() < ground) pos.copy(d).multiplyScalar(ground);

    const cam = this.camera;
    cam.position.copy(pos);
    cam.up.copy(up);
    if (this.shakeT > 0) {
      // Önce sertleşen, sonra sönen sarsıntı; kamera ve baktığı nokta birlikte titrer
      this.shakeT = Math.max(0, this.shakeT - dt);
      const k = this.shakeT / this.shakeLen;
      const a = this.shakeAmp * Math.sin(Math.PI * Math.sqrt(1 - k)) * (0.6 + 0.4 * k);
      const j = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(a * 2);
      cam.position.add(j);
      pivot.addScaledVector(j, 0.6);
      cam.up.addScaledVector(side, (Math.random() - 0.5) * a * 0.08).normalize();
    }
    cam.lookAt(pivot);
  }
}
