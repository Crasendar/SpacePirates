import * as THREE from 'three';

// İstasyonun iç mekânı ve içinde yürüme. Her şey istasyonun yerel ekseninde (metre):
// +Y gezegenden dışarı (yapay yerçekimi −Y yönünde: ayaklar gezegene bakar), −Z gidiş yönü (kenetlenme kapısı).
// Dış gövde tek yüzlü (yalnız dışa bakan yüzler çizilir): içeriden bakınca görünmez, pencerelerden uzay
// ve gezegen görünür. İç duvarlar kutulardan kurulur (iki yandan da görünür), gövdenin içine sığar.
// Sanat dili (STYLE_GUIDE): krem duvar, turuncu şerit, arduvaz zemin, turkuaz ekranlar; doku yok.

const FLOOR = -3.2, CEIL = 3.4;          // zemin ve tavan yüksekliği
const HW = 4.6;                          // salonun yarı genişliği
const Z0 = -31, Z1 = 33;                 // salonun ön (kapı tarafı) ve arka duvarı
const TW = 1.3, TC = 1.6, TZ0 = -35.4;   // hava kilidi tüneli: yarı genişlik, tavan, kapak (gemi tarafı)
const T = 0.2;                           // duvar kalınlığı
const WIN_LO = -0.6, WIN_HI = 1.9;       // yan pencerelerin alt/üst kenarı
const SIDE_WINDOWS = [[-1, 8.5], [18, 30]];
const FLOOR_WIN = { x: 2, z0: 20, z1: 28 };
const BODY_R = 0.35;
const GRAVITY = 18, JUMP = 6, WALK = 4, RUN = 7;

const C = { hull: 0xe9e3d3, wing: 0xd4cdbb, accent: 0xdf6a2e, dark: 0x3b3f46, mid: 0x55585c, glass: 0x5fa8c8 };

