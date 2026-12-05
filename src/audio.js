// Ses dosyası kullanmadan WebAudio ile üretilen basit efektler.
// Tarayıcılar sesi ancak bir kullanıcı etkileşiminden sonra açar: initAudio() tıklamada çağrılır.

let ctx = null;
let master = null;
let noiseBuf = null;
// Genel ses seviyesi 0..1 (ESC menüsünden ayarlanır, tarayıcıda saklanır)
let volume = (() => {
  const v = parseFloat(localStorage.getItem('sp-volume'));
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.8;
})();
const BASE_GAIN = 0.44; // volume 0.8 iken eski varsayılan seviye (~0.35)

export function getVolume() {
  return volume;
}

export function setVolume(v) {
  volume = Math.min(1, Math.max(0, v));
  localStorage.setItem('sp-volume', String(volume));
  if (master) master.gain.setTargetAtTime(BASE_GAIN * volume, ctx.currentTime, 0.05);
}

export function initAudio() {
  if (ctx) {
    ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = BASE_GAIN * volume;
  master.connect(ctx.destination);

  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  loadFootsteps();
}

// ---- Ayak sesleri: assets/Sound Effects/40 Free PSX Footsteps (zemine göre ayrı kümeler) ----
const STEP_DIR = 'assets/Sound Effects/40 Free PSX Footsteps/';
const STEP_SETS = {
  grass: ['Grass/Footstep Grass', 6], dirt: ['Dirt/Footstep Dirt', 5], concrete: ['Concrete/Footstep Concrete', 5],
  gravel: ['Gravel/Footstep Gravel', 5], metal: ['Metal/Foodstep Metal', 5], stone: ['Stone/Footstep Stone', 4],
  wood: ['Wood/Footstep Wood', 5],
};
const steps = {};      // yüzey -> AudioBuffer listesi
const lastStep = {};   // aynı ses art arda çalmasın
function loadFootsteps() {
  for (const [surf, [base, n]] of Object.entries(STEP_SETS)) {
    steps[surf] = [];
    for (let i = 1; i <= n; i++) {
      fetch(encodeURI(`${STEP_DIR}${base} ${i}.ogg`))
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
        .then((b) => ctx.decodeAudioData(b))
        .then((buf) => steps[surf].push(buf))
        .catch((e) => console.warn('Ayak sesi yüklenemedi:', base, i, e));
    }
  }
}

function envelope(t0, dur, gain) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  g.connect(master);
  return g;
}

function tone(t0, freq, dur, gain, type = 'sine', freqEnd = null) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
  o.connect(envelope(t0, dur, gain));
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

function noise(t0, dur, freq, q, gain, type = 'bandpass', freqEnd = null) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, t0);
  if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
  f.Q.value = q;
  src.connect(f);
  f.connect(envelope(t0, dur, gain));
  src.start(t0, Math.random() * 0.5);
  src.stop(t0 + dur + 0.02);
}

const vary = (x, amt = 0.08) => x * (1 + (Math.random() * 2 - 1) * amt);

