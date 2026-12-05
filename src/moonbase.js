import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MOON_POS } from './moon.js';

// Ay üssü "Selene": ayın gezegene bakan yüzünde, düzleştirilmiş altıgen bir platformun üstünde.
//   Merkez kubbe (Hub): ortada ışınlanma platformu, görev konsolları, uyku kapsülleri, gezegen hologramı, teleskop
//   Doğu tüneli → Sera kubbesi: yetiştirme yatakları, ortada ay ağacı, pembe-turuncu büyüme ışıkları
//   Güney tüneli → Hava kilidi (dış kapı)
//   Dışarıda: iniş pisti, güneş paneli tarlası, iletişim kulesi, dönen radar, rover, yakıt tankları, maden sondajı
// Yerel eksen: +Y aydan dışarı, zemin y = 0 (metre). İçeride yürüme StationWalk ile (ayın düşük çekimi).
// Sanat dili (STYLE_GUIDE): krem gövde, turuncu şerit, arduvaz zemin, turkuaz cam/ekran; doku yok, düz gölge.

const HUB_R = 9, HUB_WALL = 1.2;          // merkez kubbe yarıçapı, kubbenin oturduğu duvar yüksekliği
const GH = { x: 21, z: 0, r: 6.5, wall: 1 }; // sera
const TUN_W = 1.4, TUN_H = 2.6;           // tünel yarı genişliği, tavanı
const AIR_Z = -15;                        // hava kilidi kapısı
const BODY_R = 0.35;
const PAD_R = 1.35;                       // ışınlanma platformu
const PLINTH_R = 31;
const PLINTH_IN = (PLINTH_R - 0.3) * Math.cos(Math.PI / 6); // altıgen platformun iç yarıçapı (kenara dik uzaklık)
const RAMP = { w: 2.2, z0: -PLINTH_IN, len: 9 };         // güney kenarından piste inen rampa (yarı genişlik, başlangıç, boy)
const PAD = { z: -48, r: 10.5 * Math.cos(Math.PI / 6) };   // iniş pisti (altıgen iç yarıçap)
const DOOR_OUT_Z = AIR_Z - 5;                             // hava kilidinin dışında durulacak yer
/** Altıgen (CylinderGeometry 6 kenar, π/6 döndürülmüş) içinde mi: kenar normalleri 0°, 60°, … (x = sin, z = cos) */
const inHex = (x, z, rin) => {
  for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; if (x * Math.sin(a) + z * Math.cos(a) > rin) return false; }
  return true;
};

const C = { cream: 0xe9e3d3, cream2: 0xd4cdbb, orange: 0xdf6a2e, slate: 0x3b3f46, mid: 0x55585c, turq: 0x5fa8c8, soil: 0x4a3b30, leaf: 0x6f9a4a, leaf2: 0x8fbf5a };

const mat = (color, e = 0.2, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.75, metalness: 0.1, emissive: color, emissiveIntensity: e, ...extra });
const glow = (color, i = 1.6) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: i, flatShading: true });
const M = {
  cream: mat(C.cream, 0.12), cream2: mat(C.cream2, 0.12), orange: mat(C.orange, 0.2), slate: mat(C.slate, 0.12, { metalness: 0.3, roughness: 0.6 }),
  mid: mat(C.mid, 0.12), soil: mat(C.soil, 0.1, { roughness: 1 }), leaf: mat(C.leaf, 0.25), leaf2: mat(C.leaf2, 0.25),
  screen: mat(C.turq, 0.9, { roughness: 0.2 }), panel: mat(0x2b3550, 0.15, { metalness: 0.6, roughness: 0.3 }),
  glass: new THREE.MeshStandardMaterial({ color: C.turq, transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0.6, depthWrite: false, side: THREE.DoubleSide, flatShading: true }),
  glassPink: new THREE.MeshStandardMaterial({ color: 0xffb0a0, transparent: true, opacity: 0.14, roughness: 0.05, metalness: 0.5, depthWrite: false, side: THREE.DoubleSide, flatShading: true }),
  lamp: glow(0xfff1d6, 1.6), beacon: glow(0xff5a2a, 2.2), tele: glow(0x7fe3ff, 2.2), grow: glow(0xff8a7a, 2), fruit: glow(0xff7a3a, 0.6),
};

/** İçeride yürüme kuralları: yürünebilir alanlar daireler (kubbeler) ve dikdörtgenler (tüneller) */
const inside = (x, z, pad = 0) =>
  Math.hypot(x, z) < HUB_R - 0.75 - pad ||
  Math.hypot(x - GH.x, z - GH.z) < GH.r - 0.75 - pad ||
  (x > 7 && x < GH.x - 4 && Math.abs(z) < TUN_W - BODY_R - pad) ||
  (z < -7 && z > AIR_Z + 0.4 + pad && Math.abs(x) < TUN_W - BODY_R - pad);
const domeCeil = (d, r, wall) => (d < r ? wall + Math.sqrt(r * r - d * d) : 0);
const ceilAt = (x, z) => Math.max(TUN_H, domeCeil(Math.hypot(x, z), HUB_R, HUB_WALL), domeCeil(Math.hypot(x - GH.x, z - GH.z), GH.r, GH.wall));

const placed = (o, x, y, z) => { o.position.set(x, y, z); return o; };
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0);