export function buildInterior(parent) {
  const g = new THREE.Group();
  g.name = 'station-interior';
  parent.add(g);
  // İçeride güneş çoğunlukla gövdenin gölgesinde: hafif öz ışıkla temel aydınlık (pencereden giren güneş üstüne eklenir)
  const m = (color, e = 0.3, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.75, metalness: 0.1, emissive: color, emissiveIntensity: e, ...extra });
  const M = {
    wall: m(C.hull, 0.22), wall2: m(C.wing, 0.2), floor: m(C.dark, 0.18, { roughness: 0.6, metalness: 0.3 }), accent: m(C.accent, 0.25),
    mid: m(C.mid, 0.2), dark: m(C.dark, 0.15, { metalness: 0.35, roughness: 0.55 }), screen: m(C.glass, 0.8, { roughness: 0.2 }), lamp: new THREE.MeshStandardMaterial({ color: 0xfff4dc, emissive: 0xfff1d6, emissiveIntensity: 1.6, flatShading: true }),
    glass: new THREE.MeshStandardMaterial({ color: C.glass, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.6, depthWrite: false }),
    green: new THREE.MeshStandardMaterial({ color: 0x2c3a2a, emissive: 0x6dff8a, emissiveIntensity: 2, flatShading: true }),
    plant: m(0x6f9a4a, 0.25),
    alert: new THREE.MeshStandardMaterial({ color: 0x3a1a10, emissive: 0xff6a2e, emissiveIntensity: 1.4, flatShading: true }),
  };
  const box = (x0, x1, y0, y1, z0, z1, mat, shadow = true) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat);
    o.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    o.receiveShadow = shadow; o.castShadow = false;
    g.add(o); return o;
  };
  const blocks = []; // yürürken içinden geçilmeyen eşyalar: [x0, x1, z0, z1, top]
  const solid = (x0, x1, y0, y1, z0, z1, mat) => { blocks.push([x0, x1, z0, z1, y1]); return box(x0, x1, y0, y1, z0, z1, mat); };

  // --- Salon: zemin (cam zemin penceresi boşluğuyla), tavan, ışık şeritleri
  const fw = FLOOR_WIN;
  box(-HW, HW, FLOOR - T, FLOOR, Z0, fw.z0, M.floor);
  box(-HW, -fw.x, FLOOR - T, FLOOR, fw.z0, fw.z1, M.floor);
  box(fw.x, HW, FLOOR - T, FLOOR, fw.z0, fw.z1, M.floor);
  box(-HW, HW, FLOOR - T, FLOOR, fw.z1, Z1, M.floor);
  box(-fw.x, fw.x, FLOOR - 0.12, FLOOR - 0.06, fw.z0, fw.z1, M.glass, false);         // cam (üstünde yürünür)
  for (const [x0, x1, z0, z1] of [[-fw.x - 0.15, -fw.x, fw.z0, fw.z1], [fw.x, fw.x + 0.15, fw.z0, fw.z1], [-fw.x, fw.x, fw.z0 - 0.15, fw.z0], [-fw.x, fw.x, fw.z1, fw.z1 + 0.15]])
    box(x0, x1, FLOOR, FLOOR + 0.04, z0, z1, M.accent);                                // turuncu çerçeve
  for (const sx of [-1, 1]) box(sx * HW - (sx > 0 ? 0.5 : -0.5) - 0.06, sx * HW - (sx > 0 ? 0.5 : -0.5) + 0.06, FLOOR, FLOOR + 0.03, Z0, Z1, M.accent); // zemin kenar şeritleri
  box(-HW, HW, CEIL, CEIL + T, Z0, Z1, M.wall2);
  for (let z = Z0 + 4; z < Z1 - 2; z += 5) box(-1.1, 1.1, CEIL - 0.08, CEIL, z - 0.5, z + 0.5, M.lamp, false);

  // --- Yan duvarlar: pencereli bölümlerde alt ve üst bant + çerçeve + cam
  for (const sx of [-1, 1]) {
    const x0 = sx > 0 ? HW : -HW - T, x1 = x0 + T;
    let z = Z0;
    for (const [w0, w1] of [...SIDE_WINDOWS, [Z1, Z1]]) {
      if (w0 > z) box(x0, x1, FLOOR, CEIL, z, w0, M.wall);
      if (w1 > w0) {
        box(x0, x1, FLOOR, WIN_LO, w0, w1, M.wall);
        box(x0, x1, WIN_HI, CEIL, w0, w1, M.wall);
        box(x0, x1, WIN_LO + 0.02, WIN_HI - 0.02, w0, w1, M.glass, false);
        for (let k = w0; k <= w1 + 1e-6; k += (w1 - w0) / 3) box(x0 - 0.05, x1 + 0.05, WIN_LO, WIN_HI, k - 0.08, k + 0.08, M.mid); // pencere dikmeleri
      }
      z = w1;
    }
    const xi = sx > 0 ? HW - 0.04 : -HW + 0.04;
    box(Math.min(xi, xi + sx * 0.04) - 0.02, Math.max(xi, xi + sx * 0.04), WIN_LO - 0.55, WIN_LO - 0.35, Z0, Z1, M.accent); // turuncu bel şeridi
  }

  // --- Ön duvar (hava kilidi kapısı) ve arka duvar
  box(-HW, -TW, FLOOR, CEIL, Z0 - T, Z0, M.wall);
  box(TW, HW, FLOOR, CEIL, Z0 - T, Z0, M.wall);
  box(-TW, TW, TC, CEIL, Z0 - T, Z0, M.wall);
  box(-TW - 0.25, -TW, FLOOR, TC + 0.25, Z0, Z0 + 0.12, M.accent);
  box(TW, TW + 0.25, FLOOR, TC + 0.25, Z0, Z0 + 0.12, M.accent);
  box(-TW, TW, TC, TC + 0.25, Z0, Z0 + 0.12, M.accent);
  box(-HW, HW, FLOOR, CEIL, Z1, Z1 + T, M.wall);
  box(-2.4, 2.4, -0.4, 1.9, Z1 - 0.06, Z1, M.screen, false);                            // arka duvarda büyük ekran
  box(-2.55, 2.55, -0.55, 2.05, Z1 - 0.03, Z1, M.dark);

  // --- Hava kilidi tüneli
  box(-TW, TW, FLOOR - T, FLOOR, TZ0, Z0, M.floor);
  box(-TW, TW, TC, TC + T, TZ0, Z0, M.wall2);
  for (const sx of [-1, 1]) box(sx > 0 ? TW : -TW - T, sx > 0 ? TW + T : -TW, FLOOR, TC, TZ0, Z0, M.wall);
  box(-TW, TW, FLOOR, TC, TZ0 - T, TZ0, M.dark);                                       // gemi kapağı
  const hatch = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.1, 6, 16), M.accent);
  hatch.position.set(0, (FLOOR + TC) / 2, TZ0 + 0.02); g.add(hatch);
  for (const sx of [-1, 1]) box(sx * 1.0 - 0.07, sx * 1.0 + 0.07, TC - 0.4, TC - 0.22, TZ0 + 0.02, TZ0 + 0.14, M.green, false);
  box(-0.6, 0.6, TC - 0.06, TC, (TZ0 + Z0) / 2 - 0.4, (TZ0 + Z0) / 2 + 0.4, M.lamp, false);

  // --- Ön modül: iki yanda kumanda masaları ve koltuklar
  for (const sx of [-1, 1]) {
    const xa = sx > 0 ? HW - 1.2 : -HW, xb = xa + 1.2;
    solid(xa, xb, FLOOR, FLOOR + 1.0, -28, -18, M.mid);
    const scr = box(xa + 0.15, xb - 0.15, FLOOR + 1.0, FLOOR + 1.06, -27.6, -18.4, M.screen, false);
    scr.rotation.z = sx * 0.25;
    box(sx > 0 ? HW - 0.08 : -HW, sx > 0 ? HW : -HW + 0.08, -0.2, 1.4, -27, -19, M.screen, false); // duvar ekranı
    for (const z of [-25, -21]) {
      const cx = sx * 2.6;
      box(cx - 0.35, cx + 0.35, FLOOR, FLOOR + 0.5, z - 0.35, z + 0.35, M.dark);
      box(cx - 0.32, cx + 0.32, FLOOR + 0.5, FLOOR + 0.62, z - 0.32, z + 0.32, M.accent);
      box(sx > 0 ? cx - 0.35 : cx + 0.23, sx > 0 ? cx - 0.23 : cx + 0.35, FLOOR + 0.62, FLOOR + 1.4, z - 0.32, z + 0.32, M.accent);
    }
  }

  // --- Yörünge topu bilgisayarı: salonun ortasında, ekranı hava kilidine (−Z) bakan kürsü
  const CZ = -15;
  solid(-0.8, 0.8, FLOOR, FLOOR + 1.05, CZ - 0.5, CZ + 0.5, M.dark);
  box(-0.85, 0.85, FLOOR + 0.25, FLOOR + 0.37, CZ - 0.55, CZ + 0.55, M.accent);
  const cScr = box(-0.7, 0.7, FLOOR + 1.05, FLOOR + 1.12, CZ - 0.45, CZ + 0.35, M.alert, false);
  cScr.rotation.x = 0.35;                                                                // ekran oyuncuya doğru eğik
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.03, 4, 16), M.alert);       // ekranın üstünde nişan halkası
  ring.position.set(0, FLOOR + 1.6, CZ); g.add(ring);
  const cross = box(-0.02, 0.02, FLOOR + 1.3, FLOOR + 1.9, CZ - 0.02, CZ + 0.02, M.alert, false);
  const cross2 = box(-0.3, 0.3, FLOOR + 1.58, FLOOR + 1.62, CZ - 0.02, CZ + 0.02, M.alert, false);
  void cross; void cross2;
  const computer = new THREE.Vector3(0, FLOOR, CZ);

  // --- Orta modül: masa ve tabureler, duvar ekranları
  const table = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.12, 8), M.wall2);
  table.position.set(0, FLOOR + 0.95, -6); table.receiveShadow = true; g.add(table);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, 0.9, 6), M.dark);
  leg.position.set(0, FLOOR + 0.45, -6); g.add(leg);
  blocks.push([-1.25, 1.25, -7.25, -4.75, FLOOR + 1.0]);
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + Math.PI / 4;
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.55, 6), M.accent);
    s.position.set(Math.cos(a) * 1.9, FLOOR + 0.28, -6 + Math.sin(a) * 1.9); g.add(s);
  }
  for (const sx of [-1, 1]) box(sx > 0 ? HW - 0.08 : -HW, sx > 0 ? HW : -HW + 0.08, -0.1, 1.5, -9.5, -3, M.screen, false);

  // --- Arka modül: sandıklar ve bitki saksıları
  for (const sx of [-1, 1]) {
    const xa = sx > 0 ? HW - 1.6 : -HW, xb = xa + 1.6;
    solid(xa, xb, FLOOR, FLOOR + 1.2, Z1 - 2.6, Z1, M.wall2);
    box(xa - 0.02, xb + 0.02, FLOOR + 0.5, FLOOR + 0.7, Z1 - 2.62, Z1, M.accent);
    solid(xa + 0.2, xb - 0.2, FLOOR + 1.2, FLOOR + 2.1, Z1 - 2.2, Z1, M.wall);
    const px = sx * (HW - 0.7);
    for (const z of [12, 15.5]) {
      solid(px - 0.45, px + 0.45, FLOOR, FLOOR + 0.6, z - 0.45, z + 0.45, M.dark);
      const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 0), M.plant);
      bush.position.set(px, FLOOR + 1.05, z); bush.scale.y = 1.3; g.add(bush);
    }
  }

  return {
    group: g,
    blocks,
    spawn: new THREE.Vector3(0, FLOOR, TZ0 + 1.2),
    computer,
    ring,
    atComputer: (p) => Math.hypot(p.x - computer.x, p.z - computer.z) < 2.1,
    atAirlock: (p) => p.z < Z0 + 1.2 && Math.abs(p.x) < TW + 0.5,
    // Yürüyüş kuralları (StationWalk bunları kullanır; ay üssü kendi kurallarını verir)
    floor: FLOOR, gravity: GRAVITY, jump: JUMP,
    inside: (x, z, pad = 0) => inRegions(x, z, pad),
    ceilAt: (x, z) => (z < Z0 + 0.15 ? TC : CEIL),
    step: METAL,
  };
}