// Uçak motoru: iki testere dişi osilatör + filtre; perde ve ses gaza ve hıza göre değişir.
let engine = null;
// Motor sesi. 'prop': pervaneli motor (testere/kare dalga uğultusu).
// 'jet': türbin — gazla yükselen tiz ıslık, geniş bantlı egzoz kükremesi ve alçak gürleme (gürültü tabanlı).
export const engineSound = {
  start(kind = 'prop') {
    if (!ctx || engine) return;
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    gain.connect(master);
    if (kind === 'jet') {
      const loop = () => { const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.start(0, Math.random()); return s; };
      // Egzoz kükremesi: alçak geçiren gürültü
      const roarSrc = loop(), roar = ctx.createBiquadFilter(), roarG = ctx.createGain();
      roar.type = 'lowpass'; roar.frequency.value = 600; roar.Q.value = 0.7;
      roarSrc.connect(roar); roar.connect(roarG); roarG.connect(gain);
      // Gürleme: dar bantlı alçak gürültü
      const rumbleSrc = loop(), rumble = ctx.createBiquadFilter(), rumbleG = ctx.createGain();
      rumble.type = 'bandpass'; rumble.frequency.value = 70; rumble.Q.value = 1.2;
      rumbleSrc.connect(rumble); rumble.connect(rumbleG); rumbleG.connect(gain);
      // Türbin ıslığı: iki hafif ayrık sinüs (vuru etkisi) + yüksek bantlı tıslama
      const w1 = ctx.createOscillator(), w2 = ctx.createOscillator(), whineG = ctx.createGain();
      w1.type = w2.type = 'sine';
      w1.connect(whineG); w2.connect(whineG); whineG.connect(gain);
      w1.start(); w2.start();
      const hissSrc = loop(), hiss = ctx.createBiquadFilter(), hissG = ctx.createGain();
      hiss.type = 'bandpass'; hiss.frequency.value = 3000; hiss.Q.value = 2.5;
      hissSrc.connect(hiss); hiss.connect(hissG); hissG.connect(gain);
      engine = { kind, gain, roar, roarG, rumbleG, w1, w2, whineG, hiss, hissG, srcs: [roarSrc, rumbleSrc, hissSrc, w1, w2] };
      return;
    }
    // Pistonlu motor + pervane (4 silindir, 4 zamanlı, 2 pala):
    //  - ateşleme: devir başına 2 patlama → harmonik zengini darbe dizisi (egzoz "patpatı")
    //  - krank yarım düzeni: silindirler arası küçük farkların verdiği "tok, düzensiz" taban
    //  - egzoz gürültüsü: ateşleme ritmiyle açılıp kapanan gürültü (hırıltılı, boğuk patlamalar)
    //  - pervane: pala geçiş ritmiyle dalgalanan "vuuu" hava sesi; devir arttıkça vızıltıya döner
    //  Devir gaza geç uyar (ataletle), uçuş hızı pervaneyi biraz daha çevirir. Hepsi hafif doyurulur.
    const loop = (rate = 1) => { const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.playbackRate.value = rate; s.start(0, Math.random()); return s; };
    const sat = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(1.8 * x) / Math.tanh(1.8); }
    sat.curve = curve;
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 1800; tone.Q.value = 0.5;
    sat.connect(tone); tone.connect(gain);
    // Ateşleme darbesi: harmonikleri 1/n^0.75 ile azalan, düzensiz fazlı dalga
    const N = 24, re = new Float32Array(N + 1), im = new Float32Array(N + 1);
    for (let n = 1; n <= N; n++) { const a = (n % 2 ? 1 : 0.7) / n ** 0.75, ph = Math.random() * Math.PI * 2; re[n] = a * Math.cos(ph); im[n] = a * Math.sin(ph); }
    const fire = ctx.createOscillator(); fire.setPeriodicWave(ctx.createPeriodicWave(re, im));
    const fireG = ctx.createGain(); fireG.gain.value = 0.5; fire.connect(fireG); fireG.connect(sat);
    const half = ctx.createOscillator(); half.type = 'triangle';
    const halfG = ctx.createGain(); halfG.gain.value = 0.25; half.connect(halfG); halfG.connect(sat);
    // Egzoz: gürültü × ateşleme ritmi (genliği bir osilatörle sürülür)
    const exSrc = loop(0.7), exF = ctx.createBiquadFilter(), exG = ctx.createGain();
    exF.type = 'bandpass'; exF.frequency.value = 320; exF.Q.value = 0.9;
    exG.gain.value = 0.35;
    const pulse = ctx.createOscillator(); pulse.type = 'sawtooth';
    const pulseDepth = ctx.createGain(); pulseDepth.gain.value = 0.3; pulse.connect(pulseDepth); pulseDepth.connect(exG.gain);
    exSrc.connect(exF); exF.connect(exG); exG.connect(sat);
    // Pervane: pala geçiş ritmiyle dalgalanan hava sesi + pala tonu
    const prSrc = loop(), prF = ctx.createBiquadFilter(), prG = ctx.createGain();
    prF.type = 'bandpass'; prF.frequency.value = 700; prF.Q.value = 0.7; prG.gain.value = 0.2;
    const blade = ctx.createOscillator(); blade.type = 'sine';
    const bladeDepth = ctx.createGain(); bladeDepth.gain.value = 0.15; blade.connect(bladeDepth); bladeDepth.connect(prG.gain);
    prSrc.connect(prF); prF.connect(prG); prG.connect(gain);
    const bladeTone = ctx.createOscillator(); bladeTone.type = 'sawtooth';
    const btF = ctx.createBiquadFilter(); btF.type = 'lowpass'; btF.frequency.value = 400;
    const btG = ctx.createGain(); btG.gain.value = 0.04; bladeTone.connect(btF); btF.connect(btG); btG.connect(gain);
    for (const o of [fire, half, pulse, blade, bladeTone]) o.start();
    engine = { kind, gain, tone, fire, half, pulse, exF, exG, pulseDepth, prF, prG, blade, bladeDepth, bladeTone, btG, fireG, rpm: 0, last: ctx.currentTime,
      srcs: [fire, half, pulse, blade, bladeTone, exSrc, prSrc] };
  },
  set(throttle, speed) {
    if (!engine) return;
    const t = ctx.currentTime, e = engine;
    if (e.kind === 'jet') {
      // Türbin devri gazı geç izler (spool): ıslık yavaşça yükselir/alçalır
      const T = 0.6;
      const spool = 0.25 + throttle * 0.75;
      e.w1.frequency.setTargetAtTime(900 + spool * 2600, t, T);
      e.w2.frequency.setTargetAtTime((900 + spool * 2600) * 1.013, t, T);
      e.whineG.gain.setTargetAtTime(0.012 + spool * 0.02, t, T);
      e.hiss.frequency.setTargetAtTime(2200 + spool * 2500, t, T);
      e.hissG.gain.setTargetAtTime(0.05 + spool * 0.1, t, T);
      e.roar.frequency.setTargetAtTime(350 + throttle * 1400 + speed * 2, t, T);
      e.roarG.gain.setTargetAtTime(0.25 + throttle * 0.9, t, T);
      e.rumbleG.gain.setTargetAtTime(0.4 + throttle * 1.2, t, T);
      e.gain.gain.setTargetAtTime(0.1 + throttle * 0.1, t, 0.2);
      return;
    }
    // Devir (rpm): rölanti 750, tam gaz ~2600; hız pervaneyi biraz döndürür; atalet ~0.7 sn
    const dt = Math.min(0.1, Math.max(0, t - e.last)); e.last = t;
    const goal = Math.min(2750, 750 + throttle * 1850 + speed * 2.2);
    e.rpm = e.rpm ? e.rpm + (goal - e.rpm) * (1 - Math.exp(-dt / 0.7)) : goal;
    const load = throttle; // gaz açıkken patlamalar daha sert
    // Yanma düzensizliği: her karede küçük, rastgele devir oynaması (rölantide daha belirgin)
    const jit = 1 + (Math.random() - 0.5) * (0.035 * (1 - load) + 0.008);
    const fFire = (e.rpm / 60) * 2 * jit;     // ateşleme frekansı
    const fBlade = (e.rpm / 60) * 2;          // pala geçişi (2 pala)
    const T = 0.03;
    e.fire.frequency.setTargetAtTime(fFire, t, T);
    e.half.frequency.setTargetAtTime(fFire * 0.5, t, T);
    e.pulse.frequency.setTargetAtTime(fFire, t, T);
    e.fireG.gain.setTargetAtTime(0.35 + load * 0.35, t, 0.1);
    e.pulseDepth.gain.setTargetAtTime(0.2 + load * 0.3, t, 0.1);
    e.exF.frequency.setTargetAtTime(260 + load * 380, t, 0.1);
    e.blade.frequency.setTargetAtTime(fBlade, t, T);
    e.bladeTone.frequency.setTargetAtTime(fBlade, t, T);
    const pk = Math.min(1, (e.rpm - 700) / 2000);
    e.prF.frequency.setTargetAtTime(500 + pk * 1300, t, 0.1);
    e.prG.gain.setTargetAtTime(0.08 + pk * 0.35 + Math.min(0.15, speed * 0.002), t, 0.1);
    e.btG.gain.setTargetAtTime(0.02 + pk * 0.06, t, 0.1);
    e.tone.frequency.setTargetAtTime(900 + load * 1700, t, 0.1);
    e.gain.gain.setTargetAtTime(0.07 + pk * 0.1 + load * 0.05, t, 0.1);
  },
  stop() {
    if (!engine) return;
    const e = engine;
    engine = null;
    e.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, e.kind === 'jet' ? 0.4 : 0.15);
    setTimeout(() => { for (const s of e.srcs) s.stop(); e.gain.disconnect(); }, e.kind === 'jet' ? 2000 : 800);
  },
};

