import * as THREE from 'three';

// M ile açılan dünya haritası: gezegenin tamamı, eşdikdörtgen (enlem/boylam) izdüşümle.
// Renkler arazinin biyomlarından, gölgeler yükseklik farkından gelir. İlk açılışta bir kez çizilir.
// Üzerinde: oyuncu (bakış yönünü gösteren ok), uçak ve pist.

const W = 720, H = 360;
const NW = 180, NH = 90; // gece maskesinin çözünürlüğü
const POLE = new THREE.Vector3(0, 1, 0);

const _e = new THREE.Vector3(), _n = new THREE.Vector3(), _af = new THREE.Vector3();

/** Birim yön -> harita koordinatı (0..1) */
function toMap(d) {
  const lat = Math.asin(Math.max(-1, Math.min(1, d.y)));
  const lon = Math.atan2(-d.z, d.x); // -z: yüzeyde kuzeye bakarken doğu sağda kalsın
  return { x: (lon + Math.PI) / (Math.PI * 2), y: (Math.PI / 2 - lat) / Math.PI };
}

/** Dünya yönündeki bir vektörün haritadaki açısı (kuzey = yukarı, saat yönünde). */
function mapAngle(up, dir) {
  _e.set(up.z, 0, -up.x); // doğu (boylam artış yönü)
  if (_e.lengthSq() < 1e-8) _e.set(1, 0, 0);
  _e.normalize();
  _n.crossVectors(up, _e); // kuzey
  return Math.atan2(dir.dot(_e), dir.dot(_n));
}

export class WorldMap {
  /** moon: true ise ay haritası (pist/uçak yok; üs işareti var). İki harita aynı ekranı paylaşır. */
  constructor(planet, { moon = false } = {}) {
    this.planet = planet;
    this.moon = moon;
    this.marks = []; // { dir, label }: haritada etiketli noktalar
    this.el = document.getElementById('map-screen');
    this.canvas = document.getElementById('map-canvas');
    this.canvas.width = W * 2; // yakınlaştırınca arazi yumuşak büyüsün
    this.canvas.height = H * 2;
    // Yakınlaştırma (fare tekerleği): zoom 1 = tüm gezegen; yakınken görünüm oyuncuyu izler
    this.zoom = 1; this.vx = 0.5; this.vy = 0.5;
    this.shifted = document.createElement('canvas'); // oyuncu boylamı ortada olacak şekilde kaydırılmış harita
    this.shifted.width = W; this.shifted.height = H;
    this.overlay = document.getElementById('map-overlay');
    this.overlay.width = W * 2;
    this.overlay.height = H * 2;
    this.trail = [];      // geçilen yol (birim yönler)
    this._trailTimer = 0;
    this.planeEl = document.getElementById('map-plane');
    this.sunEl = document.getElementById('map-sun');
    // Gece gölgesi: düşük çözünürlüklü maske, büyütülüp yumuşak kenarla çizilir
    this.night = document.createElement('canvas');
    this.night.width = NW;
    this.night.height = NH;
    this.nightImg = this.night.getContext('2d').createImageData(NW, NH);
    this.runwayEl = document.getElementById('map-runway');
    this.isOpen = false;
    this.drawn = false;
    this.shift = 0; // harita açılışta oyuncunun boylamına göre yatay kaydırılır (oyuncu ortada)
    this.base = document.createElement('canvas');
    this.base.width = W;
    this.base.height = H;
  }