// Yürünebilir alanlar (gövde yarıçapı kadar içeriden): salon ve tünel
const REGIONS = [[-HW + BODY_R, HW - BODY_R, Z0 + BODY_R, Z1 - BODY_R], [-TW + BODY_R, TW - BODY_R, TZ0 + BODY_R, Z0 + 1]];
const inRegions = (x, z, pad = 0) => REGIONS.some(([x0, x1, z0, z1]) => x >= x0 + pad && x <= x1 - pad && z >= z0 + pad && z <= z1 - pad);

const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _cl = new THREE.Vector3(), _pv = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const dampAngle = (a, b, k, dt) => { let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return a + d * (1 - Math.exp(-k * dt)); };

/** İçeride yürüyen karakter: konum/hız istasyonun yerel ekseninde, kamera omuz arkasından */
export class StationWalk {
  constructor(station) {
    this.st = station;
    this.setPlace(station.model, station.interior);
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI; this.camYaw = Math.PI; this.pitch = 0.25; this.dist = 3.4;
    this.grounded = true;
    this.active = false;
  }

  /** Yürünecek yer: model (yerel eksen) + iç mekân kuralları (istasyon ya da ay üssü) */
  setPlace(model, interior, name = 'Ares Uydusu') { this.M = model; this.I = interior; this.placeName = name; }