// Jetpack: hafif, yumuşak bir tıslama + alçak hırıltı (gürültü tabanlı). Seviye 0..1 alevle birlikte.
let jet = null;
export const jetpackSound = {
  set(level) {
    if (!ctx) return;
    if (!jet) {
      if (level < 0.01) return;
      const gain = ctx.createGain();
      gain.gain.value = 0.0001;
      gain.connect(master);
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf; src.loop = true; src.start(0, Math.random());
      const hiss = ctx.createBiquadFilter(); hiss.type = 'bandpass'; hiss.frequency.value = 1100; hiss.Q.value = 0.9;
      const low = ctx.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 220;
      const hissG = ctx.createGain(), lowG = ctx.createGain();
      hissG.gain.value = 0.55; lowG.gain.value = 1.4;
      src.connect(hiss); hiss.connect(hissG); hissG.connect(gain);
      src.connect(low); low.connect(lowG); lowG.connect(gain);
      jet = { gain, hiss };
    }
    const t = ctx.currentTime;
    // Hafif: en fazla ~0.09 (uçak motorunun yarısından az); hafif titreşen perde
    jet.gain.gain.setTargetAtTime(0.0001 + level * 0.09, t, level > 0.05 ? 0.06 : 0.12);
    jet.hiss.frequency.setTargetAtTime(900 + level * 500 + Math.random() * 80, t, 0.05);
  },
};

