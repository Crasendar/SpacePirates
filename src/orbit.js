import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

// Yörünge mekaniği: gezegenin yerçekimi (Newton), atmosfer ve yörünge elemanları.
// Gezegen küçük (1000 m). Gerçek ters-kare yerçekimi bu ölçekte yükseklerde çok zayıf kalır (süzülme hissi),
// bu yüzden yerçekimi uzaklıkla daha yavaş azalır: g = g0 · (R/r)^G_EXP. G_EXP = 1'de dairesel yörünge hızı
// her yükseklikte ~89 m/s; (sayılar 1600 m'lik eski gezegen içindi). Yörünge elemanları sayısal hesaplanır.

// Gök cisimleri: fizik her zaman "etkin" cismin merkezinde (dünya başlangıç noktası) hesaplanır.
// Aya yaklaşınca etkin cisim ay olur (çekim alanları birbirine eklenmez, sırayla geçilir).
export const HOME_BODY = { id: 'home', name: 'Gezegen', R: 1000, g: 9.81, gExp: 0.45, thin: 1200, top: 1500, soiAlt: 3400, air: true, park: 1700, fallKmh: 400, escKmh: 900, captureV: 900 / 3.6 };
// Ay: havasız; "atmosfer" sınırı (100 m) yalnızca inişte araçların yakın-yer moduna geçtiği yükseklik
export const MOON_BODY = { id: 'moon', name: 'Ay', R: 220, g: 6.5, gExp: 0.45, thin: 0, top: 500, low: 475, soiAlt: 1900, air: false, park: 300, fallKmh: 300, escKmh: 700, fallK: 1.2, fallMin: 10, fallMax: 40, captureV: 700 / 3.6 };

// Etkin cismin değerleri (canlı bağlar: içe aktaran modüller her zaman güncel değeri görür)
export let BODY = null;
export let PLANET_R = 1000;
export let SURFACE_G = 9.81;
export let G_EXP = 0.45;      // yerçekiminin uzaklıkla azalma üssü (2 = Newton)
export let ATMO_THIN = 1200;  // hava bu yükseklikten (m) itibaren incelir: sürtünme efekti katmanı, motorlar güç kaybeder
export let ATMO_LOW = 1475; // inerken yörünge kuralının bittiği irtifa (Ay'da çok daha alçak: kural üstte başlar, altta biter)
export let ATMO_TOP = 1500;  // atmosferin sonu: üstünde sürtünme yok, gök kararır
export let HAS_AIR = true;
// Yörünge kuralı (Space Agency tarzı, dairesel): hız irtifaya bağlı değildir. Uzayda (atmosfer üstü, çekim alanı içi):
//   yatay hız < FALL_V  → alçalır (ne kadar yavaşsa o kadar hızlı); hız geri gelince o irtifada dairesel döner
//   FALL_V … ESC_V      → kararlı dairesel yörünge (irtifa sabit; gaz vermek irtifayı değiştirmez)
//   ≥ ESC_V             → yörüngeden çıktı: o anki doğrultusunda düz gider
// Dışa/içe itki (burun gezegenden dışarı + gaz, ya da dikey iticiler) itildiği sürece irtifayı değiştirir; itki
// kesilince radyal hız kısa sürede söner (yeni irtifada dairesel).
export let FALL_V = 400 / 3.6, ESC_V = 900 / 3.6;
const RADIAL_TAU = 0.6;   // s: itki yokken radyal hızın hedefe oturma süresi
let FALL_K = 0.5, FALL_MIN = 0, FALL_MAX = Infinity; // alçalma hızı = FALL_MIN + FALL_K × (FALL_V − hız), en çok FALL_MAX (m/s; cisme göre)
const FALL_A = 8;         // itki sürerken düşme ivmesi (hız 0'da; hız açığıyla orantılı)
const PUSH_MIN = 0.3;     // m/s²: bundan büyük radyal itki "itiliyor" sayılır

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Havanın yoğunluğu (deniz seviyesinde 1, atmosfer sonunda 0). */
export function airDensity(alt) {
  if (!HAS_AIR || alt >= ATMO_TOP) return 0;
  // Üst atmosferde ince ama etkili hava (taban 0,06): yörüngesi atmosfere değen araç yavaşlar ve düşer
  return Math.max(Math.exp(-Math.max(0, alt) / 220), 0.06) * (1 - smooth(ATMO_THIN, ATMO_TOP, alt));
}
/** Havayla çalışan motorların (pervane, jet, rotor) verebildiği güç oranı. */
export function airThrust(alt) { return HAS_AIR ? 1 - smooth(ATMO_THIN, ATMO_TOP, alt) : 0; }
/** 0 = atmosfer içi, 1 = uzay (gökyüzü rengi, sis, yıldızlar için). */
export function spaceFactor(alt) { return HAS_AIR ? smooth(ATMO_THIN, ATMO_TOP, alt) : 1; }