  enter(player) {
    this.player = player;
    this.pos.copy(this.I.spawn); this.vel.set(0, 0, 0);
    this.yaw = Math.PI; this.camYaw = Math.PI; this.pitch = 0.25; // salona doğru (+Z) bak
    this._oldParent = player.model.parent;
    this.M.add(player.model);
    player.model.visible = true;
    player.velocity.set(0, 0, 0);
    player.swimming = false; player.jetFlying = false; player.crouching = false; player.crouch = 0;
    this.active = true;
    this._sync(0);
  }

  exit() {
    if (!this.active) return;
    this.active = false;
    const pm = this.player.model;
    (this._oldParent || this.M.parent).add(pm);
    pm.visible = false;
  }

  get atAirlock() { return this.active && this.I.atAirlock(this.pos); }
  get atComputer() { return this.active && this.I.atComputer(this.pos); }

  /** Bilgisayarın başında dur: bilgisayara dön, hareketi kes */
  /** Işınlanma: bilgisayarın önünde, ona dönük */
  placeAtComputer() { const c = this.I.computer; this.pos.set(c.x, c.y, c.z - 1.6); this.vel.set(0, 0, 0); this.faceComputer(); }
  faceComputer() { const c = this.I.computer; this.vel.set(0, 0, 0); this.yaw = Math.atan2(-(c.x - this.pos.x), -(c.z - this.pos.z)); this._sync(0); }

  _blocked(x, z, y) {
    if (!this.I.inside(x, z)) return true;
    for (const [x0, x1, z0, z1, top] of this.I.blocks)
      if (y < top - 0.05 && x > x0 - BODY_R && x < x1 + BODY_R && z > z0 - BODY_R && z < z1 + BODY_R) return true;
    return false;
  }

  /** Ayakların altındaki zemin: eşyaların üstüne zıplanınca orada durulur */
  _floorAt(x, z, y) {
    let f = this.I.floor;
    for (const [x0, x1, z0, z1, top] of this.I.blocks)
      if (y >= top - 0.05 && top > f && x > x0 - 0.1 && x < x1 + 0.1 && z > z0 - 0.1 && z < z1 + 0.1) f = top;
    return f;
  }