  _draw() {
    const P = this.planet;
    const heights = new Float32Array(W * H);
    const d = new THREE.Vector3();
    for (let y = 0; y < H; y++) {
      const lat = Math.PI / 2 - ((y + 0.5) / H) * Math.PI;
      for (let x = 0; x < W; x++) {
        const lon = ((x + 0.5) / W) * Math.PI * 2 - Math.PI;
        d.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon));
        heights[y * W + x] = P.heightAt(d.x, d.y, d.z);
      }
    }
    const ctx = this.base.getContext('2d');
    const img = ctx.createImageData(W, H);
    const col = new THREE.Color();
    const deep = new THREE.Color(0x1d3f5c), shallow = new THREE.Color(0x4a8fb0);
    for (let y = 0; y < H; y++) {
      const lat = Math.PI / 2 - ((y + 0.5) / H) * Math.PI;
      for (let x = 0; x < W; x++) {
        const lon = ((x + 0.5) / W) * Math.PI * 2 - Math.PI;
        const h = heights[y * W + x];
        if (h < 0 && !this.moon) {
          col.lerpColors(shallow, deep, Math.min(1, -h / 25));
        } else {
          d.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon));
          P._faceColor(col, h, 1, d.x, d.y, d.z);
          // Tepe gölgesi: kuzeybatıdan ışık
          const hw = heights[y * W + ((x - 1 + W) % W)], he = heights[y * W + ((x + 1) % W)];
          const hn = heights[Math.max(0, y - 1) * W + x], hs = heights[Math.min(H - 1, y + 1) * W + x];
          const shade = 1 + Math.max(-0.35, Math.min(0.35, ((hw - he) + (hn - hs)) * 0.06));
          col.multiplyScalar(shade);
        }
        col.convertLinearToSRGB();
        const i = (y * W + x) * 4;
        img.data[i] = Math.min(255, col.r * 255);
        img.data[i + 1] = Math.min(255, col.g * 255);
        img.data[i + 2] = Math.min(255, col.b * 255);
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.drawn = true;
  }

  /** Kaydırılmış harita koordinatı (0..1) -> görünüm (0..1), yakınlaştırmaya göre */
  _view(u, v) { return { x: (u - this.vx) * this.zoom + 0.5, y: (v - this.vy) * this.zoom + 0.5 }; }

  _place(el, dir) {
    const m = toMap(dir);
    const p = this._view((((m.x - this.shift) % 1) + 1) % 1, m.y);
    el.style.left = `${p.x * 100}%`;
    el.style.top = `${p.y * 100}%`;
    el.style.visibility = p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1 ? 'hidden' : '';
  }

  /** Fare tekerleği: dir < 0 yakınlaştır, > 0 uzaklaştır (dir: adım sayısı) */
  zoomBy(dir) {
    this.zoom = Math.min(24, Math.max(1, this.zoom * 1.35 ** -dir)); // aynı karedeki her tekerlek adımı sayılır
    if (this.zoom < 1.02) this.zoom = 1;
  }

  /** Görünüm merkezini oyuncuya getirir (haritanın dışına taşmadan) ve araziyi bu görünümle çizer */
  _setView(up) {
    const m = toMap(up);
    const u = (((m.x - this.shift) % 1) + 1) % 1, h = 0.5 / this.zoom;
    this.vx = Math.min(1 - h, Math.max(h, u));
    this.vy = Math.min(1 - h, Math.max(h, m.y));
    const key = `${this.zoom.toFixed(3)}|${this.vx.toFixed(5)}|${this.vy.toFixed(5)}`;
    if (key === this._viewKey) return;
    this._viewKey = key;
    const ctx = this.canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.shifted, (this.vx - h) * W, (this.vy - h) * H, W / this.zoom, H / this.zoom, 0, 0, W * 2, H * 2);
  }

  /** center: haritanın ortasına gelecek yön (oyuncu ya da uçak). */
  open(center) {
    this.isOpen = true;
    document.getElementById('map-title').textContent = this.moon ? 'Ay Haritası' : 'Harita';
    document.getElementById('map-legend-home').classList.toggle('hidden', this.moon);
    document.getElementById('map-legend-moon').classList.toggle('hidden', !this.moon);
    this._viewKey = null;
    this.el.classList.remove('hidden');
    if (!this.drawn) this._draw(); // ~yarım saniye, yalnızca ilk açılışta
    this.shift = toMap(center).x - 0.5;
    const px = Math.round((((this.shift % 1) + 1) % 1) * W);
    const ctx = this.shifted.getContext('2d');
    ctx.drawImage(this.base, -px, 0);
    ctx.drawImage(this.base, W - px, 0);
    this._viewKey = null;
    this._setView(center);
  }

  close() {
    this.isOpen = false;
    this.el.classList.add('hidden');
  }

  /** Her kare (harita kapalıyken de): geçilen yolu kaydet. */
  record(dt, pos) {
    this._trailTimer += dt;
    if (this._trailTimer < 0.5) return;
    this._trailTimer = 0;
    this.trail.push(pos.clone().normalize());
    if (this.trail.length > 360) this.trail.shift(); // son ~3 dakika
  }

  _px(dir) {
    const m = toMap(dir);
    const p = this._view((((m.x - this.shift) % 1) + 1) % 1, m.y);
    return { x: p.x * W * 2, y: p.y * H * 2 };
  }

  /** Güneşin yönüne göre gece olan bölgeleri karartır (her kare: değişim anlık görünür). */
  _drawNight(ctx, sunDir) {
    const data = this.nightImg.data;
    for (let y = 0; y < NH; y++) {
      const lat = Math.PI / 2 - ((y + 0.5) / NH) * Math.PI;
      const cl = Math.cos(lat), sl = Math.sin(lat);
      for (let x = 0; x < NW; x++) {
        const lon = (((x + 0.5) / NW + this.shift) % 1) * Math.PI * 2 - Math.PI;
        const elev = cl * Math.cos(lon) * sunDir.x + sl * sunDir.y - cl * Math.sin(lon) * sunDir.z;
        // elev > 0.1: gündüz, -0.1..0.1: alacakaranlık, altı: gece
        const n = Math.min(1, Math.max(0, (0.1 - elev) / 0.2));
        const dusk = Math.max(0, 1 - Math.abs(elev) / 0.1) * 0.5; // gün doğumu/batımı turuncu şeridi
        const i = (y * NW + x) * 4;
        data[i] = 10 + 190 * dusk;
        data[i + 1] = 16 + 70 * dusk;
        data[i + 2] = 48 - 20 * dusk;
        data[i + 3] = 255 * Math.max(n * n * (3 - 2 * n) * 0.62, dusk * 0.35);
      }
    }
    this.night.getContext('2d').putImageData(this.nightImg, 0, 0);
    ctx.imageSmoothingEnabled = true;
    const h = 0.5 / this.zoom;
    ctx.drawImage(this.night, (this.vx - h) * NW, (this.vy - h) * NH, NW / this.zoom, NH / this.zoom, 0, 0, W * 2, H * 2);
  }

  /**
   * Hava üssünün gerçek ölçülerle çizimi için şekiller (pist koordinatlarında: s boyuna, b hangar yanına, metre).
   * Pistler, apron ve taksi yolları, hangarlar, kule, fırlatma rampası ve helikopter pisti.
   */
  setAirfield(rw) {
    this.rw = rw;
    const sd = rw.side, e = rw.length / 2, W2 = rw.width / 2, B2 = rw.runway2B;
    const rect = (s0, s1, b0, b1) => [[s0, b0], [s1, b0], [s1, b1], [s0, b1]];
    const shapes = [];
    const PAVE = '#a29d92', ASPH = '#3c3e43', BLD = '#5b6773', ROOF = '#8a96a2';
    for (const k of ['taxi', 'hangar', 'hangar2', 'hangar3', 'tower', 'pad', 'heli', 'taxiL', 'taxiR']) {
      const a = rw.areas[k];
      if (!a) continue;
      const pts = a.poly ? a.poly.map(([s, w]) => [s, w * sd]) : rect(a.s0, a.s1, a.w0 * sd, a.w1 * sd);
      shapes.push({ pts, fill: PAVE });
    }
    shapes.push({ pts: rect(-e, e, -W2, W2), fill: ASPH, line: [[-e + 12, 0], [e - 12, 0]] });            // ana pist
    shapes.push({ pts: rect(-e, e, B2 - W2, B2 + W2), fill: ASPH, line: [[-e + 12, B2], [e - 12, B2]] }); // ikinci pist (karşı yanda)
    for (const hc of rw.hangarS) shapes.push({ pts: rect(hc - 14, hc + 14, 20, 42), fill: BLD, stroke: ROOF }); // hangarlar (28 × 22 m)
    shapes.push({ pts: rect(rw.towerS - 4.5, rw.towerS + 4.5, 25, 34), fill: BLD, stroke: ROOF });             // kule
    shapes.push({ pts: rect(rw.padS - 5, rw.padS + 5, -45, -35), fill: '#d8d2c4', stroke: '#7a2a20' });      // rampa servis kulesi
    this.afShapes = shapes;
    this.afCircles = [{ s: rw.heliS, b: -33, r: 9, fill: '#6f7a62', stroke: '#f0ece0', label: 'H' }];     // helikopter pisti
  }

  _afPx(s, b) { return this._px(this.rw.dirAt(s, this.rw.side * b, _af)); }

  _drawAirfield(ctx) {
    if (!this.rw) return;
    const span = W * this.zoom; // dikiş: şekil haritanın iki ucuna bölünüyorsa atlanır (nadir)
    for (const sh of this.afShapes) {
      const P = sh.pts.map(([s, b]) => this._afPx(s, b));
      if (Math.max(...P.map((p) => p.x)) - Math.min(...P.map((p) => p.x)) > span) continue;
      ctx.beginPath();
      P.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = sh.fill;
      ctx.fill();
      if (sh.stroke) { ctx.strokeStyle = sh.stroke; ctx.lineWidth = 1; ctx.stroke(); }
      if (sh.line) { // pist orta çizgisi
        const a = this._afPx(...sh.line[0]), b = this._afPx(...sh.line[1]);
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(240, 238, 228, 0.9)';
        ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    for (const c of this.afCircles) {
      const p = this._afPx(c.s, c.b), q = this._afPx(c.s + c.r, c.b);
      const r = Math.hypot(q.x - p.x, q.y - p.y);
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = c.fill; ctx.fill();
      ctx.strokeStyle = c.stroke; ctx.lineWidth = 0.8; ctx.stroke();
      ctx.fillStyle = c.stroke; ctx.font = `bold ${Math.max(5, r * 1.1)}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(c.label, p.x, p.y + 0.5);
    }
  }

  _drawOverlay(up, angle, sunDir) {
    const ctx = this.overlay.getContext('2d');
    ctx.clearRect(0, 0, W * 2, H * 2);
    if (!this.moon) this._drawAirfield(ctx);
    if (sunDir) this._drawNight(ctx, sunDir);
    // Etiketli noktalar (ör. Selene Üssü)
    for (const mk of this.marks) {
      const q = this._px(mk.dir);
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#7fe3ff'; ctx.strokeStyle = '#0d1a20'; ctx.lineWidth = 3;
      ctx.strokeRect(-8, -8, 16, 16); ctx.fillRect(-8, -8, 16, 16);
      ctx.restore();
      ctx.font = '600 22px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText(mk.label, q.x + 16, q.y + 7);
      ctx.fillStyle = '#e9f8ff'; ctx.fillText(mk.label, q.x + 16, q.y + 7);
    }
    // Geçilen yol: eskiler soluk
    const n = this.trail.length;
    this.trail.forEach((d, i) => {
      const p = this._px(d);
      ctx.fillStyle = `rgba(255, 210, 122, ${0.15 + 0.75 * (i / n)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    });
    const p = this._px(up);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);
    // Bakış yönü çizgisi
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(0, -70);
    ctx.stroke();
    ctx.setLineDash([]);
    // Ok
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(-11, 11);
    ctx.lineTo(0, 4);
    ctx.lineTo(11, 11);
    ctx.closePath();
    ctx.fillStyle = '#ffd27a';
    ctx.strokeStyle = '#1b140c';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  /** Her kare (açıkken): işaretleri güncelle. */
  update(player, veh, plane, runway, sunDir) {
    if (!this.isOpen) return;
    const flying = !!veh;
    const pos = flying ? veh.position : player.position;
    const up = pos.clone().normalize();
    this._setView(up);
    const facing = flying ? veh.forward : new THREE.Vector3(0, 0, -1).applyQuaternion(player.model.quaternion);
    this._drawOverlay(up, mapAngle(up, facing), sunDir);
    if (sunDir) this._place(this.sunEl, sunDir);
    if (this.moon) { this.planeEl.classList.add('hidden'); this.runwayEl.classList.add('hidden'); return; }

    this.planeEl.classList.toggle('hidden', plane.occupied || plane.active === false);
    if (!flying) this._place(this.planeEl, plane.up.clone());

    if (!this.rw) this.setAirfield(runway);
    this.runwayEl.classList.add('hidden'); // pist artık gerçek ölçüsüyle haritaya çiziliyor
  }
}