/** Yerçekimi ivmesi (out'a yazılır). */
// Çekim alanı (SOI): içinde yerçekimi yavaş azalır (oynanış için), dışında daha hızlı (1/r³) azalarak
// sonsuza kadar sürer. Böylece uzaktan yaklaşan araç gezegene doğru çekilir ve yanından eğrilerek geçer;
// en yakın noktada yavaşlarsa yakalanıp yörüngeye girer. Kaçış = sonsuza gidebilecek enerji; dış bölge hızlı
// söndüğü için kaçış hızı yörünge hızının ~1,5 katıdır (kolay çıkış).
export let SOI_ALT = 3400;                   // çekim alanının sınırı (deniz seviyesinden, m)
const OUT_EXP = 3;                           // sınırın dışında g ∝ 1/r^OUT_EXP
export let R_SOI = PLANET_R + SOI_ALT;
const powPhi = (r) => {
  if (G_EXP === 1) return SURFACE_G * PLANET_R * Math.log(r / PLANET_R);
  const k = 1 - G_EXP;
  return SURFACE_G * Math.pow(PLANET_R, G_EXP) * (Math.pow(r, k) - Math.pow(PLANET_R, k)) / k;
};
let G_SOI = 0, PHI_SOI = 0;                  // sınırda g ve potansiyel (iki bölge burada birleşir)
export let PHI_INF = 0;                      // sonsuzdaki potansiyel
/** Etkin gök cismini değiştir (fizik, atmosfer ve yörünge hesapları bu cisme göre yapılır). */
export function setBody(b) {
  if (b === BODY) return;
  BODY = b;
  PLANET_R = b.R; SURFACE_G = b.g; G_EXP = b.gExp; ATMO_THIN = b.thin; ATMO_TOP = b.top; ATMO_LOW = b.low ?? b.top - 25; HAS_AIR = b.air;
  SOI_ALT = b.soiAlt; R_SOI = PLANET_R + SOI_ALT;
  FALL_V = b.fallKmh / 3.6; ESC_V = b.escKmh / 3.6;
  FALL_K = b.fallK ?? 0.5; FALL_MIN = b.fallMin ?? 0; FALL_MAX = b.fallMax ?? Infinity;
  G_SOI = SURFACE_G * Math.pow(PLANET_R / R_SOI, G_EXP);
  PHI_SOI = powPhi(R_SOI);
  PHI_INF = PHI_SOI; // küre dışında çekim yok: sınıra ulaşan kurtulur
}
setBody(HOME_BODY);
export function gravity(p, out) {
  const r = p.length();
  return out.copy(p).multiplyScalar(-gAt(r) / r);
}
/** r uzaklığında yerçekimi ivmesinin büyüklüğü */
export const gAt = (r) => (r <= R_SOI ? SURFACE_G * Math.pow(PLANET_R / r, G_EXP) : 0); // çekim alanı küresinin dışında çekim yok
/** Yerçekimi potansiyeli (yüzeyde 0) */
export function phi(r) {
  return r <= R_SOI ? powPhi(r) : PHI_SOI;
}
/** Bu konum ve hızla araç gezegenin çekiminden kurtulur mu (sonsuza gidecek enerji) */
const _ub = new THREE.Vector3();
/**
 * Araç çekim alanı küresinden çıkıp gidecek mi. Küre dışında çekim olmadığından: içerideyken sınıra ulaşacak
 * enerji (yatay hızın "dönme payı" dahil) yeterli mi; dışarıdayken küreye geri girmeyecek bir doğrultuda mı.
 */