/** a→b arasında ince çubuk geometrisi (birleştirmek için) */
function strut(a, b, r = 0.07, seg = 5) {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
  _q.setFromUnitVectors(_Y, _b.copy(b).sub(a).normalize());
  g.applyQuaternion(_q);
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

/** Jeodezik görünümlü kubbe: alçak duvar + cam üst + krem kaburgalar */
function dome(g, cx, cz, r, wall, glassMat, ws = 14, hs = 5, gaps = []) {
  const grp = new THREE.Group(); grp.position.set(cx, 0, cz); g.add(grp);
  // Alçak duvar: tünel ağızlarında boşluk (gaps: açı, CylinderGeometry açısıyla: x = sin, z = cos)
  const gw = Math.asin(Math.min(0.99, (TUN_W + 0.25) / r));
  const cuts = gaps.map((a) => [((a - gw) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2), 2 * gw]).sort((p, q) => p[0] - q[0]);
  const arcs = [];
  if (!cuts.length) arcs.push([0, Math.PI * 2]);
  for (let i = 0; i < cuts.length; i++) {
    const s = cuts[i][0] + cuts[i][1], e = i + 1 < cuts.length ? cuts[i + 1][0] : cuts[0][0] + Math.PI * 2;
    arcs.push([s, e - s]);
  }
  const inMat = new THREE.MeshStandardMaterial({ color: C.cream2, side: THREE.BackSide, flatShading: true, emissive: C.cream2, emissiveIntensity: 0.15 });
  for (const [s, l] of arcs) {
    const seg = Math.max(2, Math.round((ws * l) / (Math.PI * 2)));
    const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, wall, seg, 1, true, s, l), M.cream); w.position.y = wall / 2; grp.add(w);
    const wi = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.05, r - 0.05, wall, seg, 1, true, s, l), inMat); wi.position.y = wall / 2; grp.add(wi);
    const b = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.06, r + 0.06, 0.25, seg, 1, true, s, l), M.orange); b.position.y = wall - 0.2; grp.add(b);
  }
  const cap = new THREE.Mesh(new THREE.SphereGeometry(r, ws, hs, 0, Math.PI * 2, 0, Math.PI / 2), glassMat);
  cap.position.y = wall; cap.renderOrder = 3; grp.add(cap);
  // Kaburgalar: küre ızgarasının kenarları + üçgenleştiren çaprazlar
  const P = (i, j) => { const th = (j / hs) * (Math.PI / 2), ph = (i / ws) * Math.PI * 2; return new THREE.Vector3(r * Math.sin(th) * Math.sin(ph), wall + r * Math.cos(th), r * Math.sin(th) * Math.cos(ph)); };
  const parts = [];
  // Tünel ağızlarının önündeki alt kaburgalar atlanır (geçişi kapatmasın)
  const nearGap = (i) => gaps.some((a) => Math.abs(((((i / ws) * Math.PI * 2 - a) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI) < gw * 1.9);
  for (let i = 0; i < ws; i++) for (let j = 0; j < hs; j++) {
    const low = ((j + 1) * (Math.PI / 2)) / hs > Math.PI / 2 - Math.atan2(TUN_H + 0.3 - wall, r) - 1e-3; // alt ucu tünel yüksekliğinin altında (j = 0 tepe)
    if (j > 0) parts.push(strut(P(i, j), P(i + 1, j)));
    if (!(low && nearGap(i))) parts.push(strut(P(i, j), P(i, j + 1)));
    if (j > 0 && !(low && (nearGap(i) || nearGap(i + 1)))) parts.push(strut(P(i, j), P(i + 1, j + 1), 0.05));
  }
  const ribs = new THREE.Mesh(mergeGeometries(parts), M.cream2); grp.add(ribs);
  // Tepe kapağı
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 0.3, 8), M.cream); top.position.y = wall + r; grp.add(top);
  // Zemin
  const floor = new THREE.Mesh(new THREE.CircleGeometry(r, ws * 2).rotateX(-Math.PI / 2), M.slate);
  floor.position.y = 0.01; floor.receiveShadow = true; grp.add(floor);
  return grp;
}

/** Yarım silindir tünel (eksen x ya da z boyunca) */
function tunnel(g, x0, x1, z0, z1, alongX) {
  const len = alongX ? x1 - x0 : z1 - z0;
  const grp = new THREE.Group(); grp.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2); g.add(grp);
  if (!alongX) grp.rotation.y = Math.PI / 2;
  const R = TUN_W + 0.2;
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(R, R, len, 10, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), M.cream);
  shell.material = new THREE.MeshStandardMaterial({ color: C.cream, side: THREE.DoubleSide, flatShading: true, emissive: C.cream, emissiveIntensity: 0.15 });
  shell.position.y = TUN_H - R + 0.2; shell.scale.y = 1; grp.add(shell);
  const side = new THREE.Mesh(new THREE.BoxGeometry(len, TUN_H - R + 0.2, 0.15), M.cream2);
  for (const s of [-1, 1]) { const o = side.clone(); o.position.set(0, (TUN_H - R + 0.2) / 2, s * R); grp.add(o); }
  const floor = new THREE.Mesh(new THREE.BoxGeometry(len, 0.1, R * 2), M.slate); floor.position.y = -0.045; grp.add(floor);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(len, 0.02, 0.18), M.orange); stripe.position.y = 0.02; grp.add(stripe);
  for (let k = -len / 2 + 0.8; k < len / 2; k += 1.6) { // turuncu kaburgalar + tavan lambası
    const rib = new THREE.Mesh(new THREE.TorusGeometry(R + 0.05, 0.09, 4, 10, Math.PI), M.orange);
    rib.rotation.y = Math.PI / 2; rib.position.set(k, TUN_H - R + 0.2, 0); grp.add(rib);
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.2), M.lamp); l.position.set(k, TUN_H + 0.15, 0); grp.add(l);
  }
  return grp;
}