  update(dt, input, mouse, camera) {
    if (!this.active) return;
    const P = this.player;
    // Fare: kamera yönü
    this.camYaw -= mouse.dx * 0.0022;
    this.pitch = Math.min(1.2, Math.max(-0.9, this.pitch + mouse.dy * 0.0022));
    if (mouse.wheel) this.dist = Math.min(6, Math.max(1.6, this.dist + mouse.wheel * 0.5));
    // Tuşlar: kameraya göre yürü
    let ix = 0, iz = 0;
    if (input.down('KeyW') || input.down('ArrowUp')) iz += 1;
    if (input.down('KeyS') || input.down('ArrowDown')) iz -= 1;
    if (input.down('KeyD') || input.down('ArrowRight')) ix += 1;
    if (input.down('KeyA') || input.down('ArrowLeft')) ix -= 1;
    const run = input.down('ShiftLeft') || input.down('ShiftRight');
    const len = Math.hypot(ix, iz);
    let dx = 0, dz = 0;
    if (len > 0) {
      ix /= len; iz /= len;
      const sy = Math.sin(this.camYaw), cy = Math.cos(this.camYaw);
      dx = -sy * iz + cy * ix; dz = -cy * iz - sy * ix;
      this.yaw = dampAngle(this.yaw, Math.atan2(-dx, -dz), 12, dt);
      const sp = run ? RUN : WALK; dx *= sp; dz *= sp;
    }
    const acc = this.grounded ? 12 : 2.5, k = 1 - Math.exp(-acc * dt);
    this.vel.x += (dx - this.vel.x) * k; this.vel.z += (dz - this.vel.z) * k;
    if (this.grounded && input.down('Space')) { this.vel.y = this.I.jump; this.grounded = false; }
    this.vel.y -= this.I.gravity * dt;
    // Hareket: eksen eksen (duvara sürtünerek kayar)
    const p = this.pos;
    const nx = p.x + this.vel.x * dt;
    if (!this._blocked(nx, p.z, p.y)) p.x = nx; else this.vel.x = 0;
    const nz = p.z + this.vel.z * dt;
    if (!this._blocked(p.x, nz, p.y)) p.z = nz; else this.vel.z = 0;
    p.y += this.vel.y * dt;
    const ceil = this.I.ceilAt(p.x, p.z);
    if (p.y + 1.9 > ceil) { p.y = ceil - 1.9; if (this.vel.y > 0) this.vel.y = 0; }
    const fl = this._floorAt(p.x, p.z, p.y);
    if (p.y <= fl) {
      if (!this.grounded && this.vel.y < -3 && P.onLand) P.onLand(Math.min(1.6, -this.vel.y / 7));
      p.y = fl; this.vel.y = 0; this.grounded = true;
    } else if (this.grounded && p.y - fl < 0.3 && this.vel.y <= 0) { p.y = fl; this.vel.y = 0; }
    else this.grounded = false;
    // Karakter animasyonu: oyuncunun kendi yürüyüş pozları
    P.grounded = this.grounded; P.swimming = false; P.jetFlying = false;
    P.horizontalSpeed = Math.hypot(this.vel.x, this.vel.z);
    P._standingOn = this.I.step || METAL;
    P._animate(dt);
    this._sync(dt, camera);
  }

  _sync(dt, camera) {
    const pm = this.player.model;
    pm.position.copy(this.pos);
    pm.quaternion.setFromAxisAngle(_up, this.yaw);
    if (!camera) return;
    // Kamera: omuz arkasından, duvara/tavana girmeden (yerel eksende), sonra dünyaya taşınır
    const piv = _pv.set(this.pos.x, this.pos.y + 1.55, this.pos.z);
    const cp = Math.cos(this.pitch);
    _f.set(Math.sin(this.camYaw) * cp, Math.sin(this.pitch), Math.cos(this.camYaw) * cp);
    _r.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
    piv.addScaledVector(_r, 0.45);
    const ok = (s) => {
      _cl.copy(piv).addScaledVector(_f, s);
      return _cl.y > this.I.floor + 0.15 && _cl.y < this.I.ceilAt(_cl.x, _cl.z) - 0.15 && this.I.inside(_cl.x, _cl.z, 0.1 - BODY_R);
    };
    let s = this.dist;
    if (!ok(s)) { let lo = 0, hi = s; for (let i = 0; i < 10; i++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; } s = lo; }
    this.camS = this.camS === undefined || s < this.camS ? s : this.camS + (s - this.camS) * (1 - Math.exp(-6 * dt));
    _cl.copy(piv).addScaledVector(_f, this.camS);
    const M = this.M;
    M.updateMatrixWorld(true);
    camera.position.copy(_cl).applyMatrix4(M.matrixWorld);
    // Bakış: pivot yönünde, "yukarı" istasyonun yukarısı
    _m.lookAt(_cl, piv, _up);
    _q.setFromRotationMatrix(_m);
    M.getWorldQuaternion(camera.quaternion).multiply(_q);
    camera.up.set(0, 1, 0).applyQuaternion(M.quaternion);
  }
}

const METAL = { step: 'metal' };