export function unbound(pos, vel, st = null) {
  const r = pos.length();
  if (st && st.escaped && r <= R_SOI) return true; // yörüngeden çıkmış: doğrultusunda gidiyor
  const L2 = _ub.crossVectors(pos, vel).lengthSq();
  if (r > R_SOI) return vel.dot(pos) >= 0 || L2 / Math.max(1e-9, vel.lengthSq()) > R_SOI * R_SOI;
  const vr = vel.dot(_ub.copy(pos).divideScalar(r));
  return Math.sqrt(Math.max(0, vel.lengthSq() - vr * vr)) >= ESC_V; // yörüngeden çıkmış (kaçış hızında)
}

const _o1 = new THREE.Vector3(), _o2 = new THREE.Vector3();
/**
 * Uzayda bir alt adım (yörünge kuralı, yukarıya bak). a: o adımdaki itki ivmesi (dünya) ya da null.
 * Atmosfer içinde çağrılmaz (orada gerçek yerçekimi ve hava var). Döner: 'void' | 'escape' | 'fall' | 'stable'
 */
export function orbitStep(p, v, h, a = null, st = null) {
  if (a) v.addScaledVector(a, h);
  const r = p.length();
  if (r > R_SOI) { if (st) st.escaped = false; p.addScaledVector(v, h); return 'void'; }
  // Yörüngeden çıkmış araç (st.escaped) hızı kaçış hızının altına düşene kadar o doğrultuda düz gider
  if (st && st.escaped) {
    if (v.length() >= ESC_V * 0.97) { p.addScaledVector(v, h); return 'escape'; }
    st.escaped = false;
  }
  const U = _o1.copy(p).divideScalar(r);
  let vr = v.dot(U);
  const vt = _o2.copy(v).addScaledVector(U, -vr);
  let s = vt.length();
  const sp = v.length();
  if (sp >= ESC_V) { if (st) st.escaped = true; p.addScaledVector(v, h); return 'escape'; }
  const mode = s < FALL_V ? 'fall' : 'stable';
  const goal = mode === 'fall' ? -Math.min(FALL_MAX, FALL_MIN + FALL_K * (FALL_V - s)) : 0;
  // Bilinçli dışa/içe itki: gidiş yönündeki gazın radyal payı sayılmaz (pro kilitliyken gaz irtifayı şişirmesin)
  const aR = a ? a.dot(U) - (sp > 1 ? (a.dot(v) / sp) * (vr / sp) : 0) : 0;
  const vr0 = vr;
  if (Math.abs(aR) < PUSH_MIN) vr += (goal - vr) * (1 - Math.exp(-h / RADIAL_TAU)); // itki yok: radyal hız hedefine oturur
  else if (mode === 'fall') vr -= FALL_A * (1 - s / FALL_V) * h;                      // itilirken de yavaşsa düşer
  // Dikey hız sönerken toplam hız korunur (düz tırmanıştan sonra gaz kesilince aynı hızla dairesel yörünge)
  if (Math.abs(vr) < Math.abs(vr0)) s = Math.sqrt(s * s + vr0 * vr0 - vr * vr);
  // Dairesel ilerleme: yatay hız korunur, yönü yeni konumda yine yatay olur (yörünge düzlemi değişmez)
  const r2 = Math.max(1, r + vr * h);
  p.addScaledVector(vt, h).setLength(r2);
  U.copy(p).divideScalar(r2);
  if (s > 1e-6) vt.addScaledVector(U, -vt.dot(U)).setLength(s);
  v.copy(vt).addScaledVector(U, vr);
  return mode;
}

/** Dairesel yörünge hızı. */
// Kalkış düzlemi normali: pistten düz kalkışın yörünge düzlemi (main.js pist kurulunca belirler).
export const SPACE_N = new THREE.Vector3(0, 1, 0);

/** Örnek kararlı yörünge hızı (bandın ortası; hız irtifaya bağlı değil) */
export const circularSpeed = () => (FALL_V + ESC_V) / 2;
/** Kaçış hızı: yatay hız bunu geçince yörüngeden çıkılır */
export const escapeSpeed = (r) => (r >= R_SOI ? 0 : ESC_V);
/** Düşme sınırı: yatay hız bunun altındaysa araç alçalır */
export function fallSpeed() { return FALL_V; }