export class MoonBase {
  /** moon: Moon (ay yerel koordinatları ay merkezli); parent: moon.group */
  constructor(moon, parent) {
    this.moon = moon;
    this.t = 0;
    const model = this.model = new THREE.Group();
    model.name = 'moonbase';
    this._place();
    parent.add(model);
    model.updateMatrixWorld(true);
    this.anim = [];
    const blocks = this.blocks = [];
    this._buildInterior(blocks);
    this._buildExterior();
    // Çarpışma: araçlar kubbelere ve büyük yapılara girmesin
    // Engeller "ağaç" değil, yüksekliği belli yapı (top): araçlar ancak yapının boyu kadar yükseklikte çarpar
    const obs = (x, z, r, top, y = 0) => {
      const o = moon.addObstacle(new THREE.Vector3(x, y, z).applyQuaternion(model.quaternion).add(model.position), r); // ay yerel
      o.top = top; o.label = "Selene Üssü'ne";
      return o;
    };
    obs(0, 0, HUB_R + 0.5, HUB_WALL + HUB_R); obs(GH.x, GH.z, GH.r + 0.5, GH.wall + GH.r); obs(13, 0, 2, TUN_H + 0.4); obs(0, -12, 2, TUN_H + 0.4);
    for (const [x, z, r, top] of this._exteriorObs) obs(x, z, r, top, this.groundY(x, z)); // dış yapılar (iniş pisti zemin sayılır, engel değil)
    for (const [x, z] of [[-3.5, AIR_Z - 1.5], [3.4, AIR_Z - 2]]) obs(x, z, 0.65, 0.9, this.groundY(x, z)); // hava kilidi önündeki sandıklar
    this._padY = this.groundY(0, PAD.z) + 0.36;
    this._rampEndY = Math.min(-0.3, this.groundY(0, RAMP.z0 - RAMP.len));
    this._buildRamp();

    const pad = new THREE.Vector3(0, 0, 0);
    this.interior = {
      group: model, blocks, floor: 0, gravity: 4.5, jump: 4.2, // ay çekimi: yavaş, yüksek zıplama
      inside, ceilAt, step: { step: 'metal' },
      spawn: new THREE.Vector3(0, 0, 0.6),
      computer: pad,
      atComputer: (p) => Math.hypot(p.x, p.z) < PAD_R + 0.3,     // ışınlanma platformunun üstü
      atAirlock: (p) => p.z < AIR_Z + 2.2 && Math.abs(p.x) < TUN_W,
    };
  }