export const sfx = {
  /** Ayak sesi. surface: grass | dirt | concrete | gravel | metal | stone | wood; loud: 0..1+ (koşu, iniş) */
  footstep(surface, loud = 1) {
    if (!ctx) return;
    const list = steps[surface] && steps[surface].length ? steps[surface] : steps.grass;
    if (!list || !list.length) return;
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === lastStep[surface]) i = (i + 1) % list.length;
    lastStep[surface] = i;
    const src = ctx.createBufferSource();
    src.buffer = list[i];
    src.playbackRate.value = 0.92 + Math.random() * 0.16; // hafif perde farkı: tekrar hissi azalır
    const g = ctx.createGain();
    g.gain.value = 0.55 * loud * (0.85 + Math.random() * 0.3);
    src.connect(g);
    g.connect(master);
    src.start();
  },
  /** Füze ateşleme: kısa bir "tok" fırlatma ve hızla uzaklaşan roket hışırtısı */
  missile(k = 1) {
    if (!ctx || k <= 0.01) return;
    const t = ctx.currentTime;
    k = Math.min(1, k);
    tone(t, 140, 0.18, 0.35 * k, 'sine', 50);
    noise(t, 0.9, 1400, 0.7, 0.45 * k, 'bandpass', 500);
    noise(t, 0.5, 3200, 0.9, 0.2 * k, 'bandpass', 1200);
  },
  swing() {
    if (!ctx) return;
    const t = ctx.currentTime;
    noise(t, 0.16, 500, 1.2, 0.15, 'bandpass', 1800);
  },
  hit(metallic) {
    if (!ctx) return;
    const t = ctx.currentTime;
    noise(t, 0.08, vary(1700), 1.0, 0.7);
    tone(t, vary(150), 0.1, 0.35, 'sine', 60);
    if (metallic) {
      tone(t, vary(1650), 0.22, 0.18, 'triangle');
      tone(t, vary(2480), 0.16, 0.08, 'sine');
    } else {
      tone(t, vary(780), 0.07, 0.08, 'triangle');
    }
  },
  /**
   * Patlama: keskin çatlama + gürleyen ateş topu (kararan gürültü) + göğüste hissedilen alçak darbe
   * + uzun gök gürültüsü kuyruğu + savrulan parça çıtırtıları; hepsi hafif doyurulmuş (bozulmuş) bir yoldan geçer.
   * k: uzaklığa göre ses (0..1). dist (m): ses gecikmeyle gelir, uzaktan tizler kaybolur (boğuk gümbürtü).
   */
  explosion(k = 1, dist = 0) {
    if (!ctx || k <= 0.01) return;
    const t = ctx.currentTime + Math.min(2.5, dist / 343);
    const far = Math.min(1, dist / 900);
    // Ortak yol: doyurma (WaveShaper) → uzaklık süzgeci → ana çıkış
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(2.6 * x) / Math.tanh(2.6); }
    shaper.curve = curve;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 9000 * (1 - far) + 700 * far;
    const bus = ctx.createGain(); bus.gain.value = k;
    shaper.connect(lp); lp.connect(bus); bus.connect(master);
    const env = (a, peak, dec, end) => { // hızlı atak, üstel sönüm
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + a);
      g.gain.setTargetAtTime(0.0001, t + a, dec);
      g.connect(shaper);
      return [g, t + end];
    };
    const src = (rate = 1) => { const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.playbackRate.value = rate; return s; };
    // 1) Çatlama: çok kısa, geniş bantlı vuruş
    { const s = src(), f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 900;
      const [g, end] = env(0.002, 1.1 * (1 - 0.7 * far), 0.03, 0.25); s.connect(f); f.connect(g); s.start(t); s.stop(end); }
    // 2) Ateş topu: tizden pese kayan gürleyen gürültü
    { const s = src(), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.8;
      f.frequency.setValueAtTime(3800, t); f.frequency.exponentialRampToValueAtTime(260, t + 1.6); f.frequency.exponentialRampToValueAtTime(90, t + 3.5);
      const [g, end] = env(0.012, 1.0, 0.55, 3.8); s.connect(f); f.connect(g); s.start(t, Math.random() * 0.8); s.stop(end); }
    // 3) Darbe: alçak, inen sinüs (göğüste hissedilen "güm")
    { const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(75, t); o.frequency.exponentialRampToValueAtTime(28, t + 0.9);
      const [g, end] = env(0.006, 1.3, 0.32, 1.6); o.connect(g); o.start(t); o.stop(end); }
    // 4) Gök gürültüsü kuyruğu: yavaşlatılmış, çok alçak geçiren gürültü; dalgalanarak söner
    { const s = src(0.25), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 140; f.Q.value = 1.2;
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 3.3; lg.gain.value = 0.25;
      const [g, end] = env(0.08, 0.9, 1.3, 5.5); lfo.connect(lg); lg.connect(g.gain);
      s.connect(f); f.connect(g); s.start(t, Math.random()); s.stop(end); lfo.start(t); lfo.stop(end); }
    // 5) Parça çıtırtıları: rastgele aralıklarla kısa tıkırtılar (yakındaysa)
    for (let i = 0; i < 16 * (1 - far); i++) {
      const at = t + 0.08 + Math.random() ** 1.6 * 1.8;
      const s = src(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = 'bandpass'; f.frequency.value = vary(1800, 0.5); f.Q.value = 2;
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.12 + Math.random() * 0.22, at + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.03 + Math.random() * 0.06);
      s.connect(f); f.connect(g); g.connect(shaper); s.start(at, Math.random() * 0.9); s.stop(at + 0.12);
    }
  },
  shatter() {
    if (!ctx) return;
    const t = ctx.currentTime;
    noise(t, 0.5, 900, 0.6, 0.9, 'lowpass', 200);
    tone(t, 120, 0.35, 0.45, 'sine', 40);
    for (let i = 0; i < 4; i++) noise(t + 0.04 + i * 0.05, 0.06, vary(2200, 0.3), 2, 0.25);
  },
  /** Kürek toprağa giriyor: sürtünmeli giriş + toprak/çakıl taneleri + yumuşak gövde. */
  dig() {
    if (!ctx) return;
    const t = ctx.currentTime;
    noise(t, 0.1, vary(2600, 0.1), 0.9, 0.3, 'bandpass', 1100);          // kürek ucunun "şık" girişi
    for (let i = 0; i < 10; i++) {                                         // toprak ve çakıl tanecikleri
      noise(t + 0.03 + Math.random() * 0.18, 0.025 + Math.random() * 0.03, vary(1500, 0.5), 3, 0.08 + Math.random() * 0.12);
    }
    noise(t + 0.02, 0.28, 520, 0.7, 0.5, 'lowpass', 160);                 // boğuk toprak kütlesi
    tone(t + 0.02, vary(72), 0.12, 0.22, 'sine', 45);
  },
  /** Toprak yere dökülüyor: yumuşak kütle + dağılan taneler. */
  place() {
    if (!ctx) return;
    const t = ctx.currentTime;
    noise(t, 0.32, 650, 0.7, 0.45, 'lowpass', 180);
    for (let i = 0; i < 7; i++) {
      noise(t + 0.06 + Math.random() * 0.22, 0.035, vary(1100, 0.5), 3, 0.06 + Math.random() * 0.08);
    }
    tone(t, vary(65), 0.16, 0.28, 'sine', 40);
  },
  pickup() {
    if (!ctx) return;
    const t = ctx.currentTime;
    tone(t, vary(880, 0.04), 0.09, 0.12, 'sine', 1320);
    tone(t + 0.05, vary(1320, 0.04), 0.08, 0.08, 'sine', 1760);
  },
};