const _h = new THREE.Vector3(), _e = new THREE.Vector3(), _t = new THREE.Vector3(), _pv = new THREE.Vector3();
const _bu0 = new THREE.Vector3(), _bu1 = new THREE.Vector3(), _bq = new THREE.Quaternion();
const _bp = new THREE.Vector3(), _bv = new THREE.Vector3(), _ba = new THREE.Vector3(), _bn = new THREE.Vector3(), _bd = new THREE.Vector3();
/**
 * Konum ve hızdan yörünge elemanları.
 * Döner: { e, a, ap, pe (deniz seviyesinden yükseklik, m), period (s, kapalıysa), closed, plane basis P/Q, p }
 */
export function elements(pos, vel, R = PLANET_R, st = null) {
  const r = pos.length();
  const U = _t.copy(pos).divideScalar(r);
  const vr = vel.dot(U), s = Math.sqrt(Math.max(0, vel.lengthSq() - vr * vr));
  const mode = r > R_SOI ? 'void' : vel.length() >= ESC_V || (st && st.escaped) ? 'escape' : s < FALL_V ? 'fall' : 'stable';
  const alt = r - R;
  _h.crossVectors(pos, vel);
  const P = new THREE.Vector3().copy(pos).normalize();
  const Q = _h.lengthSq() < 1e-6 ? new THREE.Vector3() : new THREE.Vector3().crossVectors(_e.copy(_h).normalize(), P).normalize();
  const closed = mode === 'stable' || mode === 'fall';
  return {
    mode, e: 0, a: r, p: 0, P, Q, closed, speed: s,
    pe: mode === 'fall' ? -R : alt, ap: closed ? alt : Infinity,
    period: closed && s > 1 ? (2 * Math.PI * r) / s : Infinity,
    pos: pos.clone(), vel: vel.clone(), // yörünge çizgisi bundan çizilir
  };
}

/**
 * Tahmini yörünge çizgisi. Gezegenin içinde kalan kısmı gezegen zaten örter (derinlik testi).
 */
export class OrbitLine {
  constructor(scene, color = 0x7fe3ff) {
    this.N = 640;
    this.pts = new Float32Array(this.N * 3);
    this.geo = new LineGeometry();
    this.geo.setPositions(this.pts);
    // Kalın, ekranda sabit genişlikte çizgi (piksel); gezegenin arkasında kalan kısmı gizlenir
    this.mat = new LineMaterial({ color, linewidth: 3.5, transparent: true, opacity: 0.95, fog: false, depthWrite: false, worldUnits: false });
    this.mat.resolution.set(window.innerWidth, window.innerHeight);
    addEventListener('resize', () => this.mat.resolution.set(window.innerWidth, window.innerHeight));
    this.line = new Line2(this.geo, this.mat);
    this.line.frustumCulled = false;
    this.line.visible = false;
    this.line.renderOrder = 4;
    scene.add(this.line);
    this.vehMark = this._marker(0xffffff); // yörünge görünümünde aracın yeri
    scene.add(this.vehMark);
    // İşaret etiketleri (ad + irtifa): ekranda sabit boyutlu, her şeyin önünde çizilen yazı
    // Tam gaz tahmini: şimdi gazı köklersen izleyeceğin yol ve yörüngeyi terk edeceğin (kaçış) nokta
    this.BN = 400;
    this.bpts = new Float32Array(this.BN * 3);
    this.bgeo = new LineGeometry();
    this.bgeo.setPositions(this.bpts);
    this.bmat = new LineMaterial({ color: 0xff6ad5, linewidth: 2.2, transparent: true, opacity: 0.8, fog: false, depthWrite: false, worldUnits: false, dashed: true, dashSize: 14, gapSize: 9 });
    this.bmat.resolution.copy(this.mat.resolution);
    addEventListener('resize', () => this.bmat.resolution.set(window.innerWidth, window.innerHeight));
    this.bline = new Line2(this.bgeo, this.bmat);
    this.bline.frustumCulled = false;
    this.bline.visible = false;
    this.bline.renderOrder = 4;
    this.escMark = this._marker(0xff6ad5);
    this.escLabel = this._label('Kaçış', '#ff9ae4');
    scene.add(this.bline, this.escMark, this.escLabel);
    this.burn = null; // son tahmin: { t (s), dist (m) } ya da null
  }