  /** Gezegene bakan yüzde en düz yeri seç; platformun üstü en yüksek zeminin biraz üstünde */
  _place() {
    const moon = this.moon;
    const toPlanet = MOON_POS.clone().negate().normalize();
    const t1 = new THREE.Vector3().crossVectors(toPlanet, Math.abs(toPlanet.y) < 0.9 ? _Y : new THREE.Vector3(1, 0, 0)).normalize();
    const t2 = new THREE.Vector3().crossVectors(toPlanet, t1);
    const R = moon.radius;
    const hAt = (p, exact) => (exact ? moon.surfaceRadius(p.x, p.y, p.z) : R + moon.heightAt(p.x, p.y, p.z));
    const sample = (d, out) => {
      const e1 = new THREE.Vector3().crossVectors(d, t2).normalize(), e2 = new THREE.Vector3().crossVectors(e1, d);
      let lo = Infinity, hi = -Infinity;
      for (let k = 0; k <= 48; k++) {
        const rr = k === 0 ? 0 : PLINTH_R * [0.35, 0.7, 1][k % 3], a = (k / 48) * Math.PI * 2 * 3;
        const p = d.clone().multiplyScalar(R).addScaledVector(e1, Math.cos(a) * rr).addScaledVector(e2, Math.sin(a) * rr).normalize();
        const h = hAt(p, !!out) - (rr * rr) / (2 * R); // eğrilik payı: platform düzlemine göre
        lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
      if (out) { out.lo = lo; out.hi = hi; }
      return hi - lo;
    };
    let best = toPlanet.clone(), bestS = sample(toPlanet);
    for (let i = 0; i < 60; i++) {
      const a = i * 2.39996, s = 0.06 + 0.4 * Math.sqrt(i / 60);
      const d = toPlanet.clone().addScaledVector(t1, Math.cos(a) * s).addScaledVector(t2, Math.sin(a) * s).normalize();
      const sc = sample(d);
      if (sc < bestS) { bestS = sc; best = d; }
    }
    const info = {}; sample(best, info);
    this.up = best;
    this.R0 = info.hi + 0.7;                  // platform üstü (ay merkezinden)
    this.skirt = info.hi - info.lo + 3;       // platform eteği: en alçak zemine kadar
    this.model.position.copy(best).multiplyScalar(this.R0);
    this.model.quaternion.setFromUnitVectors(_Y, best);
    this.model.updateMatrix();
    this._qInv = this.model.quaternion.clone().invert();
  }

  /** Ay yerel konumu → üs yerel; üs yerel → ay yerel */
  toLocal(p, out = new THREE.Vector3()) { return out.copy(p).sub(this.model.position).applyQuaternion(this._qInv); }
  toMoon(p, out = new THREE.Vector3()) { return out.copy(p).applyQuaternion(this.model.quaternion).add(this.model.position); }

  /** Üssün yürünebilir dış zemini (yerel y) ya da -Infinity: platform, rampa, iniş pisti */
  floorY(x, z) {
    if (inHex(x, z, PLINTH_IN)) return 0;
    if (Math.abs(x) < RAMP.w && z < RAMP.z0 + 0.5 && z > RAMP.z0 - RAMP.len) return Math.min(0, ((RAMP.z0 - z) / RAMP.len) * this._rampEndY);
    if (inHex(x, z - PAD.z, PAD.r)) return this._padY;
    return -Infinity;
  }

  /** Oyuncu için ek zemin (ay merkezli konum → zeminin ay merkezine uzaklığı); Player.extraFloor */
  floorAt = (p) => {
    const l = this.toLocal(p, _c);
    const y = this.floorY(l.x, l.z);
    if (y === -Infinity) return -Infinity;
    return this.toMoon(_c.set(l.x, y, l.z), _c).length();
  };

  /** Dışarıda, hava kilidi kapısının önünde mi (ay merkezli konum) */
  atDoorOutside(p) { const l = this.toLocal(p, _c); return l.z < AIR_Z - 0.2 && l.z > AIR_Z - 6.5 && Math.abs(l.x) < 2 && l.y > -1 && l.y < 3; }

  /** Dışarı çıkış noktası (ay merkezli) */
  outsideSpawn() { return this.toMoon(new THREE.Vector3(0, 0.05, DOOR_OUT_Z)); }
  /** İçeride, hava kilidinde dönüş noktası (üs yerel) */
  get airlockSpawn() { return new THREE.Vector3(0, 0, AIR_Z + 1.2); }

  /** Güney kenarından piste inen rampa: arduvaz yüzey, turuncu kenarlar */
  _buildRamp() {
    const L = RAMP.len, dy = this._rampEndY, len = Math.hypot(L, dy), tilt = Math.atan2(-dy, L);
    const g = new THREE.Group(); g.position.set(0, dy / 2, RAMP.z0 - L / 2); g.rotation.x = -tilt; this.model.add(g);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(RAMP.w * 2, 0.3, len + 0.4), M.slate); slab.position.y = -0.13; g.add(slab);
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.12, len + 0.4), M.orange); e.position.set(sx * (RAMP.w - 0.08), 0.04, 0); g.add(e); }
    for (let k = 1; k < 6; k++) { const st = new THREE.Mesh(new THREE.BoxGeometry(RAMP.w * 2 - 0.4, 0.03, 0.12), M.mid); st.position.set(0, 0.03, -len / 2 + (k * len) / 6); g.add(st); }
    // Rampanın altını kapatan krem etek (yandan boşluk görünmesin)
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(RAMP.w * 2, 4, len), M.cream2); skirt.position.y = -2.3; g.add(skirt);
  }

  /** Yerel (x, z) noktasının altındaki ay zemini (yerel y) */
  groundY(x, z) {
    const p = _a.set(x, 0, z).applyQuaternion(this.model.quaternion).add(this.model.position);
    const d = p.normalize();
    const r = this.moon.surfaceRadius(d.x, d.y, d.z);
    return _b.copy(d).multiplyScalar(r).sub(this.model.position).applyQuaternion(this._qInv).y;
  }

  /** Gezegenin yönü (yerel eksende) */
  planetDir() {
    return _a.copy(MOON_POS).negate().sub(this.model.position).applyQuaternion(this._qInv).normalize().clone();
  }

  _buildInterior(blocks) {
    const g = this.model;
    const add = (geo, m, x, y, z, ry = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.y = ry; g.add(o); return o; };
    const solid = (x0, x1, z0, z1, top) => blocks.push([x0, x1, z0, z1, top]);
    const boxAt = (w, h, d, m, x, y, z, ry = 0) => add(new THREE.BoxGeometry(w, h, d), m, x, y + h / 2, z, ry);
    // Döndürülmüş kutunun engeli (eksene hizalı sınır kutusu)
    const solidRot = (w, d, x, z, ry, top) => {
      const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
      const hx = (w * c + d * s) / 2, hz = (w * s + d * c) / 2;
      solid(x - hx, x + hx, z - hz, z + hz, top);
    };

    // Platform (dış): altıgen, etekli
    const plinth = add(new THREE.CylinderGeometry(PLINTH_R, PLINTH_R + 1.5, this.skirt, 6), M.cream2, 0, -this.skirt / 2 - 0.07, 0);
    plinth.rotation.y = Math.PI / 6;
    const deck = add(new THREE.CylinderGeometry(PLINTH_R - 0.6, PLINTH_R - 0.6, 0.05, 6), M.slate, 0, -0.045, 0); deck.rotation.y = Math.PI / 6;
    const edge = add(new THREE.TorusGeometry(PLINTH_R - 0.3, 0.12, 4, 6), M.orange, 0, 0.03, 0); edge.rotation.set(Math.PI / 2, 0, Math.PI / 6 + Math.PI / 2);

    dome(g, 0, 0, HUB_R, HUB_WALL, M.glass, 14, 5, [Math.PI / 2, Math.PI]);    // doğu (+X) ve güney (−Z) tünelleri
    dome(g, GH.x, GH.z, GH.r, GH.wall, M.glassPink, 12, 4, [-Math.PI / 2]);   // batı (−X): tünel
    tunnel(g, HUB_R - 1, GH.x - GH.r + 1, -TUN_W, TUN_W, true);
    tunnel(g, -TUN_W, TUN_W, AIR_Z, -HUB_R + 1, false);
    // Hava kilidi kapısı: turuncu-siyah çizgili çerçeve, yuvarlak pencere
    const door = new THREE.Group(); door.position.set(0, 0, AIR_Z); g.add(door);
    door.add(placed(new THREE.Mesh(new THREE.BoxGeometry(TUN_W * 2 + 0.4, TUN_H + 0.3, 0.3), M.cream2), 0, (TUN_H + 0.3) / 2, -0.1));
    for (let k = 0; k < 7; k++) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.12, 0.05), k % 2 ? M.slate : M.orange); s.position.set(-1.05 + k * 0.35, 2.3, 0.08); door.add(s); }
    const dpan = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.1, 0.08), M.mid); dpan.position.set(0, 1.05, 0.08); door.add(dpan);
    const dwin = new THREE.Mesh(new THREE.CircleGeometry(0.32, 10), M.screen); dwin.position.set(0, 1.55, 0.13); door.add(dwin);
    const dlight = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 4), M.beacon); dlight.position.set(0.95, 2.05, 0.15); door.add(dlight);
    this.anim.push((t) => { dlight.visible = Math.sin(t * 3) > 0; });
    // Dış yüz: aynı kapı paneli dışarıdan da görünür (ay yüzeyine çıkış)
    for (let k = 0; k < 7; k++) { const s2 = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.12, 0.05), k % 2 ? M.slate : M.orange); s2.position.set(-1.05 + k * 0.35, 2.3, -0.28); door.add(s2); }
    const dpanO = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.1, 0.08), M.mid); dpanO.position.set(0, 1.05, -0.28); door.add(dpanO);
    const dwinO = new THREE.Mesh(new THREE.CircleGeometry(0.32, 10), M.screen); dwinO.position.set(0, 1.55, -0.33); dwinO.rotation.y = Math.PI; door.add(dwinO);
    const dlightO = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 4), M.beacon); dlightO.position.set(-0.95, 2.05, -0.35); door.add(dlightO);
    this.anim.push((t) => { dlightO.visible = Math.sin(t * 3) > 0; });

    // ---- Merkez kubbe ----
    // Zemin deseni: turuncu halka
    const ring = add(new THREE.RingGeometry(5.6, 5.8, 32).rotateX(-Math.PI / 2), M.orange, 0, 0.025, 0);
    void ring;
    // Işınlanma platformu: zeminle aynı hizada parlak halka, üç direk, dönen ışık sütunu
    add(new THREE.CylinderGeometry(PAD_R + 0.25, PAD_R + 0.35, 0.05, 24), M.slate, 0, 0.03, 0);
    const padGlow = add(new THREE.CircleGeometry(PAD_R, 24).rotateX(-Math.PI / 2), glow(0x5fd8ff, 0.9), 0, 0.06, 0);
    const padRing = add(new THREE.TorusGeometry(PAD_R, 0.06, 4, 32).rotateX(Math.PI / 2), M.tele, 0, 0.08, 0);
    const floatRing = add(new THREE.TorusGeometry(PAD_R * 0.85, 0.05, 4, 32).rotateX(Math.PI / 2), M.tele, 0, 2.6, 0);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + Math.PI / 2, x = Math.cos(a) * (PAD_R + 0.75), z = Math.sin(a) * (PAD_R + 0.75);
      boxAt(0.28, 2.6, 0.28, M.cream, x, 0, z, -a);
      boxAt(0.32, 0.12, 0.32, M.orange, x, 2.0, z, -a);
      add(new THREE.OctahedronGeometry(0.2, 0), M.tele, x, 2.85, z);
      solid(x - 0.25, x + 0.25, z - 0.25, z + 0.25, 2.6);
    }
    // Işık sütunu parçacıkları (sarmal)
    const N = 140, pos = new Float32Array(N * 3), seed = [];
    for (let i = 0; i < N; i++) seed.push([Math.random() * Math.PI * 2, Math.random(), 0.3 + Math.random() * PAD_R * 0.8]);
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0x9feeff, size: 0.09, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    pts.frustumCulled = false; g.add(pts);
    this.flashT = 0;
    this.anim.push((t, dt) => {
      const boost = 1 + 3 * Math.max(0, this.flashT);
      for (let i = 0; i < N; i++) {
        const [a0, h0, r] = seed[i];
        const h = (h0 + t * 0.25 * boost) % 1, a = a0 + t * 1.6 * boost + h * 4;
        pos[i * 3] = Math.cos(a) * r * (1 - h * 0.3); pos[i * 3 + 1] = 0.1 + h * 3.2; pos[i * 3 + 2] = Math.sin(a) * r * (1 - h * 0.3);
      }
      pg.attributes.position.needsUpdate = true;
      floatRing.position.y = 2.4 + Math.sin(t * 1.3) * 0.25;
      floatRing.rotation.z = Math.sin(t * 0.7) * 0.15;
      padGlow.material.emissiveIntensity = 0.7 + 0.3 * Math.sin(t * 2.2) + 2.5 * Math.max(0, this.flashT);
      padRing.material.emissiveIntensity = 2.2 + 3 * Math.max(0, this.flashT);
      this.flashT -= dt;
    });

    // Görev konsolları (kubbe kenarına doğru, merkeze bakar)
    const ringAt = (deg, rad) => { const a = THREE.MathUtils.degToRad(deg); return [Math.cos(a) * rad, Math.sin(a) * rad, -a + Math.PI / 2]; };
    for (const deg of [30, 60, 300, 330]) {
      const [x, z, ry] = ringAt(deg, 7.0);
      const o = new THREE.Group(); o.position.set(x, 0, z); o.rotation.y = ry + Math.PI; g.add(o);
      const desk = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.85, 0.75), M.cream2); desk.position.y = 0.425; o.add(desk);
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.06, 0.8), M.orange); top.position.y = 0.88; o.add(top);
      const scr = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.6, 0.05), M.screen); scr.position.set(0, 1.35, -0.25); scr.rotation.x = -0.25; o.add(scr);
      const scr2 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.35, 0.05), glow(deg % 60 ? 0xffa24a : 0x7fe3ff, 0.9)); scr2.position.set(0.55, 1.85, -0.3); o.add(scr2);
      const chair = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.5, 6), M.slate); chair.position.set(0, 0.25, 0.85); o.add(chair);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.08), M.orange); back.position.set(0, 0.75, 1.1); o.add(back);
      solidRot(1.75, 0.8, x, z, ry, 0.9);
    }
    // Uyku kapsülleri (iki katlı), 180°
    {
      const [x, z] = ringAt(180, 7.2);
      for (const [y, dz] of [[0, -1.1], [0, 1.1], [1.25, -1.1], [1.25, 1.1]]) {
        const cap = add(new THREE.CapsuleGeometry(0.55, 1.4, 3, 8).rotateX(Math.PI / 2), M.cream, x, y + 0.6, z + dz);
        void cap;
        add(new THREE.CircleGeometry(0.3, 8), M.screen, x + 0.56, y + 0.65, z + dz, Math.PI / 2);
        add(new THREE.BoxGeometry(0.05, 0.08, 1.6), M.orange, x + 0.5, y + 0.25, z + dz);
      }
      solid(x - 0.6, x + 0.6, z - 2.2, z + 2.2, 2.5);
      boxAt(0.08, 2.6, 0.08, M.mid, x + 0.55, 0, z); // merdiven
    }
    // Su/oksijen tankları, 120°
    {
      const [x, z] = ringAt(125, 7.1);
      for (const [dx, dz, c] of [[0, 0, M.turqTank || mat(C.turq, 0.3)], [0.9, 0.6, M.cream], [-0.4, 1.0, M.cream]]) {
        add(new THREE.CylinderGeometry(0.42, 0.42, 1.9, 10), c, x + dx, 0.95, z + dz);
        add(new THREE.SphereGeometry(0.42, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), c, x + dx, 1.9, z + dz);
        add(new THREE.TorusGeometry(0.43, 0.05, 4, 10).rotateX(Math.PI / 2), M.orange, x + dx, 1.3, z + dz);
      }
      solid(x - 0.9, x + 1.4, z - 0.5, z + 1.5, 2.3);
    }
    // Gezegen hologramı (masa üstünde dönen gezegen, ay ve istasyon), 225°
    {
      const [x, z] = ringAt(225, 5.2);
      add(new THREE.CylinderGeometry(0.9, 1.1, 0.85, 8), M.cream2, x, 0.425, z);
      add(new THREE.CylinderGeometry(0.95, 0.95, 0.06, 8), M.orange, x, 0.86, z);
      add(new THREE.CylinderGeometry(0.75, 0.75, 0.03, 16), glow(0x7fe3ff, 1.2), x, 0.9, z);
      solid(x - 1, x + 1, z - 1, z + 1, 0.9);
      const holo = new THREE.Group(); holo.position.set(x, 1.75, z); g.add(holo);
      const hm = new THREE.MeshBasicMaterial({ color: 0x7fe3ff, wireframe: true, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
      const pl = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 1), hm); holo.add(pl);
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.43, 1), new THREE.MeshBasicMaterial({ color: 0x2a6f8a, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })); holo.add(core);
      const orbitM = new THREE.MeshBasicMaterial({ color: 0xffa24a, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
      const orb = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.006, 3, 48).rotateX(Math.PI / 2), orbitM); holo.add(orb);
      const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.04, 0), orbitM); holo.add(st);
      const mo = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12, 0), hm); holo.add(mo);
      const beam = new THREE.Mesh(new THREE.ConeGeometry(0.7, 0.85, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0x7fe3ff, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      beam.position.y = -0.42; beam.rotation.x = Math.PI; holo.add(beam);
      this.anim.push((t) => {
        pl.rotation.y = t * 0.4; core.rotation.y = t * 0.4;
        st.position.set(Math.cos(t * 1.5) * 0.62, 0, Math.sin(t * 1.5) * 0.62);
        mo.position.set(Math.cos(t * 0.3) * 1.0, 0.25, Math.sin(t * 0.3) * 1.0);
        hm.opacity = 0.45 + 0.1 * Math.sin(t * 7) + (Math.random() < 0.03 ? -0.3 : 0); // hafif titreme
      });
    }
    // Teleskop: gezegene doğrultulmuş, 150°
    {
      const [x, z] = ringAt(150, 5.3);
      const pd = this.planetDir();
      for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; g.add(new THREE.Mesh(strut(new THREE.Vector3(x + Math.cos(a) * 0.6, 0, z + Math.sin(a) * 0.6), new THREE.Vector3(x, 1.3, z), 0.04), M.slate)); }
      const tube = new THREE.Group(); tube.position.set(x, 1.4, z); g.add(tube);
      tube.quaternion.setFromUnitVectors(_Y, pd);
      tube.add(placed(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.17, 1.8, 10), M.cream), 0, 0.5, 0));
      tube.add(placed(new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.04, 4, 12).rotateX(Math.PI / 2), M.orange), 0, 1.35, 0));
      tube.add(placed(new THREE.Mesh(new THREE.CircleGeometry(0.2, 10).rotateX(-Math.PI / 2), M.screen), 0, 1.41, 0));
      solid(x - 0.65, x + 0.65, z - 0.65, z + 0.65, 1.3);
    }
    // Saksılar ve kasalar
    for (const deg of [100, 255]) { // tünel ağızlarından uzakta
      const [x, z] = ringAt(deg, 7.4);
      add(new THREE.CylinderGeometry(0.4, 0.3, 0.6, 8), M.orange, x, 0.3, z);
      const b = add(new THREE.IcosahedronGeometry(0.55, 0), M.leaf, x, 1.0, z); b.scale.y = 1.4;
      solid(x - 0.45, x + 0.45, z - 0.45, z + 0.45, 0.6);
    }
    for (const [deg, n] of [[245, 3], [205, 2]]) {
      const [x, z, ry] = ringAt(deg, 7.4);
      for (let k = 0; k < n; k++) boxAt(0.8, 0.7, 0.8, k % 2 ? M.cream : M.orange, x, k * 0.7, z, ry + k * 0.3);
      solid(x - 0.55, x + 0.55, z - 0.55, z + 0.55, n * 0.7);
    }
    // Tavan: sıcak lamba halkası
    const lampRing = add(new THREE.TorusGeometry(3.2, 0.1, 4, 24).rotateX(Math.PI / 2), M.lamp, 0, 6.6, 0); void lampRing;
    for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; g.add(new THREE.Mesh(strut(new THREE.Vector3(Math.cos(a) * 3.2, 6.6, Math.sin(a) * 3.2), new THREE.Vector3(Math.cos(a) * 1.5, HUB_WALL + HUB_R - 0.1, Math.sin(a) * 1.5), 0.03), M.mid)); }
    const hubLight = new THREE.PointLight(0xffe2bf, 30, 22, 1.6); hubLight.position.set(0, 6, 0); g.add(hubLight);

    // ---- Sera ----
    add(new THREE.CircleGeometry(GH.r - 0.4, 24).rotateX(-Math.PI / 2), M.soil, GH.x, 0.02, GH.z);
    for (const dx of [-3, 3]) {
      const x = GH.x + dx;
      boxAt(1.1, 0.6, 5.2, M.cream2, x, 0, GH.z);
      boxAt(1.0, 0.08, 5.1, M.soil, x, 0.6, GH.z);
      solid(x - 0.6, x + 0.6, GH.z - 2.65, GH.z + 2.65, 0.65);
      for (let k = 0; k < 6; k++) {
        const z = GH.z - 2.1 + k * 0.84;
        const p = add(k % 2 ? new THREE.ConeGeometry(0.28, 0.75, 6) : new THREE.IcosahedronGeometry(0.3, 0), k % 3 ? M.leaf : M.leaf2, x, 1.05, z);
        p.rotation.y = k;
        if (k % 2 === 0) for (let f = 0; f < 3; f++) add(new THREE.SphereGeometry(0.07, 5, 3), M.fruit, x + Math.cos(f * 2 + k) * 0.25, 0.95 + f * 0.08, z + Math.sin(f * 2 + k) * 0.25);
      }
      const gl = boxAt(0.25, 0.08, 4.8, M.grow, x, 2.7, GH.z);
      this.anim.push((t) => { gl.material.emissiveIntensity = 1.7 + 0.3 * Math.sin(t * 1.1 + dx); });
      for (const z of [-2.2, 2.2]) g.add(new THREE.Mesh(strut(new THREE.Vector3(x, 2.7, GH.z + z), new THREE.Vector3(x, 0.65, GH.z + z), 0.03), M.mid));
    }
    // Ortada ay ağacı (soyut, low poly), çevresinde taş halka
    add(new THREE.CylinderGeometry(1.0, 1.1, 0.35, 8), M.cream2, GH.x, 0.17, GH.z);
    add(new THREE.CylinderGeometry(0.16, 0.26, 2.2, 6), mat(0x7a5a3e, 0.15), GH.x, 1.3, GH.z);
    const crown = [];
    for (const [dx, dy, dz, s] of [[0, 2.8, 0, 1.0], [0.6, 2.4, 0.3, 0.65], [-0.5, 2.5, -0.4, 0.7], [0.1, 3.4, -0.2, 0.6]]) {
      const c = add(new THREE.IcosahedronGeometry(s, 0), dy > 3 ? M.leaf2 : M.leaf, GH.x + dx, dy, GH.z + dz); crown.push(c);
    }
    this.anim.push((t) => { crown.forEach((c, i) => { c.rotation.y = Math.sin(t * 0.4 + i) * 0.08; }); });
    solid(GH.x - 1.1, GH.x + 1.1, GH.z - 1.1, GH.z + 1.1, 0.35);
    const ghLight = new THREE.PointLight(0xff9a8a, 18, 14, 1.6); ghLight.position.set(GH.x, 4, GH.z); g.add(ghLight);
  }

  _buildExterior() {
    const g = this.model, obs = this._exteriorObs = [];
    const add = (geo, m, x, y, z, ry = 0, parent = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.y = ry; parent.add(o); return o; };
    const at = (x, z) => { const grp = new THREE.Group(); grp.position.set(x, inHex(x, z, PLINTH_IN) ? 0 : this.groundY(x, z), z); g.add(grp); return grp; };
    const beacons = [];
    const beacon = (parent, x, y, z, phase = 0) => { const b = add(new THREE.SphereGeometry(0.16, 6, 4), M.beacon, x, y, z, 0, parent); beacons.push([b, phase]); return b; };
    this.anim.push((t) => { for (const [b, ph] of beacons) b.visible = (t * 0.8 + ph) % 1 < 0.35; });

    // İniş pisti: altıgen, ortada turuncu halka ve ok, köşelerde yanıp sönen ışıklar
    {
      const P = at(0, -48);
      const R = 11, depth = 4;
      add(new THREE.CylinderGeometry(R, R + 1, depth, 6), M.cream2, 0, -depth / 2 + 0.3, 0, Math.PI / 6, P);
      add(new THREE.CylinderGeometry(R - 0.5, R - 0.5, 0.05, 6), M.slate, 0, 0.32, 0, Math.PI / 6, P);
      add(new THREE.RingGeometry(5, 5.6, 6).rotateX(-Math.PI / 2), M.orange, 0, 0.36, 0, Math.PI / 6, P);
      add(new THREE.BoxGeometry(1, 0.03, 5), M.cream, 0, 0.36, 0, 0, P);
      add(new THREE.BoxGeometry(5, 0.03, 1), M.cream, 0, 0.36, 0, 0, P);
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; beacon(P, Math.cos(a) * (R - 0.8), 0.5, Math.sin(a) * (R - 0.8), k / 6); }
      // Yol ışıkları: hava kilidinden piste
      for (let z = AIR_Z - 3; z > -36; z -= 4) for (const x of [-2.2, 2.2]) {
        const L = at(x, z);
        add(new THREE.CylinderGeometry(0.06, 0.08, 0.6, 5), M.mid, 0, 0.3, 0, 0, L);
        add(new THREE.SphereGeometry(0.1, 6, 4), glow(0x7fe3ff, 1.8), 0, 0.65, 0, 0, L);
      }
    }
    // Güneş paneli tarlası
    for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) {
      const x = -36 - row * 7, z = -12 + col * 8;
      const P = at(x, z);
      add(new THREE.CylinderGeometry(0.1, 0.12, 1.8, 5), M.mid, 0, 0.9, 0, 0, P);
      const panel = new THREE.Group(); panel.position.y = 1.9; P.add(panel); panel.rotation.z = 0.45;
      add(new THREE.BoxGeometry(5, 0.08, 3), M.panel, 0, 0, 0, 0, panel);
      add(new THREE.BoxGeometry(5.1, 0.1, 0.1), M.cream, 0, 0, 1.5, 0, panel);
      add(new THREE.BoxGeometry(5.1, 0.1, 0.1), M.cream, 0, 0, -1.5, 0, panel);
      for (let k = -2; k <= 2; k++) add(new THREE.BoxGeometry(0.03, 0.09, 3), M.mid, k, 0.01, 0, 0, panel);
      obs.push([x, z, 2.5, 2.6]);
    }
    // İletişim kulesi: kafes direk, çanak, tepe ışığı
    {
      const P = at(30, 26);
      const H = 22, parts = [];
      const legs = [0, 1, 2].map((k) => { const a = (k / 3) * Math.PI * 2; return [Math.cos(a), Math.sin(a)]; });
      for (let i = 0; i < 3; i++) {
        const [ax, az] = legs[i], [bx, bz] = legs[(i + 1) % 3];
        parts.push(strut(new THREE.Vector3(ax * 1.6, 0, az * 1.6), new THREE.Vector3(ax * 0.5, H, az * 0.5), 0.09));
        for (let y = 0; y < H - 2; y += 2.5) {
          const w0 = 1.6 - (1.1 * y) / H, w1 = 1.6 - (1.1 * (y + 2.5)) / H;
          parts.push(strut(new THREE.Vector3(ax * w0, y, az * w0), new THREE.Vector3(bx * w1, y + 2.5, bz * w1), 0.04));
          parts.push(strut(new THREE.Vector3(ax * w0, y, az * w0), new THREE.Vector3(bx * w0, y, bz * w0), 0.04));
        }
      }
      P.add(new THREE.Mesh(mergeGeometries(parts), M.orange));
      const dish = new THREE.Group(); dish.position.set(0, H - 4, 0); P.add(dish);
      const pd = this.planetDir();
      dish.quaternion.setFromUnitVectors(_Y, pd);
      add(new THREE.SphereGeometry(2.4, 12, 4, 0, Math.PI * 2, 0, 0.9).scale(1, 0.5, 1), new THREE.MeshStandardMaterial({ color: C.cream, side: THREE.DoubleSide, flatShading: true, emissive: C.cream, emissiveIntensity: 0.1 }), 0, -0.8, 0, 0, dish).rotation.x = Math.PI;
      add(new THREE.CylinderGeometry(0.04, 0.04, 2, 4), M.mid, 0, 0.6, 0, 0, dish);
      add(new THREE.SphereGeometry(0.15, 6, 4), M.orange, 0, 1.6, 0, 0, dish);
      beacon(P, 0, H + 0.3, 0);
      add(new THREE.ConeGeometry(0.1, 2.5, 4), M.mid, 0, H + 1.4, 0, 0, P);
      obs.push([30, 26, 3, 23]);
    }
    // Dönen radar
    {
      const P = at(-22, 30);
      add(new THREE.CylinderGeometry(1.4, 1.8, 1.2, 8), M.cream2, 0, 0.6, 0, 0, P);
      add(new THREE.CylinderGeometry(0.25, 0.25, 3, 6), M.mid, 0, 2.6, 0, 0, P);
      const head = new THREE.Group(); head.position.y = 4.1; P.add(head);
      const dsh = add(new THREE.BoxGeometry(5, 1.6, 0.15), M.cream, 0, 0.3, 0.4, 0, head); dsh.rotation.x = -0.35;
      add(new THREE.BoxGeometry(5.1, 0.12, 0.2), M.orange, 0, 1.05, 0.15, 0, head);
      add(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 4), M.mid, 0, 0.4, -0.3, 0, head).rotation.x = 1.2;
      this.anim.push((t) => { head.rotation.y = t * 0.9; });
      obs.push([-22, 30, 3, 6]);
    }
    // Rover: altı tekerlek, krem gövde, turkuaz ön cam, turuncu şerit, çatıda anten
    {
      const P = at(14, -30); P.rotation.y = 0.6;
      const body = add(new THREE.BoxGeometry(2.4, 1.1, 4.2), M.cream, 0, 1.25, 0, 0, P);
      void body;
      add(new THREE.BoxGeometry(2.42, 0.18, 4.22), M.orange, 0, 1.05, 0, 0, P);
      add(new THREE.BoxGeometry(2.1, 0.7, 0.1), M.screen, 0, 1.55, -2.1, 0, P).rotation.x = 0.3;
      add(new THREE.BoxGeometry(2.0, 0.5, 1.4), M.cream2, 0, 2.05, 0.7, 0, P);
      add(new THREE.CylinderGeometry(0.03, 0.03, 1.4, 4), M.mid, 0.8, 2.9, 1.2, 0, P);
      beacon(P, 0.8, 3.65, 1.2, 0.5);
      for (const z of [-1.4, 0, 1.4]) for (const x of [-1.35, 1.35]) {
        const w = add(new THREE.CylinderGeometry(0.55, 0.55, 0.45, 8).rotateZ(Math.PI / 2), M.slate, x, 0.55, z, 0, P);
        add(new THREE.CylinderGeometry(0.25, 0.25, 0.47, 6).rotateZ(Math.PI / 2), M.orange, x, 0.55, z, 0, P);
        void w;
      }
      obs.push([14, -30, 3, 3.6]);
    }
    // Yakıt tankları (küreler) ve boru hattı
    {
      for (const [x, z, r] of [[38, -10, 3], [39, -2, 2.4], [33, -16, 2]]) {
        const P = at(x, z);
        add(new THREE.SphereGeometry(r, 12, 8), M.cream, 0, r + 1.2, 0, 0, P);
        add(new THREE.TorusGeometry(r + 0.02, 0.12, 4, 16).rotateX(Math.PI / 2), M.orange, 0, r + 1.2, 0, 0, P);
        for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + 0.4; add(new THREE.CylinderGeometry(0.12, 0.15, r + 1.2, 4), M.mid, Math.cos(a) * r * 0.7, (r + 1.2) / 2, Math.sin(a) * r * 0.7, 0, P); }
        obs.push([x, z, r + 0.5, 2 * r + 1.2]);
      }
    }
    // Maden sondajı: üç ayaklı kule, dönen matkap, yanında kasalar
    {
      const P = at(-14, -34);
      const parts = [];
      for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; parts.push(strut(new THREE.Vector3(Math.cos(a) * 2.5, 0, Math.sin(a) * 2.5), new THREE.Vector3(0, 7, 0), 0.12)); }
      P.add(new THREE.Mesh(mergeGeometries(parts), M.orange));
      add(new THREE.BoxGeometry(1.2, 1, 1.2), M.cream, 0, 6.6, 0, 0, P);
      const drill = new THREE.Group(); P.add(drill);
      add(new THREE.CylinderGeometry(0.15, 0.15, 6, 6), M.mid, 0, 3.3, 0, 0, drill);
      add(new THREE.ConeGeometry(0.35, 0.8, 6).rotateX(Math.PI), M.slate, 0, 0.1, 0, 0, drill);
      for (let k = 0; k < 6; k++) add(new THREE.BoxGeometry(0.7, 0.08, 0.12), M.orange, 0, 0.6 + k * 0.8, 0, k * 0.9, drill);
      this.anim.push((t) => { drill.rotation.y = t * 4; drill.position.y = Math.sin(t * 0.5) * 0.3; });
      for (const [x, z, c] of [[3.5, 1, M.orange], [3.6, 2.1, M.cream], [4.5, 1.5, M.orange]]) add(new THREE.BoxGeometry(1, 0.8, 1), c, x, 0.4, z, 0.3, P);
      obs.push([-14, -34, 3, 7.5]);
    }
    // Hava kilidinin dışında kısa merdiven ve iki sandık
    for (const [x, z, c] of [[-3.5, AIR_Z - 1.5, M.orange], [3.4, AIR_Z - 2, M.cream]]) { const P = at(x, z); add(new THREE.BoxGeometry(1.1, 0.9, 1.1), c, 0, 0.45, 0, 0.4, P); }
  }

  /** Işınlanma anında platform parlar */
  flash() { this.flashT = 1.2; }

  update(dt) {
    this.t += dt;
    for (const f of this.anim) f(this.t, dt);
  }
}