  /**
   * Tam gaz tahmini (anlık): araç şu andan itibaren tam gaz verirse (gaz açılma süresi dahil) hangi anda ve
   * nerede gezegenin çekiminden kurtulur. Burun yönü: C kilidi açıksa hız yönü (ya da tersi), değilse şu anki
   * burun yönü yerel ufka göre sabit tutulur. veh: araç ya da null (gizle).
   */
  updateBurn(veh, camPos) {
    const L = this.bline;
    L.visible = this.escMark.visible = this.escLabel.visible = false;
    this.burn = null;
    if (!veh || !veh.inSpace || !veh.spaceAcc || unbound(veh.position, veh.velocity, veh.space)) return; // zaten kaçıyorsa gösterilmez
    const p = _bp.copy(veh.position), v = _bv.copy(veh.velocity), a = _ba;
    const nose = _bn.set(0, 0, -1).applyQuaternion(veh.quat);
    const lock = veh.space && veh.space.lock;
    const acc = veh.spaceAcc, rate = veh.spaceThrottleRate || 1;
    let thr = veh.throttle || 0, t = 0, esc = -1, n = 0;
    const bst = { escaped: false };
    const h = 0.1, every = Math.max(1, Math.round(0.6 / h)), T = 240;
    const pts = this.bpts;
    for (let i = 0; t < T; i++) {
      if (i % every === 0 && n < this.BN) { pts[n * 3] = p.x; pts[n * 3 + 1] = p.y; pts[n * 3 + 2] = p.z; n++; }
      if (bst.escaped || p.length() > R_SOI) { esc = t; break; }
      if (p.length() < PLANET_R + ATMO_LOW) break; // atmosfere iniyor (yörünge kuralı biter)
      thr = Math.min(1, thr + rate * h);
      const dir = lock ? _bd.copy(v).normalize().multiplyScalar(lock === 'retro' ? -1 : 1) : nose;
      _bu0.copy(p).normalize();
      orbitStep(p, v, h, a.copy(dir).multiplyScalar(acc * thr), bst);
      // Araçlar gibi: kilitsiz burun yerel ufka göre sabit kalır (gezegenin etrafında dönerken onunla döner)
      if (!lock) nose.applyQuaternion(_bq.setFromUnitVectors(_bu0, _bu1.copy(p).normalize()));
      t += h;
    }
    if (esc < 0) return;
    if (n < this.BN) { pts[n * 3] = p.x; pts[n * 3 + 1] = p.y; pts[n * 3 + 2] = p.z; n++; }
    for (let i = n; i < this.BN; i++) { pts[i * 3] = p.x; pts[i * 3 + 1] = p.y; pts[i * 3 + 2] = p.z; }
    this.bgeo.setPositions(pts);
    L.computeLineDistances();
    L.visible = true;
    const m = this.escMark;
    m.position.copy(p);
    m.scale.setScalar(Math.max(1.5, p.distanceTo(camPos) * 0.014));
    m.visible = true;
    this.escLabel.userData.name = 'Kaçış';
    this._setLabelText(this.escLabel, p, `${Math.ceil(esc)} sn`);
    this.burn = { t: esc, alt: p.length() - PLANET_R };
  }

  _label(name, color) {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 64;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false, sizeAttenuation: false }));
    s.center.set(-0.06, 0.5); // işaretin sağına
    s.scale.set(0.25, 0.0625, 1);
    s.renderOrder = 6;
    s.frustumCulled = false;
    s.visible = false;
    s.userData = { cv, tex, name, color, text: '' };
    return s;
  }

  _setLabel(s, at, alt) {
    this._setLabelText(s, at, Math.abs(alt) >= 1000 ? (alt / 1000).toFixed(2) + ' km' : Math.round(alt) + ' m');
  }

  _setLabelText(s, at, text) {
    s.position.copy(at);
    s.visible = true;
    const u = s.userData;
    if (text === u.text) return;
    u.text = text;
    const c = u.cv.getContext('2d');
    c.clearRect(0, 0, 256, 64);
    c.fillStyle = 'rgba(10, 12, 18, 0.7)';
    c.strokeStyle = u.color;
    c.lineWidth = 2;
    c.beginPath(); c.roundRect(2, 8, 252, 48, 8); c.fill(); c.globalAlpha = 0.6; c.stroke(); c.globalAlpha = 1;
    c.fillStyle = u.color;
    c.textBaseline = 'middle';
    c.font = '600 22px system-ui, sans-serif';
    c.fillText(u.name, 14, 33);
    const w = c.measureText(u.name).width;
    c.font = '700 24px system-ui, sans-serif';
    c.fillStyle = '#ffffff';
    c.fillText(text, 14 + w + 10, 33);
    u.tex.needsUpdate = true;
  }

  /** Yörünge görünümünde aracı işaretle (at: konum ya da null) */
  showVehicle(at, camPos) {
    const m = this.vehMark;
    m.visible = !!at;
    if (!at) return;
    m.position.copy(at);
    m.scale.setScalar(Math.max(2, at.distanceTo(camPos) * 0.016));
  }

  _marker(color) {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color, fog: false }));
    m.visible = false;
    return m;
  }

  /** el: elements() sonucu; show: çizilsin mi; camPos: işaretlerin ekranda okunur boyutu için */
  update(el, show, camPos) {
    const L = this.line;
    L.visible = !!(show && el && el.Q.lengthSq() > 0);
    if (!L.visible) return;
    const N = this.N, pts = this.pts;
    // Yolu sayısal olarak ileri hesapla. Adım, uzaklığa göre ayarlanır: gezegene yakın kısım ince, uzak kısım
    // seyrek örneklenir (pürüzsüz eğri). Kapalı yörüngede tek tur (360°), açık yolda belli bir uzaklığa kadar,
    // çarpma rotasında yere değene kadar çizilir.
    const p = _t.copy(el.pos), v = _e.copy(el.vel);
    const r0 = p.length();
    const rLim = el.closed ? Infinity : Math.max(2 * r0, 2.5 * R_SOI);
    const prev = _pv.copy(p);
    const lst = { escaped: el.mode === 'escape' };
    let swept = 0, hit = false, count = 0;
    for (let i = 0; i < N; i++) {
      pts[i * 3] = p.x; pts[i * 3 + 1] = p.y; pts[i * 3 + 2] = p.z;
      count = i + 1;
      const r = p.length();
      if (r < PLANET_R + ATMO_LOW + 23) { hit = true; break; } // atmosfere iniyor: çizgi burada biter
      if (r > rLim || (el.closed && swept >= Math.PI * 2)) break;
      const sp = Math.max(1, v.length());
      const h = Math.min(20, (r * 0.012) / sp) / 4;
      for (let s = 0; s < 4; s++) orbitStep(p, v, h, null, lst);
      swept += prev.angleTo(p);
      prev.copy(p);
    }
    for (let i = count; i < N; i++) { pts[i * 3] = p.x; pts[i * 3 + 1] = p.y; pts[i * 3 + 2] = p.z; }
    this.geo.setPositions(pts);
    // Renk: kararlı yörünge mavi, atmosfere/yere inen kırmızı, kaçış (açık yol) turuncu
    const color = hit || el.mode === 'fall' ? 0xff6a50 : el.mode === 'stable' ? 0x7fe3ff : 0xffae3c;
    this.mat.color.setHex(color);
  }
}

// ---------------------------------------------------------------------------
// Uzay uçuşu (gemi ve jetler için ortak): atmosfer sınırı, yörüngeye oturma, eylemsizlikli dönüş
// ---------------------------------------------------------------------------
const SPIN_ACC = { pitch: 0.9, yaw: 0.55, roll: 1.6 }; // kumandanın dönüş ivmesi (rad/s²)
const SPIN_MAX = 2.5;                              // en hızlı dönüş (rad/s)

const _s1 = new THREE.Vector3(), _s2 = new THREE.Vector3(), _sq = new THREE.Quaternion(), _sm = new THREE.Matrix4();

/**
 * Bir aracın uzay durumu. Araçta: position, velocity, quat, onAtmosphere(çıkış: bool) kullanılır.
 */
export class SpaceState {
  constructor() {
    this.inSpace = false;
    this.capture = 0;                    // > 0: yörüngeye oturuluyor (kalan süre)
    this.spin = new THREE.Vector3();     // yerel dönüş hızı (x burun, y sapma, z yatış), rad/s
    this.lock = null;                    // C ile: 'pro' (burun gidiş yönünde) | 'retro' (tersinde) | 'dir' (lockDir yönünde, otopilot) | null
    this.lockDir = new THREE.Vector3(0, 0, -1);
  }

  reset() { this.escaped = false; this.inSpace = false; this.capture = 0; this.spin.set(0, 0, 0); this.lock = null; }

  /** C tuşu: kilitsiz/geri → gidiş yönü, gidiş yönü → geri yön */
  cycleLock() { this.lock = this.lock === 'pro' ? 'retro' : 'pro'; return this.lock; }

  /**
   * Burnu hız vektörüne (yörünge çizgisinin teğetine) ya da tersine çevirip orada tutar; karın gezegene bakar.
   * Hızlıca oturur (~1 s) ve dönüşü durdurur.
   */
  holdLock(quat, p, v, dt) {
    if (v.lengthSq() < 0.25) return;
    const f = this.lock === 'dir' ? _s2.copy(this.lockDir).normalize() : _s2.copy(v).normalize();
    if (this.lock === 'retro') f.negate();
    const up = _s1.copy(p).normalize();
    const r = new THREE.Vector3().crossVectors(f, up);
    if (r.lengthSq() < 1e-6) r.set(1, 0, 0).applyQuaternion(quat); // tam dikey giderken: yan ekseni koru
    r.normalize();
    const u = new THREE.Vector3().crossVectors(r, f).normalize();
    _sm.makeBasis(r, u, f.clone().negate());
    quat.slerp(_sq.setFromRotationMatrix(_sm), 1 - Math.exp(-4 * dt)).normalize();
    this.spin.set(0, 0, 0);
  }

  /**
   * Atmosfer sınırını denetler. Çıkışta (yukarı giderken) yörüngeye oturma başlar.
   * Döner: 'exit' | 'enter' | null
   */
  boundary(veh, seaLevel) {
    const p = veh.position, alt = p.length() - seaLevel;
    if (!this.inSpace && alt > ATMO_TOP) {
      this.inSpace = true;
      if (veh.onAtmosphere) veh.onAtmosphere(true);
      return 'exit';
    }
    if (this.inSpace && alt < ATMO_LOW) {
      this.inSpace = false;
      this.capture = 0;
      this.lock = null;
      if (veh.onAtmosphere) veh.onAtmosphere(false);
      return 'enter';
    }
    return null;
  }

  /**
   * Uzayda dönüş: sürtünme yok, kumanda dönüşü hızlandırır ve dönüş bırakınca sürer.
   * stabilize (R): dengeleme iticileri dönüşü durdurur.
   */
  rotate(quat, dt, pitchIn, yawIn, rollIn, stabilize) {
    const w = this.spin;
    w.x += pitchIn * SPIN_ACC.pitch * dt;
    w.y += -yawIn * SPIN_ACC.yaw * dt;
    w.z += -rollIn * SPIN_ACC.roll * dt;
    if (stabilize) w.multiplyScalar(Math.exp(-2.5 * dt));
    if (w.length() > SPIN_MAX) w.setLength(SPIN_MAX);
    if (w.lengthSq() < 1e-10) return;
    // Gövde eksenlerinde dönüş (küçük adımda eksen-açı)
    const ang = w.length() * dt;
    quat.multiply(_sq.setFromAxisAngle(_s1.copy(w).normalize(), ang)).normalize();
  }

  /**
   * Uzayda bir fizik alt adımı: yerçekimi + itki (burun yönünde) + yörüngeye oturma + yerçekimi alanı sınırı.
   * Dönüş ve yön değişmeden kalır (eylemsizlik).
   */
  step(p, v, quat, h, thrustAcc, extA = null) {
    const a = _s1.set(0, 0, 0);
    if (thrustAcc) a.addScaledVector(_s2.set(0, 0, -1).applyQuaternion(quat), thrustAcc);
    if (extA) a.add(extA);
    this.mode = orbitStep(p, v, h, a, this);
  }

  /** Uzayda kumandaya dokunulmazsa burun yavaşça yörünge yönüne (ya da tersine), karın gezegene döner. */
  alignPrograde(quat, p, v, dt) {
    if (v.lengthSq() < 1) return;
    const up = _s1.copy(p).normalize();
    const f = _s2.copy(v).addScaledVector(up, -v.dot(up)).normalize();
    // Burun gidiş yönünün tersine yakınsa geri yöne kilitlenir (yavaşlama / iniş yanması için)
    if (new THREE.Vector3(0, 0, -1).applyQuaternion(quat).dot(f) < 0) f.negate();
    const r = new THREE.Vector3().crossVectors(f, up).normalize();
    _sm.makeBasis(r, up, f.clone().negate());
    quat.slerp(_sq.setFromRotationMatrix(_sm), 1 - Math.exp(-1.5 * dt));
    this.spin.multiplyScalar(Math.exp(-3 * dt));
  }
}
