import * as THREE from 'three';
import { Planet } from './planet.js';
import { populate } from './vegetation.js';
import { Sky } from './sky.js';
import { Player } from './player.js';
import { ThirdPersonCamera } from './camera.js';
import { Input } from './input.js';
import { Inventory } from './inventory.js';
import { Mining } from './mining.js';
import { initAudio, sfx, engineSound, jetpackSound, getVolume, setVolume } from './audio.js';
import { Airplane, ChaseCamera } from './airplane.js';
import { JETS, loadJetConfigs } from './jets.js';
import { Osprey } from './osprey.js';
import { Spaceship } from './spaceship.js';
import { Rocket } from './rocket.js';
import { Explosions } from './explosion.js';
import { Missiles } from './missiles.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { gAt, orbitStep, FALL_V, ESC_V, OrbitLine, ATMO_TOP, ATMO_THIN, circularSpeed, escapeSpeed, fallSpeed, R_SOI, SOI_ALT, unbound, setBody, HOME_BODY, MOON_BODY, SPACE_N } from './orbit.js';
import { Moon, MOON_POS } from './moon.js';
import { HeatFX } from './heat-fx.js';
import { ContactShadows } from './contact.js';
import { buildRunway } from './runway.js';
import { buildAirfield, updateWindsock } from './airfield.js';
import { HangarMenu, FLEET } from './hangar-ui.js';
import { WorldMap } from './map.js';
import { buildForestPatch } from './forest.js';
import { Grass } from './grass.js';
import { windUniforms, applyWind, wind } from './wind.js';
import { WindStreaks } from './wind-streaks.js';
import { bendScene, bendObjects, updateBend } from './bend.js';
import { createPostFX } from './postfx.js';
import { InventoryScreen, Hotbar } from './inventory-screen.js';
import { createCharacterModel, setHeldItem, setWorn } from './player.js';
import { Station } from './station.js';
import { Docking, DOCK_ZONE } from './docking.js';
import { StationWalk } from './station-interior.js';
import { MoonBase } from './moonbase.js';
import { OrbitalCannon } from './orbital-cannon.js';

const SEED = 20261201;
const PLANET_RADIUS = 1000; // m — büyüdükçe kavis azalır (400 iken çok belirgindi, 800 iken de pist kavisli görünüyordu)

const loadingEl = document.getElementById('loading');
const overlayEl = document.getElementById('overlay');
const hudEl = document.getElementById('hud-info');
const promptEl = document.getElementById('prompt');
const flightEl = document.getElementById('flight-hud');
const noticeEl = document.getElementById('notice');
let noticeTimer = 0;
const notice = (text) => {
  noticeEl.textContent = text;
  noticeEl.classList.remove('hidden');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => noticeEl.classList.add('hidden'), 3500);
};

// Sanat yönetimi: tam çözünürlük, kenar yumuşatma açık; pixelation / köşe titremesi / dithering yok
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95; // beyazlar göz almasın, ama sahne kararmasın
document.body.appendChild(renderer.domElement);

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

async function start() {
  await nextFrame(); // "Dünya oluşturuluyor" yazısı görünsün

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.2, 4000);

  const t0 = performance.now();
  const planet = new Planet({ seed: SEED, radius: PLANET_RADIUS });
  // Gezegene bağlı her şey bu grupta: aya geçince grup kaydırılır (fizik hep etkin cismin merkezinde)
  const world = new THREE.Group();
  scene.add(world);
  world.add(planet.group);
  // Uçak pisti: araziyi düzleştirir; ağaç/maden/çimen yerleşiminden önce yapılmalı
  const runway = planet.createRunway(SEED + 5);
  // Kalkış düzlemi: pistten düz kalkışın yörünge düzlemi. İstasyon ve ay bu düzlemde (uzay serbest 3D, zorlama yok).
  {
    const c = runway.dirAt(0, 0), ahead = runway.dirAt(200, 0).sub(c);
    SPACE_N.crossVectors(c, ahead).normalize();
    const d = MOON_POS.length();
    MOON_POS.addScaledVector(SPACE_N, -MOON_POS.dot(SPACE_N)).setLength(d);
  }
  world.add(buildRunway(runway));
  planet.createForestZone(); // görsel prototip: pistin yanında küçük, katmanlı orman
  const treeModels = {}; // dokulu hazır ağaç modelleri kullanılmıyor (STYLE_GUIDE: araç dilinde çizilen modeller)
  const vegetation = populate(planet, world, SEED + 1, treeModels);
  buildForestPatch(planet, world, SEED + 7, treeModels);
  // Oyuncu apronda, bilgisayarın yanında doğar (hangarların başında)
  const spawn = runway.dirAt(runway.spawn.s, runway.side * runway.spawn.b);

  const inventory = new Inventory();
  // Kayalar (manzara): yalnızca taş kayalar üretilir, kazılamaz
  new Mining({ planet, scene: world, seed: SEED + 3, spawnDir: spawn, inventory: null, camera });
  inventory.onChange = () => {
    invScreen.refresh();
    hotbar.refresh();
    syncHeld();
  };
  console.log(`Gezegen ${(performance.now() - t0).toFixed(0)} ms içinde oluşturuldu`);

  const sky = new Sky(scene, planet);
  sky.setLocalHour(spawn, 9);

  const player = new Player(planet, spawn);
  world.add(player.model);

  const plane = new Airplane(planet, runway);
  world.add(plane.model);
  const airfield = buildAirfield(planet, runway, world);
  // V-22 Osprey: başlangıçta helikopter pistinde
  const osprey = new Osprey(planet);
  osprey.home = airfield.spots.heli;
  osprey.park();
  world.add(osprey.model);
  plane.id = 'kartal';
  osprey.id = 'osprey';
  // Araç dünyada mı: kaldırılan araç görünmez, güncellenmez, çarpışmaz (bilgisayardan yeniden çağrılabilir)
  const setActive = (v, on) => {
    v.active = on;
    v.model.visible = on;
    for (const c of v.colliders) c.disabled = !on;
    if (v.payload && v.docked) v.payload.model.visible = on; // roketin taşıdığı Gezgin
  };
  // Başlangıçta dünyada araç yok: oyuncu neye bineceğini bilgisayardan seçer
  setActive(plane, false);
  setActive(osprey, false);
  // Jetler (assets/Planes): başlangıçta hangarda bekler, dünyada değildir
  const jetCfgs = await loadJetConfigs();
  const jets = JETS.filter((d) => jetCfgs[d.id]).map((d) => {
    const j = new Airplane(planet, runway, jetCfgs[d.id]);
    j.id = d.id;
    world.add(j.model);
    setActive(j, false);
    return j;
  });
  // Uzay gemisi: hangardan çağrılır (helikopter pisti ya da pistin başı)
  const ship = new Spaceship(planet);
  ship.id = 'ship';
  ship.home = airfield.spots.heli;
  ship.park();
  world.add(ship.model);
  setActive(ship, false);
  // Dikey kalkışlı roket: fırlatma rampasında hazırlanır
  // Roketin taşıdığı Gezgin: ana itici F ile ayrılınca bağımsız araç olur
  const capsule = new Spaceship(planet);
  capsule.id = 'capsule';
  capsule.home = airfield.spots.heli; // kazada roket rampada yeniden hazırlanır
  world.add(capsule.model);
  setActive(capsule, false);
  const rocket = new Rocket(planet);
  rocket.id = 'rocket';
  rocket.home = airfield.spots.pad;
  rocket.attachPayload(capsule);
  rocket.park();
  world.add(rocket.model);
  setActive(rocket, false);
  const vehicles = [plane, osprey, ...jets, ship, capsule, rocket];
  for (const v of vehicles) v.body = HOME_BODY;
  // Hangarlarda rastgele jetler: her oyunda hangarlar karışık jetlerle (bazen boş) başlar; binilebilirler
  {
    const pool = jets.slice().sort(() => Math.random() - 0.5);
    const spots = airfield.spots.hangars.slice().sort(() => Math.random() - 0.5);
    let placed = 0;
    spots.forEach((sp, i) => {
      if (!pool.length || (placed > 0 && Math.random() < 0.25)) return; // en az bir hangar dolu
      const j = pool.pop();
      j.park(sp);
      setActive(j, true);
      if ('propSpeed' in j) j.propSpeed = 0;
      placed++;
    });
  }
  // Temas gölgeleri: tüm sabit nesneler (engeller) kurulduktan sonra
  const contact = new ContactShadows(planet, world);
  const shadowOf = { player: contact.addDynamic(0.6, 2.5, 0.45) };
  shadowOf.kartal = contact.addDynamic(3.2, 8, 0.4);
  for (const j of jets) shadowOf[j.id] = contact.addDynamic(4.5, 10, 0.4);
  shadowOf.osprey = contact.addDynamic(5, 14, 0.45);
  shadowOf.ship = contact.addDynamic(4.5, 11, 0.4);
  shadowOf.rocket = contact.addDynamic(2.4, 30, 0.45);
  shadowOf.capsule = contact.addDynamic(4.5, 11, 0.4);
  let veh = null; // şu an içinde olunan araç
  // Yörünge görünümü (V, yalnızca uzayda): kamera uzaklaşıp gezegeni, aracı ve yörüngeyi birlikte gösterir
  const mapCam = { on: false, yaw: 0, tilt: 0.55, zoom: 1, dist: 4000 };
  const keysUi = { open: false, t: 0, html: '' }; // uçuş göstergesindeki tuş listesi
  let showKeys = () => {}, setKeys = () => {};
  const chase = new ChaseCamera(camera, planet);
  player.extraObstacles = vehicles.flatMap((v) => v.colliders); // oyuncu park etmiş araçların içinden geçemez
  const homeMap = new WorldMap(planet);
  let moonMap = null;        // ay haritası (ilk açılışta oluşturulur)
  let worldMap = homeMap;    // açık/etkin harita: aydayken ay haritası
  const orbitLine = new OrbitLine(scene);
  const heatFx = new HeatFX(scene); // atmosfer sürtünmesi (ATMO_THIN–ATMO_TOP: 1200–1500 m)

  const grass = new Grass(planet, world);
  grass.update(player.position);
  const post = createPostFX(renderer, scene, camera);
  post.setSize(window.innerWidth, window.innerHeight);

  // Grafik profilleri ve bağımsız ayarlar (ESC → Ayarlar → Grafik)
  const QUALITY = {
    low: { res: '1', fx: 'off', shadows: 'off', grass: 'off', view: 'medium', note: 'Net görüntü (%100), efekt, gölge ve çimen kapalı — laptop için en dengeli.' },
    medium: { res: '1', fx: 'color', shadows: 'low', grass: 'low', view: 'medium', note: 'Dengeli: %100 çözünürlük, renk tonlaması, temel gölgeler, parıltı kapalı.' },
    high: { res: 'high', fx: 'full', shadows: 'high', grass: 'high', view: 'far', note: 'En iyi görüntü: tam DPI çözünürlük, parıltı, 4× MSAA ve yumuşak gölgeler.' },
  };
  const FX = {
    off: { postfx: false, bloom: false, samples: 0 },
    color: { postfx: true, bloom: false, samples: 0 },
    full: { postfx: true, bloom: true, samples: 4 },
  };
  // Çimen yoğunluğu, gölgeler ve görüş mesafesi (sis yoğunluğu + kamera uzak düzlemi)
  const GRASS = { off: 0, low: 0.35, medium: 0.65, high: 1 };
  // Gezegen 1600 m olunca görüş de açıldı: sis yaklaşık yarıya indi ("uzak" ≈ 1,2 km net görüş, eskiden ≈ 600 m)
  const VIEW = { short: { fog: 1.2, far: 2400 }, medium: { fog: 0.75, far: 3500 }, far: { fog: 0.45, far: 5000 } };
  let viewFar = 5000;
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* kayıt yoksa önemli değil */ } };
  const load = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
  const segSet = (sel, v) => document.querySelectorAll(`${sel} button`).forEach((b) => b.classList.toggle('active', b.dataset.v === v));
  const applyResolution = (v) => {
    const key = v === '0.75' || v === 'high' ? v : '1';
    const r = key === '0.75' ? 0.75 : key === '1' ? 1 : Math.min(window.devicePixelRatio, 2);
    renderer.setPixelRatio(r);
    renderer.setSize(window.innerWidth, window.innerHeight);
    post.setSize(window.innerWidth, window.innerHeight);
    segSet('#res-select', key);
    save('sp-res', key);
  };
  const applyEffects = (v) => {
    const key = v === 'off' || v === 'color' ? v : 'full';
    post.setQuality(FX[key]);
    segSet('#fx-select', key);
    save('sp-fx', key);
  };
  const applyGrass = (v) => { grass.setDensity(GRASS[v] ?? 1); segSet('#grass-select', v); save('sp-grass', v); };
  const applyView = (v) => { const V = VIEW[v] || VIEW.far; sky.fogScale = V.fog; viewFar = V.far; segSet('#view-select', v); save('sp-view', v); };
  let curShadowMode = null;
  const applyShadows = (v) => {
    const modeS = v === 'off' || v === 'low' ? v : 'high';
    const prevEnabled = renderer.shadowMap.enabled;
    const prevType = renderer.shadowMap.type;
    const enabled = modeS !== 'off';
    const type = modeS === 'low' ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
    const size = modeS === 'high' ? 2048 : 1024;
    renderer.shadowMap.enabled = enabled;
    renderer.shadowMap.type = type;
    sky.sun.castShadow = enabled;
    const sh = sky.sun.shadow;
    if (enabled && sh.mapSize.x !== size) { sh.mapSize.set(size, size); if (sh.map) { sh.map.dispose(); sh.map = null; } }
    if (!enabled && sh.map) { sh.map.dispose(); sh.map = null; }
    vegetation.setShadows(modeS === 'high');
    grass.setShadows(modeS === 'high');
    planet.water.receiveShadow = modeS === 'high';
    if (curShadowMode !== null && (prevEnabled !== enabled || prevType !== type)) {
      renderer.shadowMap.needsUpdate = true;
      scene.traverse((o) => {
        if (!o.material) return;
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) m.needsUpdate = true;
      });
    }
    curShadowMode = modeS;
    segSet('#shadow-select', modeS);
    save('sp-shadows', modeS);
  };
  document.querySelectorAll('#res-select button').forEach((b) => b.addEventListener('click', () => applyResolution(b.dataset.v)));
  document.querySelectorAll('#fx-select button').forEach((b) => b.addEventListener('click', () => applyEffects(b.dataset.v)));
  document.querySelectorAll('#grass-select button').forEach((b) => b.addEventListener('click', () => applyGrass(b.dataset.v)));
  document.querySelectorAll('#view-select button').forEach((b) => b.addEventListener('click', () => applyView(b.dataset.v)));
  document.querySelectorAll('#shadow-select button').forEach((b) => b.addEventListener('click', () => applyShadows(b.dataset.v)));
  const qualityBtns = document.querySelectorAll('#quality-select button');
  const applyQuality = (q) => {
    const key = QUALITY[q] ? q : 'high';
    const Q = QUALITY[key];
    qualityBtns.forEach((b) => b.classList.toggle('active', b.dataset.q === key));
    document.getElementById('quality-note').textContent = Q.note;
    save('sp-quality', key);
  };
  qualityBtns.forEach((b) => b.addEventListener('click', () => {
    const q = b.dataset.q;
    const Q = QUALITY[q] || QUALITY.high;
    applyQuality(q);
    applyResolution(Q.res);
    applyEffects(Q.fx);
    applyShadows(Q.shadows);
    applyGrass(Q.grass);
    applyView(Q.view);
  }));
  const initQ = load('sp-quality', 'high');
  const Q0 = QUALITY[initQ] || QUALITY.high;
  applyQuality(initQ);
  applyResolution(load('sp-res', Q0.res));
  applyEffects(load('sp-fx', Q0.fx));
  applyGrass(load('sp-grass', Q0.grass));
  applyView(load('sp-view', Q0.view));
  applyShadows(load('sp-shadows', Q0.shadows));

  // Görsel kavis azaltma: yerdeyken dünya düz hissettirir, yükseldikçe gerçek kavis görünür
  bendScene(scene, [sky.dome, player.model], (mat) =>
    mat.userData.wind ? (m) => applyWind(m, mat.userData.wind) : null);
  updateBend(player.up, planet.radius, player.altitude);
  const windStreaks = new WindStreaks(scene, planet); // eğilme uygulanmaz (kameranın çevresinde)

  // ---- Ay ----
  // Fizik her zaman etkin cismin merkezinde hesaplanır. Aracın aya yaklaşıp ayın çekim alanına girmesiyle
  // etkin cisim ay olur: araç ay merkezli koordinata taşınır, gezegen dünyası (world) ters yöne kaydırılır.
  const moon = new Moon();
  const moonRoot = new THREE.Group();
  moonRoot.add(moon.group);
  const moonbase = new MoonBase(moon, moon.group); // ay üssü (gezegene bakan yüzde)
  moonRoot.position.copy(MOON_POS);
  scene.add(moonRoot); // eğilme (bend) uygulanmaz
  // Çekim alanı küreleri: V görünümünde B ile açılır. Kenarları parlak, içi saydam (fresnel)
  const soiMat = (color) => new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; varying vec3 vN; varying vec3 vV;
      void main() { float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(uColor, 0.03 + 0.5 * pow(f, 3.0)); }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const soiHome = new THREE.Mesh(new THREE.SphereGeometry(HOME_BODY.R + HOME_BODY.soiAlt, 64, 32), soiMat(0x6fb7ff));
  const soiMoon = new THREE.Mesh(new THREE.SphereGeometry(MOON_BODY.R + MOON_BODY.soiAlt, 48, 24), soiMat(0xc9b6ff));
  for (const m of [soiHome, soiMoon]) { m.visible = false; m.renderOrder = 2; m.frustumCulled = false; }
  world.add(soiHome);
  moonRoot.add(soiMoon);
  let soiShow = false;
  // Doğrultu çizgisi (L tuşu, boşlukta): aracın gittiği düz yol; bir çekim alanına giriyorsa giriş noktası ve süresi
  let headingShow = false;
  const hdPts = new Float32Array(6);
  const hdGeo = new LineGeometry();
  hdGeo.setPositions(hdPts);
  const hdMat = new LineMaterial({ color: 0xffe08a, linewidth: 2.4, transparent: true, opacity: 0.85, dashed: true, dashSize: 16, gapSize: 10, worldUnits: false, depthWrite: false, fog: false });
  hdMat.resolution.set(window.innerWidth, window.innerHeight);
  addEventListener('resize', () => hdMat.resolution.set(window.innerWidth, window.innerHeight));
  const hdLine = new Line2(hdGeo, hdMat);
  hdLine.frustumCulled = false; hdLine.visible = false; hdLine.renderOrder = 4;
  const hdMark = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: 0xffe08a, fog: false }));
  hdMark.visible = false;
  scene.add(hdLine, hdMark);
  let hdLabel = null, hdFootLabel = null;
  const hdFoot = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: 0x9ff09c, fog: false }));
  hdFoot.visible = false;
  const _hm = new THREE.Vector3(), _hd = new THREE.Vector3(), _hp = new THREE.Vector3();
  /** Işın–küre kesişimi: p'den d yönünde (birim) küreye ilk giriş uzaklığı ya da null */
  const rayHit = (p, d, c, R) => {
    _hm.subVectors(p, c);
    const b = _hm.dot(d), cc = _hm.lengthSq() - R * R;
    if (cc > 0 && b > 0) return null;
    const disc = b * b - cc;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    return t > 0 ? t : null;
  };
  const updateHeading = (inVoid) => {
    if (!hdLabel) { hdLabel = orbitLine._label('Giriş', '#ffe08a'); hdFootLabel = orbitLine._label('Yörünge', '#9ff09c'); scene.add(hdLabel, hdFootLabel, hdFoot); }
    hdLine.visible = hdMark.visible = hdLabel.visible = hdFoot.visible = hdFootLabel.visible = false;
    if (!(headingShow || mapCam.on) || !inVoid || onMoon || veh.speed < 0.5) return; // V'de her zaman, normalde L ile
    const p = veh.position, d = _hd.copy(veh.velocity).normalize();
    let best = null;
    for (const [B, c, R] of [[HOME_BODY, _mapZ0, R_SOI], [MOON_BODY, MOON_POS, MOON_SOI]]) {
      const t = rayHit(p, d, c, R);
      if (t !== null && (!best || t < best.t)) best = { B, t };
    }
    // En yakın nokta (dikmenin ayağı): yakalanınca yörüngenin kurulacağı yer
    let foot = null;
    if (best) {
      const c = best.B === MOON_BODY ? MOON_POS : _mapZ0;
      foot = footOf(_hp.copy(p).sub(c), veh.velocity, best.B);
      if (foot) foot.foot.add(c);
    }
    const len = best ? (foot && foot.alt >= best.B.top && veh.speed <= best.B.captureV ? foot.dist + 0 : best.t) : 25000;
    const end = _hp.copy(p).addScaledVector(d, len);
    hdPts[0] = p.x; hdPts[1] = p.y; hdPts[2] = p.z; hdPts[3] = end.x; hdPts[4] = end.y; hdPts[5] = end.z;
    hdGeo.setPositions(hdPts);
    hdLine.computeLineDistances();
    hdLine.visible = true;
    if (best) {
      hdMark.position.copy(end);
      hdMark.scale.setScalar(Math.max(1.5, end.distanceTo(camera.position) * 0.014));
      hdMark.visible = true;
      const ok = veh.speed <= best.B.captureV, low = foot && foot.alt < best.B.top;
      const entry = _hm.copy(p).addScaledVector(d, best.t);
      hdMark.position.copy(entry);
      hdLabel.userData.name = best.B.name;
      orbitLine._setLabelText(hdLabel, entry, `${Math.ceil(best.t / veh.speed)} sn${!ok ? ' · çok hızlı' : low ? (best.B.air ? ' · atmosfere girer!' : ' · yüzeye çarpar!') : ' · yakalanır'}`);
      if (foot && ok) {
        const fp = low ? foot.foot : end;
        hdFoot.position.copy(fp);
        hdFoot.scale.setScalar(Math.max(1.2, fp.distanceTo(camera.position) * 0.011));
        hdFoot.material.color.setHex(low ? 0xff6a5a : 0x9ff09c);
        hdFoot.visible = true;
        hdFootLabel.userData.name = low ? 'Çok alçak' : 'Yörünge';
        orbitLine._setLabelText(hdFootLabel, fp, fmtAlt(foot.alt));
      }
    }
  };
  const _mapZ0 = new THREE.Vector3();
  const MOON_SOI = MOON_BODY.R + MOON_BODY.soiAlt;
  /**
   * Doğrultunun cisme en yakın noktası (merkezden doğrultuya inilen dikmenin ayağı). p: cisim merkezli konum.
   * Döner: { foot, dist (o noktaya kalan yol), alt (ayağın yüzeyden yüksekliği) } ya da null (uzaklaşıyorsa)
   */
  const footOf = (p, vel, B) => {
    const sp = vel.length();
    if (sp < 0.5) return null;
    const d = vel.clone().divideScalar(sp);
    const dist = -p.dot(d);
    if (dist <= 0) return null;
    const foot = p.clone().addScaledVector(d, dist);
    return { foot, d, dist, alt: foot.length() - B.R };
  };
  // Otomatik yakalanma: çekim alanına sınır hızın altında girilirse araç doğrultusunda düz gider (hızı yavaşça
  // dairesel yörünge hızına yaklaşır) ve en yakın noktaya varınca o irtifada dairesel yörüngeye oturur.
  // En yakın nokta atmosferin (ayda yakın-yer sınırının) altındaysa yakalanmaz: oyuncu uyarılır.
  const tryCapture = (v, B) => {
    if (!v.inSpace) return false;
    if (v.speed >= B.captureV) notice(`${B.name} çekim alanına girdin; hızın kaçış hızının (${Math.round(B.captureV * 3.6)} km/sa) üstünde: düz geçiyorsun.`);
    else notice(`${B.name} çekim alanına girdin: bulunduğun irtifada yörüngeye oturdun (${fmtAlt(v.altitude)}).`);
    return false; // yörüngeye oturma artık yörünge kuralının kendisi (dairesel, bulunulan irtifada)
  };
  const stepCapture = (v, dt) => {
    const c = v.capturing;
    if ((v.throttle || 0) > 0.05) { v.capturing = null; notice('Otomatik yörüngeye alınma iptal edildi (motor çalıştı).'); return; }
    const vc = circularSpeed(c.rp);
    const sp = c.v0 + (vc - c.v0) * Math.min(1, c.go / c.dist); // hız yol boyunca dairesel hıza yaklaşır
    c.go = Math.min(c.dist, c.go + Math.max(1, sp) * dt);
    v.position.copy(c.start).addScaledVector(c.d, c.go);
    v.velocity.copy(c.d).multiplyScalar(sp);
    if (c.go >= c.dist) { // en yakın nokta: hız yarıçapa dik → tam dairesel yörünge
      v.velocity.copy(c.d).multiplyScalar(vc);
      v.capturing = null;
      v._escaped = false;
      notice(`${c.B.name} yörüngesine alındın (${fmtAlt(c.rp - c.B.R)}, ${Math.round(vc * 3.6)} km/sa).`);
    }
  };
  let onMoon = false;
  const curPlanet = () => (onMoon ? moon : planet);
  const setFrame = (toMoon) => {
    if (toMoon === onMoon) return;
    if (worldMap.isOpen) worldMap.close(); // açık harita öbür cismin haritası olur
    onMoon = toMoon;
    const sign = toMoon ? -1 : 1;
    const movers = veh ? [veh] : [];
    if (veh && veh.payload && veh.docked) movers.push(veh.payload); // roketin taşıdığı Gezgin
    for (const v of movers) {
      v.position.addScaledVector(MOON_POS, sign);
      v.body = toMoon ? MOON_BODY : HOME_BODY;
      v.planet = toMoon ? moon : planet;
      (toMoon ? scene : world).add(v.model);
      v._outSOI = false;
    }
    // Geride kalan, sürücüsüz ayrılmış ana itici öbür çerçevede kalamaz: kaldırılır
    for (const v of vehicles) if (v.spent && v.active && !movers.includes(v)) setActive(v, false);
    world.position.copy(MOON_POS).multiplyScalar(toMoon ? -1 : 0);
    moonRoot.position.copy(MOON_POS).multiplyScalar(toMoon ? 0 : 1);
    sky.clouds.position.copy(world.position);
    sky.planet = curPlanet();
    explosions.planet = curPlanet();
    chase.planet = curPlanet();
    camera.position.addScaledVector(MOON_POS, sign);
    chase.fresh = true;
    setBody(toMoon ? MOON_BODY : HOME_BODY);
  };


  player.onSwing = () => sfx.swing();
  // Ayak sesi: oyuncunun bastığı zemine göre (kaya/kütük üstü, pist betonu, kum, kazılmış toprak, orman, çayır)
  const stepSurface = () => {
    if (player._standingOn) return player._standingOn.step || 'stone';
    if (onMoon) return 'gravel'; // ay tozu
    const d = player.up, rw = runway;
    if (planet.onRunway(d.x, d.y, d.z)) return rw.local(d.x, d.y, d.z) && rw.inArea(rw.areas.heli) ? 'metal' : 'concrete';
    const n = _stepN, r = planet.surfaceRadius(d.x, d.y, d.z, n), h = r - planet.radius;
    if (planet._isDug(d.x, d.y, d.z)) return 'dirt';
    if (h < 1.6 || h > 100) return 'gravel';                 // kum / kar
    if (n.dot(d) < 0.8 || h > 45) return 'stone';           // kayalık yamaç
    if (planet._forestF(d.x, d.y, d.z) > 0.3 || planet.forestZone && d.distanceTo(planet.forestZone.center) * planet.radius < planet.forestZone.radius * 0.8) return 'dirt'; // orman zemini
    return 'grass';
  };
  const _stepN = new THREE.Vector3();
  player.onStep = (loud) => sfx.footstep(stepSurface(), loud);
  player.onLand = (loud) => sfx.footstep(stepSurface(), loud);

  const cam = new ThirdPersonCamera(camera, planet);
  const input = new Input(renderer.domElement);

  loadingEl.classList.add('hidden');
  overlayEl.classList.remove('hidden');
  // ESC menüsü: kamera omuz seçimi (tıklayınca oyun başlamasın)
  const shoulderBtns = document.querySelectorAll('#shoulder-select button');
  const renderShoulder = () => shoulderBtns.forEach((b) =>
    b.classList.toggle('active', (b.dataset.side === 'left') === (cam.shoulder < 0)));
  shoulderBtns.forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    cam.setShoulder(b.dataset.side);
    renderShoulder();
  }));
  renderShoulder();

  // ESC menüsü: ses seviyesi (sürgüye tıklamak oyunu başlatmasın)
  const volSlider = document.getElementById('volume');
  const volLabel = document.getElementById('volume-label');
  const volRow = document.getElementById('volume-setting');
  volSlider.value = Math.round(getVolume() * 100);
  volLabel.textContent = `${volSlider.value}%`;
  volSlider.addEventListener('input', () => {
    setVolume(volSlider.value / 100);
    volLabel.textContent = `${volSlider.value}%`;
  });
  volSlider.addEventListener('change', () => { initAudio(); sfx.pickup(); }); // bırakınca örnek ses
  for (const ev of ['click', 'mousedown', 'pointerdown']) volRow.addEventListener(ev, (e) => e.stopPropagation());

  // ESC menüsü: Devam Et / Sıfırla / Ayarlar (Kontroller, Ses)
  const pageMain = document.getElementById('menu-main'), pageSettings = document.getElementById('menu-settings');
  const showPage = (settings) => {
    pageMain.classList.toggle('hidden', settings); pageSettings.classList.toggle('hidden', !settings);
    document.getElementById('menu-teleport').classList.add('hidden'); // menü yeniden açılınca ışınlanma sayfası kapalı başlar
  };
  const tabBtns = document.querySelectorAll('#settings-tabs button');
  tabBtns.forEach((b) => b.addEventListener('click', () => {
    tabBtns.forEach((x) => x.classList.toggle('active', x === b));
    document.getElementById('tab-controls').classList.toggle('hidden', b.dataset.tab !== 'controls');
    document.getElementById('tab-sound').classList.toggle('hidden', b.dataset.tab !== 'sound');
    document.getElementById('tab-graphics').classList.toggle('hidden', b.dataset.tab !== 'graphics');
  }));
  document.getElementById('btn-settings').addEventListener('click', () => showPage(true));
  const pageTp = document.getElementById('menu-teleport');
  const showTp = (on) => { pageMain.classList.toggle('hidden', on); pageTp.classList.toggle('hidden', !on); };
  document.getElementById('btn-teleport').addEventListener('click', () => showTp(true));
  document.getElementById('btn-tp-back').addEventListener('click', () => showTp(false));
  document.getElementById('btn-tp-airport').addEventListener('click', () => { showTp(false); teleport('airport'); });
  document.getElementById('btn-tp-station').addEventListener('click', () => { showTp(false); teleport('station'); });
  document.getElementById('btn-tp-moon').addEventListener('click', () => { showTp(false); teleport('moon'); });
  // Ay üssündeki ışınlanma platformu: E ile menünün ışınlanma sayfası açılır
  let tpFromPad = false;
  const openTeleportMenu = () => {
    if (input.locked) { tpFromPad = true; document.exitPointerLock(); }
    else { showMenu(); showTp(true); }
  };
  document.getElementById('btn-back').addEventListener('click', () => showPage(false));
  document.getElementById('btn-resume').addEventListener('click', () => {
    initAudio();
    input.requestLock();
  });
  // Ekran durumu: 'play' (oyun), 'menu' (ESC menüsü), 'inventory' (TAB envanteri)
  const invScreen = new InventoryScreen(inventory, createCharacterModel());
  // Başlangıç aletleri hızlı erişimde: 1 = kazma, 2 = kürek
  inventory.put(0, 'jetpack'); // giyilebilir: envanterde göğüslük kutusuna sürükle
  const hotbar = new Hotbar(inventory);

  // Seçili hızlı erişim kutusundaki eşya karakterin eline (ve envanter önizlemesine) geçer
  const syncHeld = () => {
    const key = inventory.selectedItem ? inventory.selectedItem.key : null;
    player.setHeld(key);
    setHeldItem(invScreen.parts, key);
    // Giyim: karakter ve envanter önizlemesi
    const worn = { head: inventory.worn('head'), chest: inventory.worn('chest'), legs: inventory.worn('legs'), feet: inventory.worn('feet') };
    setWorn(player.parts, worn);
    player.jetpack = worn.chest === 'jetpack'; // Boşluk basılı: havada yüksel
    setWorn(invScreen.parts, worn);
  };
  syncHeld();
  invScreen.onMove = () => {
    hotbar.refresh();
    syncHeld();
  };
  let mode = 'menu';

  let menuOpenedAt = 0;
  const showMenu = () => {
    mode = 'menu';
    if (worldMap.isOpen) worldMap.close();
    menuOpenedAt = performance.now();
    showPage(false);
    overlayEl.classList.remove('hidden');
  };
  const openInventory = () => {
    mode = 'inventory';
    overlayEl.classList.add('hidden');
    input.keys.clear(); // açıkken karakter yürümeye devam etmesin
    invScreen.open();
    hotbar.show(false);
    if (input.locked) document.exitPointerLock(); // fare imleci görünsün
  };
  const closeInventory = (toMenu) => {
    invScreen.close();
    hotbar.show(!veh);
    if (toMenu) return showMenu();
    resume();
  };
  const resume = () => {
    mode = 'resuming';
    input.requestLock();
    // Tarayıcı kilidi reddederse menüyü göster
    setTimeout(() => { if (!input.locked && mode === 'resuming') showMenu(); }, 400);
  };

  // Menü ESC ile kapatıldıysa fare kilitli olmayabilir: oyun ekranına tıklayınca kilitlenir
  renderer.domElement.addEventListener('click', () => { if (mode === 'play' && !input.locked) { initAudio(); input.requestLock(); } });
  input.onLockChange = (locked) => {
    if (locked) {
      mode = 'play';
      overlayEl.classList.add('hidden');
    } else if (mode === 'play') {
      showMenu(); // ESC
      if (tpFromPad) showTp(true);
    }
    tpFromPad = false;
  };

  // Harita (M): oyunun üstünde açılır; oyun ve tüm kontroller çalışmaya devam eder
  const openMap = () => {
    if (mode === 'menu') { overlayEl.classList.add('hidden'); mode = 'play'; input.requestLock(); }
    if (onMoon && !moonMap) { moonMap = new WorldMap(moon, { moon: true }); moonMap.marks.push({ dir: moonbase.up.clone(), label: 'Selene Üssü' }); }
    worldMap = onMoon ? moonMap : homeMap;
    worldMap.open((veh ? veh.position : player.position).clone().normalize());
  };
  const closeMap = () => worldMap.close();

  // Bilgisayar (E): sahip olunan aracı hangarda, pistlerde, helikopter pistinde ya da rampada çıkar
  const nearTerminal = () => !veh && player.position.distanceTo(airfield.terminal) < 2.6;
  // Bir yere araç çıkarılınca orada duran (boş) diğer araçlar dünyadan kaldırılır. Kaldırılanların adları döner.
  const clearSpot = (v, spot) => {
    const at = spot.d.clone().normalize();
    const removed = [];
    for (const o of vehicles) {
      if (o === v || !o.active || o.occupied) continue;
      if (o.position.clone().normalize().angleTo(at) * planet.radius < 18) { setActive(o, false); removed.push(o.name); }
    }
    return removed;
  };
  // Hangar: boş olan ilk hangar (hepsi doluysa birincisi)
  const freeHangar = (v) => airfield.spots.hangars.find((sp) => !vehicles.some((o) => o !== v && o.active &&
    o.position.clone().normalize().angleTo(sp.d) * planet.radius < 12)) || airfield.spots.hangars[0];
  const spotOf = (where, v) => ({
    hangar: () => freeHangar(v), heli: () => airfield.spots.heli, runway2: () => airfield.spots.runway2, pad: () => airfield.spots.pad,
  }[where] || (() => plane.runwaySpot()))();
  // Sıfırla: hangar dışında kalan, içinde kimse olmayan araçlar kaldırılır
  const resetVehicles = () => {
    const removed = [];
    for (const o of vehicles) if (o.active && !o.occupied && !airfield.inHangar(o.position)) { setActive(o, false); removed.push(o.name); }
    closeHangar(false);
    notice(removed.length ? `Sıfırlandı: ${removed.join(', ')} kaldırıldı.` : 'Hangar dışında araç yok.');
  };
  const hangarMenu = new HangarMenu((id, where) => {
    const info = FLEET.find((p) => p.id === id);
    const v = vehicles.find((x) => x.id === id);
    const spot = spotOf(where, v);
    const removed = clearSpot(v, spot);
    if (v.isShip) v.home = spot; // kazada buraya döner
    v.park(spot);
    setActive(v, true);
    if ('propSpeed' in v) v.propSpeed = 0;
    closeHangar(false);
    const place = { hangar: 'hangarda', runway: '1. pistin başında, kalkışa', runway2: '2. pistin başında, kalkışa',
      heli: 'helikopter pistinde', pad: 'fırlatma rampasında' }[where];
    notice(`${info.name} ${place} hazır.` + (removed.length ? ` (${removed.join(', ')} kaldırıldı)` : ''));
  }, () => resetVehicles());
  const openHangar = () => {
    mode = 'hangar';
    if (worldMap.isOpen) worldMap.close();
    overlayEl.classList.add('hidden');
    input.keys.clear();
    hangarMenu.open();
    if (input.locked) document.exitPointerLock();
  };
  const closeHangar = (toMenu) => {
    hangarMenu.close();
    if (toMenu) showMenu();
    else resume();
  };

  // Uçağa binme / inme (E)
  const boardPlane = (v) => {
    const keepMap = mapCam.on && v.inSpace; // kademe ayırınca görünüm korunur
    if (!v.inSpace) v._escaped = false;
    veh = v;
    mapCam.on = keepMap;
    v.occupied = true;
    player.model.visible = false;
    hotbar.show(false);
    chase.fresh = true;
    chase.shakeT = 0; // yürürken biriken sarsıntı (ör. patlama) binince oynamasın
    chase.targetDistance = chase.distance = v.camDistance;
    setKeys(v);
    engineSound.start((v.c && v.c.jet) || v.isShip ? 'jet' : 'prop');
  };
  const exitPlane = () => {
    mapCam.on = false;
    const wasMoon = onMoon;
    if (onMoon) setFrame(false); // aydayken kaza: gezegene (doğma noktasına) dönülür
    const v = veh;
    v.occupied = false;
    veh = null;
    const ep = v.exitPoint(), d = ep.clone().normalize();
    const ground = planet.surfaceRadius(d.x, d.y, d.z) + 0.3;
    player.velocity.set(0, 0, 0);
    if (!wasMoon && !v.canExit() && ep.length() > ground + 2) {
      // Havada ya da hareket hâlinde inme: karakter aracın yanında belirir, aracın hızını alır ve düşer
      player.position.copy(ep);
      if (v.velocity) player.velocity.copy(v.velocity);
      player.grounded = false;
      // Pilotsuz araç havadaysa kontrolsüz düşer (takla atarak) ve yere çarpınca patlar
      if (!v.onGround && v.altitude > 0) {
        v.tumble = { w: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(1.6 + Math.random()), t: 0, kick: new THREE.Vector3() };
        v.throttle = 0;
      }
    } else player.position.copy(d).multiplyScalar(ground);
    if (wasMoon) player.position.copy(spawn).multiplyScalar(planet.surfaceRadius(spawn.x, spawn.y, spawn.z) + 0.3);
    player.model.visible = true;
    hotbar.show(true);
    engineSound.stop();
  };
  // Pilotsuz araç kontrolsüz düşüş: kanat taşımaz, takla atar (dönüş hızı giderek artar ve yön değiştirir),
  // yerçekimi ve hava direnciyle düşer; yere, suya ya da bir engele değince patlar.
  const _tq = new THREE.Quaternion(), _tu = new THREE.Vector3(), _tn = new THREE.Vector3();
  const tumbleStep = (v, dt) => {
    const T = v.tumble;
    T.t += dt;
    // dönüş: sık ve sert rastgele sarsıntılarla yön değiştirir ve hızla büyür (en fazla ~6 rad/s)
    T.w.x += (Math.random() - 0.5) * 14 * dt; T.w.y += (Math.random() - 0.5) * 14 * dt; T.w.z += (Math.random() - 0.5) * 14 * dt;
    if (Math.random() < 2.5 * dt) T.w.add(_tu.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(4)); // ani savrulma
    T.w.multiplyScalar(Math.min(1 + 1.6 * dt, 6 / Math.max(0.01, T.w.length())));
    const wl = T.w.length();
    v.quat.premultiply(_tq.setFromAxisAngle(_tu.copy(T.w).divideScalar(wl), wl * dt)).normalize();
    // Kanat taşımaz: yerçekimi tam etki eder, düşüş giderek hızlanır (hava direnci ancak ~95 m/s'de dengeler).
    // Yatay hız takla atan gövdede hızla söner: yol kavis çizerek aşağı döner.
    const up = _tn.copy(v.position).normalize();
    const r = v.position.length();
    let vv = v.velocity.dot(up);
    v.velocity.addScaledVector(up, -vv);                      // yatay kısım
    v.velocity.multiplyScalar(Math.exp(-0.45 * dt));
    const g = Math.max(gAt(r), 9.81) * 1.25; // küçük gezegende çekim irtifayla hızla zayıflar; düşüş yine de kararlı hissettirsin
    vv -= g * dt;
    if (vv < 0) vv += g * (vv / 120) ** 2 * dt;                // düşerken karesel hava direnci (~430 km/sa sınır)
    else vv *= Math.exp(-0.3 * dt);                            // tırmanırken atılan pilot: önce yavaşlar, sonra düşer
    v.velocity.addScaledVector(up, vv);
    // Hava çalkantısı: takla atan gövde yana savrulur (rastgele, sık değişen yatay itme)
    if (Math.random() < 3 * dt) T.kick.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(18);
    T.kick.addScaledVector(up, -T.kick.dot(up));
    v.velocity.addScaledVector(T.kick, dt);
    v.position.addScaledVector(v.velocity, dt);
    if (v.s !== undefined) v.s = v.velocity.length();
    if (v.model) { v.model.position.copy(v.position); v.model.quaternion.copy(v.quat); }
    const d = up;
    const floor = Math.max(planet.surfaceRadius(d.x, d.y, d.z), planet.seaLevel) + 1.2;
    const hitObstacle = planet.obstacleAt ? planet.obstacleAt(v.position, 2) : false;
    // Ağaç, kaya, bina vb.: aracın kendi çarpışma noktalarıyla (kanat ucu, burun, kuyruk…) denetlenir
    const check = v._checkCollisions || v._checkHits;
    if (check) { v._reset = false; check.call(v); if (v._reset) { v.tumble = null; return; } }
    if (v.position.length() < floor || hitObstacle || T.t > 120) {
      v.tumble = null;
      v._crash(v.position.length() < planet.seaLevel + 1.3 ? 'kontrolsüz düşüp suya çakıldı' : 'kontrolsüz düşüp yere çakıldı');
    }
  };
  // Patlama sesi uzaklıkla azalır (uzaklık iki katına çıkınca ses yaklaşık yarıya iner); 60 m'de yarı ses, 3 km'den ötesi duyulmaz
  const boomVolume = (d) => (d > 3000 ? 0 : 60 / (60 + d)) * (1 - Math.max(0, d - 2000) / 1000);
  // Kaza patlaması (tüm araçlar): ateş topu + duman, uzaklığa göre ses ve kamera sarsıntısı
  const explosions = new Explosions(scene, planet);
  const boom = (at, s = 1) => {
    at = at.clone();
    explosions.spawn(at, s);
    const d = camera.position.distanceTo(at);
    sfx.explosion(boomVolume(d), d);
    if (d < 250 && veh) chase.shake(1.4 * (1 - d / 250), 0.6); // takip kamerası yalnızca araçtayken çalışır
  };
  // Jet füzeleri (sol tık): çarptığı yerde patlar; araca çarparsa o araç da kaza yapar
  const missiles = new Missiles(scene, planet, (at, label) => {
    boom(at, 0.8);
    for (const v of vehicles) {
      if (v === veh || v.occupied || !v._crash || v.position.distanceTo(at) > 7) continue;
      v._crash('füze isabet etti');
    }
  });
  // Yörünge istasyonu: pistin kalkış doğrultusundaki düzlemde, atmosferin üstünde dairesel yörüngede döner
  const station = (() => {
    const start = runway.dirAt(0, 0).applyAxisAngle(SPACE_N, -1.2); // kalkışta istasyon biraz geride: yetişmek gerekir
    return new Station(world, planet, { alt: 2250, planeNormal: SPACE_N, startDir: start });
  })();
  // ---- Kenetlenme (istasyona 600 m'den yakınken) ----
  const dock = new Docking(station);
  // İstasyonun içinde yürüme: kenetliyken E ile girilir, hava kilidinde E ile gemiye dönülür
  const walk = new StationWalk(station);
  const enterStation = () => {
    mapCam.on = false;
    veh.occupied = false;
    walk.setPlace(station.model, station.interior, 'Ares Uydusu');
    walk.enter(player);
    engineSound.stop();
    notice(`Ares Uydusu'na girdin. W/A/S/D yürü · Shift koş · Boşluk zıpla · gemiye dönmek için hava kilidinde E.`);
  };
  // Yörünge topu: istasyondaki bilgisayardan (E) kullanılır; mermi yere değince patlama + krater
  const cannonImpact = (p) => {
    const up = p.clone().normalize();
    const d = camera.position.distanceTo(p);
    explosions.spawn(p.clone(), 6);
    explosions.spawn(p.clone().addScaledVector(up, 6), 4);  // üstte ikinci top: mantar gibi yükselen ateş
    sfx.explosion(cannon.active ? 0.7 : boomVolume(d), cannon.active ? 300 : d);
    if (!cannon.active && d < 400) chase.shake(1.6 * (1 - d / 400), 0.8);
    const t1 = new THREE.Vector3(1, 0, 0).cross(up); if (t1.lengthSq() < 1e-4) t1.set(0, 0, 1).cross(up);
    t1.normalize(); const t2 = up.clone().cross(t1);
    planet.dig(p, 11, 6); planet.dig(p, 5, 3);                                                     // krater: ortası derin, çevresi sığ
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; planet.dig(p.clone().addScaledVector(t1, Math.cos(a) * 7).addScaledVector(t2, Math.sin(a) * 7), 7, 2.4); }
    grass.invalidate(p);
  };
  const cannon = new OrbitalCannon({ station, planet, scene, camera, onImpact: cannonImpact, onFire: () => sfx.explosion(0.35, 40) });
  let nearComputer = false;
  const startCannon = () => { walk.faceComputer(); cannon.enter(); notice('Yörünge topu hazır: fareyle nişan al, sol tıkla ateş et. E: bilgisayardan kalk.'); };
  const stopCannon = () => { if (!cannon.active) return; cannon.exit(); notice('Bilgisayardan kalktın.'); };
  const leaveStation = (toShip = true) => {
    if (!walk.active) return;
    cannon.exit();
    walk.exit();
    if (toShip && veh) {
      veh.occupied = true;
      chase.fresh = true;
      setKeys(veh);
      engineSound.start('jet');
      notice(`Gemine döndün. K: Ares Uydusu'ndan ayrıl.`);
    }
  };
  const _svP = new THREE.Vector3();
  const atBase = () => walk.active && walk.M === moonbase.model;
  // Gemisiz yürürken görünüm ayarları için "araç yerine geçen" yer: istasyon ya da ay üssü
  const stationView = { get position() { return walk.M.getWorldPosition(_svP); }, get altitude() { return atBase() ? 3 : station.alt; }, heightAboveGround: 1e4, inSpace: true };
  // ---- Işınlanma (ESC menüsü): yalnızca karakter taşınır, araçlar olduğu yerde kalır ----
  const detachPlayer = () => {
    if (cannon.active) cannon.exit();
    if (walk.active) { leaveStation(false); walk.free = false; }
    if (!veh) return;
    if (onMoon || !veh.inSpace) { exitPlane(); return; } // atmosferde: pilotsuz araç (havadaysa) düşer
    // Uzayda: araç pilotsuz olarak yörüngesinde kalır
    stopAutoPlane();
    mapCam.on = false;
    veh.occupied = false; veh.throttle = 0;
    veh = null;
    engineSound.stop();
  };
  const teleport = (where) => {
    detachPlayer();
    setFrame(where === 'moon'); // ay üssü ay çerçevesinde
    player.velocity.set(0, 0, 0);
    if (where === 'moon') {
      hotbar.show(false);
      walk.setPlace(moonbase.model, moonbase.interior, 'Selene Üssü');
      walk.enter(player);
      walk.free = true;
      walk.pos.copy(moonbase.interior.spawn);
      moonbase.flash();
      notice(`Selene Üssü'ne ışınlandın. Ay çekimi düşük: zıpla! Platformda E: ışınlanma menüsü.`);
    } else if (where === 'airport') {
      player.position.copy(spawn).multiplyScalar(planet.surfaceRadius(spawn.x, spawn.y, spawn.z) + 0.3);
      player.model.visible = true;
      hotbar.show(true);
      cam.reset && cam.reset(player);
      notice('Havalimanına ışınlandın.');
    } else {
      hotbar.show(false);
      walk.setPlace(station.model, station.interior, 'Ares Uydusu');
      walk.enter(player);
      walk.free = true;
      walk.placeAtComputer();
      notice(`Ares Uydusu'na ışınlandın. E: yörünge topu.`);
    }
    initAudio();
    input.requestLock();
  };
  // ---- Ay yüzeyinde yürüme (astronot): oyuncu etkin cismin (gezegen ya da ay) yüzeyinde yürür ----
  // Aydayken düşük çekim, ay üssünün platformu/rampası/pisti ek zemin; model ay grubunda durur.
  const syncPlayerBody = () => {
    const P = curPlanet();
    if (player.planet !== P) {
      player.planet = P; cam.planet = P;
      player.setGravity(onMoon ? moonbase.interior : null);
      player.extraFloor = onMoon ? moonbase.floorAt : null;
    }
    const par = onMoon ? moon.group : world;
    if (!walk.active && player.model.parent !== par) par.add(player.model);
  };
  // Hava kilidinden dışarı: kapının önünde, kapıya sırtı dönük
  const goOutside = () => {
    walk.exit();
    walk.free = false;
    syncPlayerBody();
    player.position.copy(moonbase.outsideSpawn());
    player.velocity.set(0, 0, 0);
    player.grounded = false; player.jetFlying = false; player.crouching = false;
    player.frame.copy(moonbase.model.quaternion);
    player.yaw = player.targetYaw = 0;
    cam.yaw = 0; cam.pitch = 0.3; cam.fit = undefined;
    player.model.visible = true;
    hotbar.show(true);
    notice('Ay yüzeyindesin! Çekim düşük: Boşluk ile uzun zıpla. Rampa iniş pistine iner. Üsse dönmek için kapının önünde E.');
  };
  // Dışarıdan üsse: hava kilidinin içinde, salona dönük
  const goInside = () => {
    hotbar.show(false);
    walk.setPlace(moonbase.model, moonbase.interior, 'Selene Üssü');
    walk.enter(player);
    walk.free = true;
    walk.pos.copy(moonbase.airlockSpawn);
    walk._sync(0);
    notice(`Selene Üssü'ne girdin. Platformda E: ışınlanma menüsü.`);
  };
  // Ayda araçtan inme: araç yerde ve duruyorsa, karakter yanında ay yüzeyine iner
  const exitOnMoon = () => {
    const v = veh;
    if (!v.canExit()) { notice('Araçtan inmek için önce ay yüzeyine in ve dur.'); return; }
    mapCam.on = false;
    v.occupied = false;
    veh = null;
    syncPlayerBody();
    const ep = v.exitPoint(), d = ep.clone().normalize();
    const ground = Math.max(moon.surfaceRadius(d.x, d.y, d.z), moonbase.floorAt(ep)) + 0.3;
    player.position.copy(d).multiplyScalar(ground);
    player.velocity.set(0, 0, 0);
    player.model.visible = true;
    hotbar.show(true);
    engineSound.stop();
    notice('Ay yüzeyine indin. Araca dönmek için yanında E.');
  };
  const inDockZone = () => !!(veh && veh.inSpace && !onMoon && veh.position.distanceTo(station.position) < DOCK_ZONE);
  const stepDock = (dt) => {
    if (dock.busy && (!veh || dock.state.veh !== veh)) dock.release();
    if (!veh || !veh.inSpace || onMoon || mode !== 'play') return;
    const ev = dock.step(dt, veh);
    if (ev === 'capture') { stopAutoPlane(); notice('Mıknatıs yakaladı: kapıya çekiliyorsun…'); }
    else if (ev === 'docked') notice(`Ares Uydusu'na kenetlendin! (K: ayrıl)`);
  };
  const portW = new THREE.Vector3();

  // ---- Hedef seçimi (Y): yardımlar seçili hedefe göre çalışır ----
  // Her hedef etkin çerçevede (gezegen ya da ay merkezli) konum/hız verir; n: yörünge düzlemi normali (yoksa null)
  const TARGETS = [
    { name: 'Ares Uydusu', state: (P, V) => { P.copy(station.position); V.copy(station.velocity); if (onMoon) P.sub(MOON_POS); return station.n; }, obj: () => station.model },
    { name: 'Ay', moon: true, state: (P, V) => { P.copy(MOON_POS); V.set(0, 0, 0); if (onMoon) P.set(0, 0, 0); return null; }, obj: () => moon.group },
  ];
  let target = null;
  const _tgP = new THREE.Vector3(), _tgV = new THREE.Vector3(), _tgN = new THREE.Vector3(), _tgW = new THREE.Vector3();
  /** Seçili hedefe göre: uzaklık, yaklaşma hızı (+ yaklaşıyor), düzlem farkı (derece; hesaplanamıyorsa null) */
  const targetInfo = (v) => {
    const n = target.state(_tgP, _tgV);
    const toT = _tgW.copy(_tgP).sub(v.position);
    const dist = toT.length();
    const close = dist > 1e-3 ? _tgN.copy(v.velocity).sub(_tgV).dot(toT) / dist : 0;
    let plane = null;
    _tgN.crossVectors(v.position, v.velocity);
    if (_tgN.lengthSq() > 1e-6 && !(target.moon && onMoon)) {
      _tgN.normalize();
      if (target.moon) plane = Math.asin(Math.min(1, Math.abs(_tgN.dot(_tgP.normalize())))) * 57.2958; // ay yörünge düzleminden ne kadar dışarıda
      else if (n && !onMoon) plane = Math.acos(Math.max(-1, Math.min(1, _tgN.dot(n)))) * 57.2958;    // iki yörünge düzlemi arası açı
    }
    if (target.moon) return { dist: dist - moon.radius, close, plane };
    return { dist, close, plane };
  };
  // Ekranda hedef işareti
  const tgEl = document.createElement('div');
  tgEl.id = 'target-mark';
  Object.assign(tgEl.style, { position: 'fixed', left: 0, top: 0, pointerEvents: 'none', display: 'none', zIndex: 5, color: '#ffb27a',
    font: '600 13px system-ui, sans-serif', textShadow: '0 1px 2px #000', whiteSpace: 'nowrap', transform: 'translate(-50%, -50%)', textAlign: 'center' });
  tgEl.innerHTML = '<div style="width:22px;height:22px;margin:0 auto 2px;border:2px solid #df6a2e;transform:rotate(45deg)"></div><span></span>';
  document.body.appendChild(tgEl);
  const tgLabel = tgEl.querySelector('span');
  const _tgS = new THREE.Vector3();
  const updateTargetMark = () => {
    if (!target || !veh || mode !== 'play' || walk.active) { tgEl.style.display = 'none'; return; }
    const atPort = target === TARGETS[0] && inDockZone();
    if (atPort) { station.portWorld(portW, null); _tgS.copy(portW).add(world.position).project(camera); }
    else target.obj().getWorldPosition(_tgS).project(camera);
    let x = _tgS.x, y = _tgS.y;
    const behind = _tgS.z > 1;
    if (behind) { x = -x; y = -y; }
    const edge = behind || Math.abs(x) > 0.95 || Math.abs(y) > 0.9;
    if (edge) { const k = Math.min(0.95 / Math.max(Math.abs(x), 1e-3), 0.9 / Math.max(Math.abs(y), 1e-3)); x *= k; y *= k; } // ekran kenarına sabitle
    tgEl.style.display = '';
    tgEl.style.left = `${(x * 0.5 + 0.5) * innerWidth}px`;
    tgEl.style.top = `${(-y * 0.5 + 0.5) * innerHeight}px`;
    tgEl.style.opacity = edge ? '0.75' : '1';
    const info = targetInfo(veh);
    const txt = atPort && dock.info ? (dock.docked ? 'Kenetli' : `Kapı · ${dock.info.dist.toFixed(1)} m`) : `${target.name} · ${fmtAlt(info.dist)}${target === TARGETS[0] ? ` · ${kmh(station.speed)}` : ''}`;
    if (tgLabel.textContent !== txt) tgLabel.textContent = txt;
  };
  // ---- Düğüm noktaları: yörüngenin hedef düzlemini kestiği iki nokta ----
  // Gelecek yörünge sayısal olarak ilerletilir (çekim yasası Kepler değil), hedef düzlemini kestiği anlar bulunur.
  // Her düğümde: konum, kalan süre ve düzlemi eşlemek için gereken hız değişimi (Δv; yerel eksenlerde).
  const nodeMarks = [0, 1].map(() => {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: 0xff7ad9, fog: false, depthTest: false }));
    m.renderOrder = 5; m.visible = false; m.frustumCulled = false;
    const label = orbitLine._label('Düğüm', '#ff9ae4');
    scene.add(m, label);
    return { m, label };
  });
  let nodes = null, nodeT = 0;
  const _np = new THREE.Vector3(), _nv = new THREE.Vector3(), _na = new THREE.Vector3(), _nh = new THREE.Vector3(), _nw = new THREE.Vector3();
  const accel = (p, out) => { const r = p.length(); return out.copy(p).multiplyScalar(-gAt(r) / r); };
  const findNodes = (v, n) => {
    const p = _np.copy(v.position), u = _nv.copy(v.velocity);
    const o = v.orbit, Tmax = o && o.closed && isFinite(o.period) ? Math.min(o.period * 1.05, 4000) : 600;
    const h = 0.25, found = [];
    let s0 = p.dot(n), t = 0;
    accel(p, _na);
    while (t < Tmax && found.length < 2) {
      orbitStep(p, u, h); // yörünge kuralıyla ileri hesap
      t += h;
      const r = p.length();
      if (r < curPlanet().radius || r > R_SOI) break; // yüzeye iner ya da çekim alanından çıkar
      const s1 = p.dot(n);
      if (t > h * 1.5 && (s0 < 0) !== (s1 < 0)) {
        const f = s0 / (s0 - s1);                       // kesişime doğrusal yaklaştır
        const at = p.clone().addScaledVector(u, -h * (1 - f));
        const vel = u.clone();
        // Δv: hızın düzlem dışı bileşeni kaldırılır, büyüklük korunur (düzlem değişimi)
        const want = vel.clone().addScaledVector(n, -vel.dot(n)).setLength(vel.length());
        const dv = want.sub(vel);
        // Yerel eksenler: ileri (gidiş), normal (yörünge düzlemine dik), radyal (dışarı)
        const fw = vel.clone().normalize(), nm = _nh.crossVectors(at, vel).normalize(), rd = _nw.crossVectors(fw, nm);
        found.push({ pos: at, t: t - h * (1 - f), dv: dv.length(), local: [dv.dot(fw), dv.dot(nm), dv.dot(rd)] });
      }
      s0 = s1;
    }
    return found;
  };
  // Ateşleme yönü işareti (araç görünümünde): ilk düğümdeki Δv yönü, aracın şu anki yerel eksenlerinde
  const burnEl = document.createElement('div');
  Object.assign(burnEl.style, { position: 'fixed', left: 0, top: 0, pointerEvents: 'none', display: 'none', zIndex: 5, color: '#ff9ae4',
    font: '600 13px system-ui, sans-serif', textShadow: '0 1px 2px #000', whiteSpace: 'nowrap', transform: 'translate(-50%, -50%)', textAlign: 'center' });
  burnEl.innerHTML = '<div style="width:20px;height:20px;margin:0 auto 2px;border:2px solid #ff7ad9;border-radius:50%;box-shadow:inset 0 0 0 5px rgba(255,122,217,0.35)"></div><span></span>';
  document.body.appendChild(burnEl);
  const burnLabel = burnEl.querySelector('span');
  const _bd = new THREE.Vector3(), _bs = new THREE.Vector3();
  const updateNodes = (dt) => {
    let n = null;
    const ok = target && veh && mode === 'play' && veh.inSpace && !onMoon && (n = target.state(_tgP, _tgV)) && veh.orbit;
    // Kenetliyken ya da düzlemler zaten aynıyken düğüm anlamsız (konumu belirsizleşip zıplar): gösterme
    if (!ok || dock.busy || !(targetInfo(veh).plane > 0.05)) nodes = null;
    else if ((nodeT -= dt) <= 0) { nodeT = 0.25; nodes = findNodes(veh, n); }
    else if (nodes) for (const nd of nodes) nd.t -= dt;
    const plane = ok ? targetInfo(veh).plane : null;
    const show = nodes && plane !== null && plane > 0.05;
    nodeMarks.forEach((k, i) => {
      const nd = show && mapCam.on ? nodes[i] : null;
      k.m.visible = !!nd;
      if (!nd) { k.label.visible = false; return; }
      k.m.position.copy(nd.pos);
      k.m.scale.setScalar(Math.max(2, nd.pos.distanceTo(camera.position) * 0.012));
      orbitLine._setLabelText(k.label, nd.pos, `${Math.max(0, Math.ceil(nd.t))} sn · ${Math.round(nd.dv)} m/s`);
    });
    // Araç görünümünde ateşleme yönü
    const nd = show && !mapCam.on ? nodes[0] : null;
    if (!nd) { burnEl.style.display = 'none'; return; }
    const fw = _bs.copy(veh.velocity).normalize(), nm = _nh.crossVectors(veh.position, veh.velocity).normalize(), rd = _nw.crossVectors(fw, nm);
    _bd.copy(fw).multiplyScalar(nd.local[0]).addScaledVector(nm, nd.local[1]).addScaledVector(rd, nd.local[2]).normalize();
    const sp = _bs.copy(veh.position).addScaledVector(_bd, 2000).project(camera);
    if (sp.z > 1 || Math.abs(sp.x) > 1 || Math.abs(sp.y) > 1) { burnEl.style.display = 'none'; return; }
    burnEl.style.display = '';
    burnEl.style.left = `${(sp.x * 0.5 + 0.5) * innerWidth}px`;
    burnEl.style.top = `${(-sp.y * 0.5 + 0.5) * innerHeight}px`;
    const txt = nd.t < 2 ? `ŞİMDİ ateşle · Δv ${Math.round(nd.dv)} m/s` : `Düzlem ateşlemesi · ${Math.ceil(nd.t)} sn · Δv ${Math.round(nd.dv)} m/s`;
    if (burnLabel.textContent !== txt) burnLabel.textContent = txt;
  };
  // ---- Otopilot: düzlemi eşle (N) ----
  // Burnu ilk düğümdeki ateşleme yönüne kilitler, düğüme yarım yanma süresi kala gazı kendisi açar, gereken Δv
  // verilince keser. Kalan fark büyükse bir sonraki düğümde düzeltir. Elle dönme ya da W/S ile iptal olur.
  let autoPlane = null;
  const _ad = new THREE.Vector3(), _af = new THREE.Vector3(), _an = new THREE.Vector3(), _ar = new THREE.Vector3(), _ano = new THREE.Vector3();
  const burnDirNow = (local, out) => { // düğümde hesaplanan Δv yönü, aracın şu anki yerel eksenlerinde
    const fw = _af.copy(veh.velocity).normalize(), nm = _an.crossVectors(veh.position, veh.velocity).normalize(), rd = _ar.crossVectors(fw, nm);
    return out.copy(fw).multiplyScalar(local[0]).addScaledVector(nm, local[1]).addScaledVector(rd, local[2]).normalize();
  };
  const stopAutoPlane = (msg) => {
    if (!autoPlane) return;
    const v = autoPlane.veh;
    v.autoThrottle = null;
    if (v.space && v.space.lock === 'dir') v.space.lock = null;
    autoPlane = null;
    if (msg) notice(msg);
  };
  const startAutoPlane = () => {
    if (autoPlane) return stopAutoPlane('Düzlem eşleme iptal edildi.');
    if (!veh || !veh.inSpace || !veh.space || veh.canOrbit === false) return notice('Düzlem eşleme yalnızca uzayda çalışır.');
    if (!target || target.moon) return notice('Önce hedefi seç (Y: Ares Uydusu).');
    if (onMoon) return notice('Ayın çekim alanında düzlem eşleme yok.');
    const pl = targetInfo(veh).plane;
    if (pl !== null && pl < 0.1) return notice('Yörüngen zaten hedefle aynı düzlemde.');
    autoPlane = { veh, phase: 'wait', tries: 0, total: 0, done: 0, local: null, locked: false };
    notice('Düzlem eşleniyor: düğüme kadar beklenecek, ateşleme otomatik (J: iptal).');
  };
  const stepAutoPlane = (dt) => {
    if (!autoPlane) return;
    const v = veh;
    if (v !== autoPlane.veh || !v.inSpace || !target || target.moon || onMoon) return stopAutoPlane('Düzlem eşleme durdu.');
    if (input.down('KeyW') || input.down('KeyS') || input.down('KeyZ')) return stopAutoPlane('Düzlem eşleme iptal edildi (elle gaz).');
    if (autoPlane.locked && v.space.lock !== 'dir') return stopAutoPlane('Düzlem eşleme iptal edildi (elle döndürme).');
    const acc = v.spaceAcc || (v.c && v.c.ACCEL) || 4;
    const plane = targetInfo(v).plane;
    if (autoPlane.phase === 'wait') {
      v.autoThrottle = 0;
      if (plane !== null && plane < 0.1) return stopAutoPlane(`Düzlem eşlendi (fark ${plane.toFixed(2)}°).`);
      const nd = nodes && nodes[0];
      if (!nd) return;
      v.space.lockDir.copy(burnDirNow(nd.local, _ad));
      v.space.lock = 'dir';
      autoPlane.locked = true;
      const dur = nd.dv / acc;
      const nose = _ano.set(0, 0, -1).applyQuaternion(v.quat);
      if (nd.t <= dur / 2 + 0.1 && nose.dot(_ad) > 0.99) {
        autoPlane.phase = 'burn'; autoPlane.total = nd.dv; autoPlane.done = 0; autoPlane.speed = v.velocity.length();
      }
    } else {
      // Canlı hedef: hızın hedef düzlemindeki bileşeni, yanma başındaki büyüklükte (enerji korunur)
      const n = target.state(_tgP, _tgV);
      const want = _ad.copy(v.velocity).addScaledVector(n, -v.velocity.dot(n)).setLength(autoPlane.speed);
      const dvv = want.sub(v.velocity);
      const left = dvv.length();
      autoPlane.done += dt;
      if (left > 0.05) { v.space.lockDir.copy(dvv).normalize(); v.space.lock = 'dir'; }
      if (left <= 0.05 || autoPlane.done > (2 * autoPlane.total) / acc + 3) {
        v.autoThrottle = 0;
        if (plane !== null && plane < 0.3) return stopAutoPlane(`Düzlem eşlendi (fark ${plane.toFixed(2)}°).`);
        if (++autoPlane.tries >= 3) return stopAutoPlane(`Düzlem eşleme bitti, kalan fark ${plane === null ? '?' : plane.toFixed(1)}°.`);
        autoPlane.phase = 'wait'; // kalan fark: sonraki düğümde düzelt
        return;
      }
      // Burun ateşleme yönüne oturmadıysa gaz kısılır (yanlış yöne itmesin)
      const align = _ano.set(0, 0, -1).applyQuaternion(v.quat).dot(v.space.lockDir);
      v.autoThrottle = align > 0.98 ? Math.min(1, Math.max(0.05, left / (acc * 0.5))) : 0;
    }
  };
  const cycleTarget = () => {
    const i = target ? TARGETS.indexOf(target) + 1 : 0;
    target = i < TARGETS.length ? TARGETS[i] : null;
    notice(target ? `Hedef: ${target.name} (Y: sonraki hedef)` : 'Hedef kaldırıldı (Y: hedef seç).');
  };
  missiles.onFire = (at) => sfx.missile(boomVolume(camera.position.distanceTo(at)) * 1.6);
  // Uçaklar kazada pistin başına döner (orada duran başka araç kaldırılır)
  for (const v of [plane, ...jets]) v.onCrash = (reason) => {
    if (v.occupied) exitPlane();
    boom(v.crashAt || v.position, v.c.jet ? 1.2 : 1);
    clearSpot(v, plane.runwaySpot());
    notice(`${v.name} kaza yaptı (${reason})! Pistin başına geri getirildi.`);
  };
  // Atmosfer sınırı (ATMO_TOP): çıkışta güçlü, girişte hafif sarsıntı
  for (const v of vehicles) if (!v.isShip) v.onLaunch = (k) => chase.shake(0.6, 0.25 * k); // frenli kalkış sarsıntısı
  for (const v of [ship, capsule]) v.onCruise = (on) => {
    if (v !== veh) return;
    notice(on ? 'Seyir motoru açılıyor… Boşlukta ve kaçış yörüngesinde motor çok daha güçlü (hızlanma ve fren kısa sürer).' : 'Yörüngeye girdin: seyir motoru kapanıyor, normal motora dönülüyor.');
  };
  for (const v of [ship, capsule, rocket, ...jets]) v.onAtmosphere = (out) => {
    v.reentry = !out; // yörüngeden dönüş: sürtünme katmanında efekt hızdan bağımsız hep var
    if (!v.occupied || onMoon) return; // ayda hava yok: sınır yalnızca yakın-yer modu
    chase.shake(out ? 1.8 : 1.2, out ? 0.55 : 0.35);
    notice(out ? `Atmosferden çıktın! Yatay hızın ${kmh(FALL_V)} üstündeyse bu irtifada dairesel yörüngedesin.${v.isShip ? ' Uzayda: Z ana motor · W/S/A/D ve Boşluk/Shift kayma · Q/E dön.' : ''}` : 'Atmosfere giriş: hava sürtünmesi başladı.');
  };
  ship.onCrash = (reason) => {
    if (ship.occupied) exitPlane();
    boom(ship.crashAt || ship.position, 1.1);
    clearSpot(ship, ship.home);
    notice(`Gezgin kaza yaptı (${reason})! Kalkış noktasına geri getirildi.`);
  };
  // ESC → Sıfırla: oyuncu araçtan iner, doğma noktasına (hangarların başı) döner; tüm hava araçları kaldırılır
  document.getElementById('btn-reset').addEventListener('click', () => {
    if (veh) exitPlane();
    for (const o of vehicles) { o.occupied = false; setActive(o, false); }
    player.position.copy(spawn).multiplyScalar(planet.surfaceRadius(spawn.x, spawn.y, spawn.z) + 0.3);
    player.velocity.set(0, 0, 0);
    initAudio();
    input.requestLock();
    notice('Oyun sıfırlandı: hava araçları temizlendi, hangarların başına dönüldü.');
  });
  rocket.onCrash = (reason) => {
    if (rocket.occupied) exitPlane();
    boom(rocket.crashAt || rocket.position, 1.3);
    clearSpot(rocket, rocket.home);
    notice(`Roket kaza yaptı (${reason})! Fırlatma rampasına geri getirildi.`);
  };
  // Ayrılan ana itici yere düştü ya da uzakta kayboldu
  rocket.onGone = (at) => {
    setActive(rocket, false);
    if (!at) return; // uzayda kayboldu
    explosions.spawn(at, 1.3);
    const d = camera.position.distanceTo(at);
    sfx.explosion(boomVolume(d), d); // uzaktaysa daha kısık ve gecikmeli
    if (d < 250 && veh) chase.shake(1.4 * (1 - d / 250), 0.6); // takip kamerası yalnızca araçtayken çalışır
  };
  capsule.onCrash = (reason) => {
    if (capsule.occupied) exitPlane();
    boom(capsule.crashAt || capsule.position, 1);
    setActive(capsule, false);
    clearSpot(rocket, rocket.home);
    rocket.park();
    setActive(rocket, true);
    notice(`Gezgin kaza yaptı (${reason})! Roket fırlatma rampasında yeniden hazır.`);
  };
  osprey.onCrash = (reason) => {
    if (osprey.occupied) exitPlane();
    boom(osprey.crashAt || osprey.position, 1.2);
    clearSpot(osprey, osprey.home);
    notice(`Osprey kaza yaptı (${reason})! Helikopter pistine geri getirildi.`);
  };

  // C basılı tutulunca (uzay/yörünge dışında) kamera burnun önüne geçip arkaya bakar
  let lookBackKey = false;
  addEventListener('keydown', (e) => { if (e.code === 'KeyC') lookBackKey = true; });
  addEventListener('keyup', (e) => { if (e.code === 'KeyC') lookBackKey = false; });
  addEventListener('blur', () => { lookBackKey = false; });
  addEventListener('keydown', (e) => {
    // Menü ESC ile kapandıysa fare kilidi bir sonraki tuşta gelir (tarayıcı ESC'yle kilide izin vermez,
    // diğer tuşlar ise kullanıcı etkileşimi sayılır)
    if (mode === 'play' && !input.locked && e.code !== 'Escape') input.requestLock();
    if (e.repeat) return;
    if (walk.active && mode === 'play' && !['KeyE', 'Escape', 'Tab', 'KeyH', 'KeyM'].includes(e.code)) return; // istasyonun içinde araç tuşları çalışmaz
    if (e.code === 'Tab') {
      if (mode === 'inventory') closeInventory(false);
      else if (mode !== 'hangar') { if (worldMap.isOpen) closeMap(); openInventory(); }
    } else if (e.code === 'KeyM') {
      if (worldMap.isOpen) closeMap();
      else if (mode === 'play' || mode === 'menu') openMap();
    } else if (e.code === 'Escape' && mode === 'menu' && performance.now() - menuOpenedAt > 300) { // menüyü açan ESC değil
      // Menü açıkken ESC: ayarlar açıksa da menü kapanır, oyuna dönülür. Tarayıcı ESC tuşuyla fare kilidine
      // izin vermeyebilir: o zaman oyun sürer, kamera için ekrana bir kez tıklamak yeter.
      overlayEl.classList.add('hidden');
      mode = 'play';
      input.requestLock();
      setTimeout(() => { if (!input.locked && mode === 'play') notice('Fare kilidi ilk tuşa basınca ya da tıklayınca gelir.'); }, 300);
    } else if (e.code === 'Escape' && mode === 'inventory') {
      closeInventory(true);
    } else if (mode === 'hangar' && (e.code === 'Escape' || e.code === 'KeyE')) {
      closeHangar(e.code === 'Escape');
    } else if (e.code === 'KeyG' && mode === 'play' && veh) {
      if (!veh.toggleGear()) notice('Yerdeyken tekerlekler kapatılamaz.');
    } else if (e.code === 'KeyL' && mode === 'play' && veh && veh.inSpace) {
      headingShow = !headingShow;
      notice(headingShow ? 'Doğrultu çizgisi açık: boşlukta aracın gittiği düz yol (L: kapat).' : 'Doğrultu çizgisi kapatıldı (V görünümünde her zaman görünür).');
    } else if (e.code === 'KeyB' && mode === 'play' && veh && mapCam.on) {
      soiShow = !soiShow;
      notice(soiShow ? 'Çekim alanları gösteriliyor: mavi gezegen, mor ay (B: gizle).' : 'Çekim alanları gizlendi.');
    } else if (e.code === 'KeyH' && mode === 'play' && veh) {
      keysUi.open = !(keysUi.open || keysUi.t > 0);
      keysUi.t = 0;
      showKeys();
    } else if (e.code === 'KeyC' && mode === 'play' && veh && veh.inSpace && veh.space && veh.canOrbit !== false) {
      notice(veh.space.cycleLock() === 'pro' ? 'Burun yörünge yönünde (C: ters yön, okla döndür: kilidi kaldır).'
        : 'Burun yörüngenin ters yönünde (C: gidiş yönü).');
    } else if (e.code === 'KeyY' && mode === 'play' && veh) {
      cycleTarget();
    } else if (e.code === 'KeyJ' && mode === 'play' && veh) {
      // J: yalnızca düzlemi eşle (yörünge düzlemini hedefinkiyle aynı yap); tekrar basınca iptal
      if (autoPlane) stopAutoPlane('Düzlem eşleme iptal edildi.');
      else startAutoPlane();
    } else if (e.code === 'KeyK' && mode === 'play' && veh && dock.docked) {
      // K: yalnızca kenetli olduğun yerden ayrıl (bağlanma mıknatısla, kendiliğinden olur)
      dock.undock(); notice(`Ares Uydusu'ndan ayrıldın: yavaşça geri itildin.`);
    } else if (e.code === 'KeyV' && mode === 'play' && veh) {
      if (!veh.inSpace && !mapCam.on) notice('Yörünge görünümü yalnızca uzayda açılır.');
      else {
        mapCam.on = !mapCam.on;
        if (!mapCam.on) chase.fresh = true;
        notice(mapCam.on ? 'Yörünge görünümü: fare ile döndür, tekerlek ile yakınlaş, B: çekim alanları (V: kapat).' : 'Araç kamerasına dönüldü.');
      }
    } else if (e.code === 'KeyF' && mode === 'play' && veh && veh.separate) {
      // Kademe ayırma: ana itici bırakılır, oyuncu Gezgin'e geçer
      const s = veh.payload;
      if (!veh.docked) notice('Ayrılacak kademe kalmadı.');
      else if (!veh.separate()) notice('Kademe ayırmak için önce havalan.');
      else {
        veh.occupied = false;
        setActive(s, true);
        boardPlane(s);
        chase.shake(0.9, 0.35);
        sfx.hit(true);
        notice('Ana itici ayrıldı! Artık Gezgin\'lesin: W ana motor, Boşluk/Shift dikey iticiler.');
      }
    } else if (e.code === 'KeyX' && mode === 'play' && veh && veh.toggleMode) {
      if (!veh.toggleMode()) notice('Motorlar yerde öne çevrilemez: önce helikopter modunda kalk.');
    } else if (e.code === 'KeyE' && mode === 'play') {
      const near = vehicles.find((v) => v.active && v.canBoard(player.position));
      if (cannon.active) stopCannon();
      else if (walk.active) {
        if (walk.atComputer) { if (atBase()) openTeleportMenu(); else startCannon(); }
        else if (walk.atAirlock && atBase()) goOutside();
        else if (walk.atAirlock) {
          if (!veh && dock.docked && dock.state.veh) { veh = dock.state.veh; hotbar.show(false); } // ışınlanıp gelince kenetli gemiye binilebilir
          if (veh) leaveStation();
          else notice('Kenetli gemi yok. Dönmek için ESC → Işınlan → Havalimanı.');
        }
        else notice(atBase() ? `Işınlanmak için ortadaki parlayan platforma çık ve E'ye bas.` : 'Gemiye dönmek için hava kilidine (kenetlenme kapısının olduğu tünele) git.');
      } else if (veh && dock.docked && dock.state.veh === veh) {
        enterStation();
      } else if (veh) {
        if (onMoon) exitOnMoon();
        else if (!veh.canExit() && veh.altitude > ATMO_TOP) { /* uzayda E kayma iticisi: inilmez */ }
        else exitPlane();
      } else if (onMoon && moonbase.atDoorOutside(player.position)) {
        goInside();
      } else if (nearTerminal()) {
        openHangar();
      } else if (near) {
        boardPlane(near);
      }
    } else if (mode === 'play' && /^Digit[1-5]$/.test(e.code)) {
      hotbar.select(Number(e.code.slice(5)) - 1); // 1-5: hızlı erişim kutusunu seç
      syncHeld();
    }
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    post.setSize(window.innerWidth, window.innerHeight);
  });

  // Ctrl+W gibi tarayıcı kısayolları sekmeyi kapatabilir: kapatmadan önce sor
  addEventListener('beforeunload', (e) => {
    e.preventDefault();
    e.returnValue = '';
  });

  // Hata ayıklama için tarayıcı konsolundan erişim: game.inventory, game.player ...
  window.game = { teleport, moonbase, station, dock, walk, enterStation, leaveStation, cannon, startCannon, stopCannon, stepDock, startAutoPlane, stepAutoPlane, getAutoPlane: () => autoPlane, cycleTarget, targetInfo, getNodes: () => nodes, updateNodes: (dt) => updateNodes(dt), getTarget: () => target, tryCapture, stepCapture, mapCam, orbitLine, moon, setFrame, isMoon: () => onMoon, explosions, setMode: (m) => { mode = m; }, heatFx, rocket, capsule, ship, osprey, jets, vehicles, hangarMenu, getVeh: () => veh, boardPlane, chase, airfield, plane, runway, worldMap, renderer, post, grass, vegetation, applyQuality, applyResolution, applyEffects, applyShadows, invScreen, scene, camera, planet, player, inventory, sky, cam, input };

  // Uçuş göstergesi: bir kez kurulur, her kare güncellenir
  flightEl.innerHTML =
    `<div class="row"><span class="fv" id="fv-speed">0</span> km/sa · İrtifa <span class="fv" id="fv-alt">0</span> m · ` +
    `Gaz <span class="fv" id="fv-thr">%0</span> <span class="thr-bar"><span id="fv-thrbar"></span></span> · ` +
    `Dikey hız <span class="fv vs" id="fv-vs">0.0</span> m/s<span id="fv-stall" class="stall hidden">STALL</span></div>` +
    `<div class="row sub" id="fv-air">Tekerlek <span id="fv-gear" class="fw">açık</span>` +
    `<span id="fv-mode-wrap"> · Motorlar <span id="fv-mode" class="fw">Helikopter</span></span> · ` +
    `Rüzgâr <span id="fv-wind-arrow" class="warrow">↑</span> <span id="fv-wind">0</span> m/s · <span id="fv-rw">Pist</span></div>` +
    `<div class="orb" id="fv-orbit"><div class="badges" id="fv-badges"></div><div class="hint" id="fv-hint"></div><div class="ogrid" id="fv-grid"></div></div>` +
    `<div class="keys" id="fv-keys"></div>`;
  const keysEl = document.getElementById('fv-keys');
  // Tuş listesi: araca binince birkaç saniye açık, sonra kısalır; H ile aç/kapa
  const keyLike = /^(?:[A-Z]|Boşluk|Shift|Fare:?|[↑↓←→]\/[↑↓←→]|[A-Z]\/[A-Z])$/;
  const renderKeys = (help) => help.split(' · ').map((it) => {
    const m = it.match(/^(\S+)\s+(.*)$/);
    if (!m || !keyLike.test(m[1])) return ''; // tuş olmayan ipuçları listede gösterilmez
    return `<span><kbd>${m[1].replace(/:$/, '').replace('_', ' ')}</kbd>${m[2]}</span>`;
  }).join('');
  showKeys = () => {
    const open = keysUi.open || keysUi.t > 0;
    const k = open ? keysUi.html + '<span><kbd>H</kbd>tuşları gizle</span>' : '<span><kbd>H</kbd>tuşları göster</span>';
    if (keysEl.innerHTML !== k) keysEl.innerHTML = k;
  };
  setKeys = (v) => {
    const extra = v.space && v.canOrbit !== false ? ' · V yörünge görünümü (uzayda) · B çekim alanları (V görünümünde) · L doğrultu çizgisi (boşlukta; V görünümünde hep açık) · C burun kilidi: gidiş/ters yön (uzayda) · J düzlemi hedefle eşle (uzayda, hedef seçiliyken) · kenetlenme: burnu kapıya çevirip yavaşça (≤ 1.2 m/s) gir, mıknatıs yakalar · K ayrıl · T (basılı) zamanı hızlandır (uzayda ×20)' : '';
    keysUi.html = renderKeys(v.keysHelp + extra + ' · Y hedef seç · C (basılı) arkaya bak' + (v.space && v.canOrbit !== false ? ' (atmosferde)' : ''));
    keysUi.t = 10;
    showKeys();
  };
  const fv = {
    speed: document.getElementById('fv-speed'), alt: document.getElementById('fv-alt'),
    thr: document.getElementById('fv-thr'), bar: document.getElementById('fv-thrbar'), gear: document.getElementById('fv-gear'),
    stall: document.getElementById('fv-stall'),
    vs: document.getElementById('fv-vs'), rw: document.getElementById('fv-rw'),
  };
  const shown = { speed: 0, alt: 0, vs: 0 };
  const runwayCenter = runway.dirAt(0, 0).multiplyScalar(planet.radius + runway.H);
  const fvWind = document.getElementById('fv-wind'), fvWindArrow = document.getElementById('fv-wind-arrow');
  const _windTmp = new THREE.Vector3(), _windTmp2 = new THREE.Vector3(), _otherC = new THREE.Vector3();
  const _mapN = new THREE.Vector3(), _mapU1 = new THREE.Vector3(), _mapU2 = new THREE.Vector3(), _mapS = new THREE.Vector3(), _mapD = new THREE.Vector3();
  const fvMode = document.getElementById('fv-mode'), fvModeWrap = document.getElementById('fv-mode-wrap');
  const fvOrbit = document.getElementById('fv-orbit'), fvAir = document.getElementById('fv-air');
  const fvBadges = document.getElementById('fv-badges'), fvHint = document.getElementById('fv-hint'), fvGrid = document.getElementById('fv-grid');
  const fmtAlt = (m) => (!isFinite(m) ? '∞' : Math.abs(m) >= 1000 ? (m / 1000).toFixed(2) + ' km' : Math.round(m) + ' m');
  const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const cell = (label, val, cls = '') => `<div><small>${label}</small><b class="${cls}">${val}</b></div>`;
  const kmh = (ms) => `${Math.round(ms * 3.6)} km/sa`;
  const updateOrbitHud = (v) => {
    const o = v.orbit;
    fvOrbit.style.display = o ? '' : 'none';
    fvAir.style.display = v.inSpace ? 'none' : ''; // uzayda tekerlek/rüzgâr/pist gereksiz
    if (!o) return;
    const r = v.position.length();
    // Durum rozeti + gerekirse tek satır ipucu
    let state, cls, hint = '';
    const outside = !onMoon && v.inSpace && r > R_SOI;
    if (v.capturing) { state = 'Yörüngeye alınıyor…'; cls = 'ok'; }
    else if (outside) {
      const ok = v.speed <= MOON_BODY.captureV;
      state = 'Çekimsiz boşluk'; cls = 'info';
      hint = `Bir çekim alanına ${ok ? 'bu hızla girersen otomatik yörüngeye alınırsın' : 'girmeden önce yavaşla'}: Ay ≤ ${Math.round(MOON_BODY.captureV * 3.6)} km/sa, Gezegen ≤ ${Math.round(HOME_BODY.captureV * 3.6)} km/sa`;
    } else if (v.capture > 0) { state = 'Yörüngeye giriliyor…'; cls = 'warn'; }
    else if (!v.inSpace && onMoon) { state = 'Ay yüzeyine yakın'; cls = 'info'; }
    else if (!v.inSpace) { state = v.altitude > ATMO_THIN ? 'Atmosferin üst katmanı' : 'Atmosferde'; cls = ''; hint = `Uzay ${ATMO_TOP} m'de başlar`; }
    else if (o.mode === 'escape') { state = 'Yörüngeden çıktın'; cls = 'warn'; hint = `Bu doğrultuda düz gidiyorsun; hızın ${kmh(ESC_V)} altına düşerse bulunduğun irtifada yörüngeye oturursun`; }
    else if (o.mode === 'fall') { state = 'Alçalıyor'; cls = 'bad'; hint = `Hız ${kmh(FALL_V)} altında: yörüngede kalmak için hızlan`; }
    else { state = 'Kararlı yörünge'; cls = 'ok'; }
    let b = `<span class="badge info">${onMoon ? 'Ay' : 'Gezegen'}</span><span class="badge ${cls}">${state}</span>`;
    if (!onMoon && v.inSpace) b += `<span class="badge">Aya ${fmtAlt(v.position.distanceTo(MOON_POS) - moon.radius)}</span>`;
    if (target && !(dock.busy && target === TARGETS[0])) { // seçili hedef: uzaklık, yaklaşma hızı, düzlem farkı (kenetliyken gereksiz)
      const ti = targetInfo(v);
      const cl = Math.abs(ti.close) < 0.05 ? 'bağıl hız 0.0 m/s' : `${ti.close >= 0 ? 'yaklaşma' : 'uzaklaşma'} ${Math.abs(ti.close).toFixed(1)} m/s`;
      b += `<span class="badge info">Hedef ${target.name} ${fmtAlt(ti.dist)} · ${cl}${target === TARGETS[0] ? ` · uydu hızı ${kmh(station.speed)}` : ''}</span>`;
      if (ti.plane !== null) b += `<span class="badge ${ti.plane < 1 ? 'ok' : ti.plane < 10 ? 'warn' : 'bad'}">Düzlem farkı ${ti.plane.toFixed(1)}°</span>`;
      if (autoPlane) b += `<span class="badge ok">Otopilot: ${autoPlane.phase === 'burn' ? 'ateşleniyor' : nodes && nodes[0] ? `düğüm bekleniyor ${Math.max(0, Math.ceil(nodes[0].t))} sn` : 'hesaplanıyor'} · J iptal</span>`;
      if (nodes && nodes[0] && ti.plane > 0.05) b += `<span class="badge" style="color:#ff9ae4;border-color:rgba(255,122,217,0.55)">Düğüm ${Math.max(0, Math.ceil(nodes[0].t))} sn · Δv ${Math.round(nodes[0].dv)} m/s</span>`;
    }
    if (!onMoon && v.inSpace && dock.info && (dock.busy || inDockZone())) { // yanaşma göstergesi
      const di = dock.info;
      if (dock.docked) b += `<span class="badge ok">Kenetli · K ayrıl</span>`;
      else if (dock.busy) b += `<span class="badge ok">Mıknatıs çekiyor…</span>`;
      else {
        b += `<span class="badge info">Kapı ${di.dist.toFixed(1)} m · bağıl hız ${di.speed.toFixed(2)} m/s</span>`;
      }
    }
    if (warpShown) b += `<span class="badge warn">Zaman ×${WARP}</span>`;
    if (v.space && v.space.lock) b += `<span class="badge info">Burun: ${v.space.lock === 'pro' ? 'gidiş yönü' : v.space.lock === 'dir' ? 'ateşleme yönü' : 'ters yön'}</span>`;
    const bt = orbitLine.burn;
    if (v.inSpace && v.spaceAcc && r <= R_SOI && !unbound(v.position, v.velocity, v.space)) b += bt ? `<span class="badge" style="color:#ff9ae4;border-color:rgba(255,106,213,0.55)">Tam gazla kaçış: ${Math.ceil(bt.t)} sn</span>`
      : `<span class="badge">Bu yönde tam gazla kaçış yok</span>`;
    if (v.altHold > 0) b += `<span class="badge ok">İrtifa sabit ${fmtAlt(v.altHold - curPlanet().seaLevel)}</span>`;
    if (v.inSpace && v.space.spin.length() > 0.02) b += `<span class="badge warn">Dönüyor ${Math.round(v.space.spin.length() * 57.3)}°/s · R durdur</span>`;
    if (fvBadges.innerHTML !== b) fvBadges.innerHTML = b;
    fvHint.style.display = hint ? '' : 'none';
    if (fvHint.textContent !== hint) fvHint.textContent = hint;
    // Değer tablosu: üst satır yörünge şekli, alt satır hız sınırları (hız renkli: yeşil = yörüngede kalır)
    const fall = fallSpeed(r), esc = escapeSpeed(r), sp = v.speed;
    const spCls = sp < fall ? 'bad' : sp >= ESC_V * 0.95 ? 'warn' : 'ok';
    let g = cell('', '') + cell('Tur süresi', o.closed && o.pe > 0 ? fmtTime(o.period) : '—') + cell('', '');
    if (v.inSpace) g += cell('Düşme sınırı', kmh(fall)) + cell('Hızın', kmh(sp), spCls) + cell('Kaçış hızı', kmh(esc));
    else g += cell('', '') + cell('Yörünge için en az', kmh(FALL_V)) + cell('', '');
    if (fvGrid.innerHTML !== g) fvGrid.innerHTML = g;
  };
  const updateFlightHud = (dt) => {
    const plane = veh; // gösterge şu an kullanılan araç için
    if (keysUi.t > 0 && (keysUi.t -= dt) <= 0) showKeys();
    updateOrbitHud(plane);
    const k = Math.min(1, dt * 12);
    fvModeWrap.style.display = plane.modeText ? '' : 'none';
    if (plane.modeText) fvMode.textContent = plane.modeText;
    shown.speed += (plane.speed * 3.6 - shown.speed) * k;
    shown.alt += (plane.altitude - shown.alt) * k; // irtifa: deniz seviyesinden yükseklik
    fv.speed.textContent = Math.round(shown.speed);
    fv.alt.textContent = Math.max(0, Math.round(shown.alt));
    const thr = Math.round(plane.throttle * 100);
    fv.thr.textContent = `%${thr}`;
    fv.bar.style.width = `${thr}%`;
    fv.stall.classList.toggle('hidden', !plane.stalled);
    // Dikey hız: yeşil = güvenli iniş, sarı = dikkat, kırmızı = fazla sert
    shown.vs += (plane.velocity.dot(plane.up) - shown.vs) * k;
    fv.vs.textContent = (Math.abs(shown.vs) < 0.05 ? 0 : shown.vs).toFixed(1); // −0.0 titremesin
    fv.vs.className = 'fv vs ' + (shown.vs > -3 ? 'ok' : shown.vs > -6 ? 'warn' : 'bad');
    const dRw = plane.position.distanceTo(runwayCenter);
    const pu = plane.up;
    fv.rw.textContent = onMoon ? 'Ay yüzeyi' : plane.onGround && planet.onRunway(pu.x, pu.y, pu.z) ? 'Pistte' : `Pist ${dRw > 1000 ? (dRw / 1000).toFixed(1) + ' km' : Math.round(dRw) + ' m'}`;
    // Rüzgâr: ok, aracın burnuna göre rüzgârın estiği yönü gösterir (yukarı = arkadan, kuyruk rüzgârı)
    const wv = plane.inSpace || onMoon ? _windTmp.set(0, 0, 0) : wind.at(plane.up, _windTmp); // uzayda rüzgâr yok
    fvWind.textContent = wv.length().toFixed(1);
    fvWindArrow.style.visibility = plane.inSpace ? 'hidden' : '';
    const fwd = plane.forward, right = _windTmp2.crossVectors(fwd, plane.up);
    fvWindArrow.style.transform = `rotate(${Math.atan2(wv.dot(right), wv.dot(fwd))}rad)`;
    fv.gear.textContent = plane.isRocket ? 'yok' : plane.gearDown ? (plane.gearT < 1 ? 'açılıyor' : 'açık') : (plane.gearT > 0 ? 'kapanıyor' : 'kapalı');
  };
  window.game.hud = updateFlightHud; // test kancası
  window.game.tumbleStep = tumbleStep;
  window.game.missiles = missiles;
  // Füzeler ve patlamalar görsel kavis ayarından (bend) sonra kuruldu: onları da eğ, yoksa alçak uçarken
  // uzaktaki füze yükseltilmiş çizilen arazinin içine dalmış gibi görünür
  bendObjects([...missiles.list.map((m) => m.group), ...missiles.smoke.map((s) => s.mesh), ...explosions.rigs.map((r) => r.g)]);
  window.game.wind = wind;
  window.game.windStreaks = windStreaks;

  window.game.getMode = () => mode;
  const clock = new THREE.Clock();
  const noMouse = { dx: 0, dy: 0, wheel: 0 };
  const frozenInput = { down: () => false, pressed: () => false }; // envanter açıkken
  const noClick = { mouseHeld: () => false };
  const WARP = 20; // uzayda zaman hızlandırma katı
  let warpShown = false;
  let elapsed = 0;
  let hudTimer = 0;
  let frames = 0;

  const _focusUp = new THREE.Vector3(), _visDir = new THREE.Vector3(), _heliUp = airfield.heliPad.clone().normalize();
  renderer.setAnimationLoop(window.game.frame = () => { // test kancası: tek kare
    const dt = Math.min(clock.getDelta(), 0.05);
    elapsed += dt;

    const mouse = input.consumeMouse();
    if (worldMap.isOpen && mouse.wheel) { worldMap.zoomBy(mouse.wheel); mouse.wheel = 0; } // harita açıkken tekerlek haritayı yakınlaştırır

    let flying = !!veh;
    // Jette Shift: füze (yerde de havada da)
    if (veh && veh.c && veh.c.jet && mode === 'play' && (input.down('ShiftLeft') || input.down('ShiftRight')) && !mapCam.on) missiles.tryFire(veh);
    missiles.update(dt);
    if (!flying && !walk.active) {
      syncPlayerBody();
      player.update(dt, mode === 'play' || mode === 'menu' ? input : frozenInput, cam.yaw);
      cam.update(dt, input.locked ? mouse : noMouse, player);
    }
    // Zaman hızlandırma: uzayda T basılıyken fizik WARP kat hızlı (her karede WARP alt adım)
    const warpOn = !!(veh && !walk.active && veh.inSpace && mode === 'play' && input.down('KeyT'));
    let warpN = 0;
    for (let ws = 0; ws < (warpOn ? WARP : 1); ws++) {
      if (ws > 0 && !(veh && veh.inSpace)) break; // kaza ya da atmosfere giriş: hızlandırma durur
      warpN++;
      station.update(dt);
      for (const v of vehicles) if (v.active) {
        setBody(v.body || HOME_BODY); // her araç kendi bulunduğu cismin fiziğiyle
        if (v.tumble && !v.occupied) tumbleStep(v, dt);
        else { v.tumble = null; v.update(dt, v === veh && mode === 'play' ? input : frozenInput); }
      }
      setBody(onMoon ? MOON_BODY : HOME_BODY);
      // İstasyonla temas: yavaşsa itilir (sürtünür), hızlıysa kaza
      stepDock(dt);
      if (veh && !onMoon && veh.inSpace && veh._crash && !dock.busy && station.contact(veh.position, veh.velocity, veh.isRocket ? 3 : 2.5) === 'crash') veh._crash("Ares Uydusu'na çarptı");
      // Yörünge görünümünde istasyonun yörüngesi ve işareti
      station.orbitLine.visible = station.marker.visible = mapCam.on && !onMoon;
      if (station.marker.visible) { station.marker.position.copy(station.position); station.marker.scale.setScalar(camera.position.distanceTo(station.position) * 0.008); }
      // Ayın çekim alanı: girince ay merkezli fiziğe geç, çıkınca gezegene dön
      if (veh && !onMoon && veh.position.distanceTo(MOON_POS) < MOON_SOI) {
        setFrame(true);
        setBody(MOON_BODY);
        tryCapture(veh, MOON_BODY);
      } else if (veh && onMoon && veh.position.length() > MOON_SOI * 1.04) {
        setFrame(false);
        notice('Ayın çekim alanından çıktın: gezegenin çekimine döndün.');
      }
      if (veh && veh.capturing) stepCapture(veh, dt);
      flying = !!veh; // bu karede kaza olduysa oyuncu araçtan çıkarılmış olabilir
      if (veh && !onMoon) { // çekim alanı sınırı geçişi
        const out = veh.position.length() > R_SOI;
        if (out !== !!veh._outSOI) {
          veh._outSOI = out;
          const free = unbound(veh.position, veh.velocity, veh.space);
          if (out) notice('Çekim alanından çıktın: burada çekim yok, araç düz gider. Bir çekim alanına yavaş girersen otomatik yörüngeye alınırsın.');
          else if (veh.inSpace && !veh.capturing) tryCapture(veh, HOME_BODY);
          void free;
        }
      }
      stepAutoPlane(dt);
    }
    warpShown = warpN > 1;
    if (walk.active && !walk.free && (!veh || !dock.docked)) leaveStation(false); // ör. gemi kaybolduysa
    if (walk.active) {
      if (veh) player.position.copy(veh.position); else walk.M.getWorldPosition(player.position);
      if (!cannon.active) {
        walk.update(dt, mode === 'play' ? input : frozenInput, input.locked && mode === 'play' ? mouse : noMouse, camera);
        if (walk.atComputer && !nearComputer) notice(atBase() ? 'Işınlanma platformu: E ile nereye gideceğini seç.' : 'Yörünge topu bilgisayarı: kullanmak için E.');
        nearComputer = walk.atComputer;
      }
    } else if (veh) {
      player.position.copy(veh.position);
      chase.lookBack = lookBackKey && mode === 'play' && !veh.inSpace && !mapCam.on;
      chase.update(dt, veh, input.locked && mode === 'play' && !mapCam.on ? mouse : null);
      if (mapCam.on && !veh.inSpace) { mapCam.on = false; chase.fresh = true; } // atmosfere girince kapanır
      if (mapCam.on) {
        // Kamera yörünge düzleminin üstünden (eğik) gezegen merkezine bakar
        if (input.locked && mode === 'play') {
          mapCam.yaw -= mouse.dx * 0.004;
          mapCam.tilt = Math.min(1.45, Math.max(0.05, mapCam.tilt + mouse.dy * 0.004));
          if (mouse.wheel) mapCam.zoom = Math.min(8, Math.max(0.35, mapCam.zoom * (mouse.wheel > 0 ? 1.12 : 1 / 1.12)));
        }
        const pos = veh.position, r = pos.length();
        const n = _mapN.crossVectors(pos, veh.velocity);
        if (n.lengthSq() < 1e-6) n.set(0, 1, 0).cross(pos);
        n.normalize();
        const u1 = _mapU1.copy(pos).normalize(), u2 = _mapU2.crossVectors(n, u1);
        const o = veh.orbit;
        const P = curPlanet();
        const span = Math.max(r, 2.2 * P.radius, o && o.closed ? Math.min(o.ap + P.seaLevel, 4 * r) : r);
        mapCam.dist = mapCam.zoom * span * 2.1;
        const side = _mapS.copy(u1).multiplyScalar(Math.cos(mapCam.yaw)).addScaledVector(u2, Math.sin(mapCam.yaw));
        const dir = _mapD.copy(n).multiplyScalar(Math.cos(mapCam.tilt)).addScaledVector(side, -Math.sin(mapCam.tilt));
        camera.position.copy(dir).multiplyScalar(mapCam.dist);
        camera.up.copy(side);
        camera.lookAt(0, 0, 0);
      }
      engineSound.set(veh.soundThrottle ?? veh.throttle, veh.speed);
    }
    jetpackSound.set(!veh && mode === 'play' ? player.jetT || 0 : 0); // jetpack alevi kadar ses
    explosions.update(dt);
    moonbase.update(dt);
    invScreen.update(dt);
    if (!onMoon) homeMap.record(dt, veh ? veh.position : player.position);
    else if (moonMap) moonMap.record(dt, veh ? veh.position : player.position);
    contact.update(dt);
    contact.setDynamic(shadowOf.player, player.position, !veh && !onMoon); // temas gölgesi gezegen yüzeyine çizilir
    for (const v of [plane, ...jets]) contact.setDynamic(shadowOf[v.id], v.position, v.active, v.heightAboveGround);
    contact.setDynamic(shadowOf.osprey, osprey.position, osprey.active, osprey.heightAboveGround);
    contact.setDynamic(shadowOf.ship, ship.position, ship.active, ship.heightAboveGround);
    contact.setDynamic(shadowOf.rocket, rocket.position, rocket.active, rocket.heightAboveGround);
    contact.setDynamic(shadowOf.capsule, capsule.position, capsule.active, capsule.heightAboveGround);
    if (onMoon) for (const v of vehicles) if (v.body === MOON_BODY && shadowOf[v.id]) contact.setDynamic(shadowOf[v.id], v.position, false); // gölgeler gezegen yüzeyine çizilir
    airfield.radar.rotation.y += dt * 1.2; // kule radarı döner
    // Atmosfer sürtünmesi: 1200–1500 m arasında hız 300 km/sa ve üzeriyse (çıkış ve giriş),
    // yörüngeden dönerken ise her zaman
    {
      const hv = veh && !onMoon && (veh.isShip || (veh.c && veh.c.jet)) ? veh : null; // ayda hava yok
      let goal = 0;
      if (hv) {
        const alt = hv.altitude;
        if (alt < ATMO_THIN - 10 || hv.onGround) hv.reentry = false;
        const inBand = alt > ATMO_THIN && alt < ATMO_TOP;
        const fast = hv.speed * 3.6 >= 300;
        if (inBand && (fast || hv.reentry)) {
          const edge = Math.min(1, (alt - ATMO_THIN) / 20, (ATMO_TOP - alt) / 20); // sınırlarda yumuşak geçiş
          goal = Math.max(0.15, edge) * (fast ? Math.min(1, 0.6 + (hv.speed * 3.6 - 300) / 300) : 0.75);
        }
      }
      const hk = heatFx.update(dt, hv, goal, hv ? hv.heatSize || (hv.isShip ? 6.5 : 8.5) : 6);
      if (hk > 0.2 && chase.shakeT < 0.05) chase.shake(0.25, 0.12 * hk); // hafif titreşim
    }
    // Yörünge çizgisi: yalnızca gemi uzaydayken (atmosfer içinde gizli)
    // Kaçış yörüngesiyle çekim alanından çıkınca yörünge çizgisi gizlenir; bir gezegenin ya da ayın
    // yörüngesine (kapalı yörünge) girilince yeniden görünür
    if (veh && veh.orbit) {
      if (veh.orbit.closed) veh._escaped = false;
      else if (veh.position.length() > R_SOI) veh._escaped = true;
    }
    updateTargetMark();
    updateNodes(dt * warpN);
    orbitLine.update(veh && veh.orbit, !!(veh && veh.orbit && veh.inSpace && !veh._escaped && !walk.active), camera.position);
    orbitLine.showVehicle(veh && mapCam.on ? veh.position : null, camera.position);
    soiHome.visible = soiMoon.visible = soiShow && mapCam.on && !!veh;
    const inVoid = !!(veh && veh.inSpace && veh.position.length() > R_SOI); // çekim alanlarının dışı
    orbitLine.updateBurn(veh && veh.inSpace && !inVoid && !walk.active ? veh : null, camera.position);
    updateHeading(inVoid); // tam gaz → kaçış noktası (anlık)
    worldMap.update(player, veh, plane, runway, sky.sunDir);

    // Görünümün merkezi: yürürken oyuncu, uçarken uçak
    // İstasyonda (ışınlanmayla, gemisiz) yürürken görünüm istasyona göre ayarlanır
    const fv = veh || (walk.active ? stationView : null);
    const high = !!fv;
    const focus = high ? fv.position : player.position;
    // Yüksekte / uzayda gezegen bütün görünsün (çekim alanının dışına çıkınca da)
    const moonSurf = onMoon && !high; // ay yüzeyinde yürürken gezegen gökyüzünde görünsün
    let farGoal = high && mapCam.on ? Math.ceil((mapCam.dist + 3 * curPlanet().radius + fv.position.length()) / 500) * 500
      : (high && (fv.altitude > 450 || onMoon)) || moonSurf ? Math.max(viewFar, Math.ceil(((fv || player).position.length() + 1200) / 500) * 500) : viewFar;
    if ((high && (fv.altitude > 450 || onMoon || mapCam.on)) || moonSurf) {
      // Öbür gök cismi de (ay ya da gezegen) görünsün
      const other = onMoon ? _otherC.copy(MOON_POS).negate() : MOON_POS;
      const oR = onMoon ? planet.radius : moon.radius;
      farGoal = Math.max(farGoal, Math.ceil((camera.position.distanceTo(other) + oR * 1.3) / 500) * 500);
    }
    // Uzaklaşınca yakın düzlem de açılır: derinlik hassasiyeti korunur (gezegen yüzeyi titremez)
    const nearGoal = cannon.active ? 1 : walk.active ? 0.1 : high && mapCam.on ? 5 : high ? Math.min(4, Math.max(0.2, Math.round(fv.altitude / 1500) * 0.5)) : 0.2;
    if (camera.far !== farGoal || camera.near !== nearGoal) { camera.far = farGoal; camera.near = nearGoal; camera.updateProjectionMatrix(); }
    const focusUp = _focusUp.copy(focus).normalize();
    const timeScale = warpN > 1 ? warpN : input.down('KeyT') ? 60 : 1; // T: zamanı hızlandır (uzayda fizikle birlikte)
    sky.update(dt * timeScale, camera, focus);
    { // Havalimanı ışıkları (pist + hangar): havalimanında güneş batınca yanar, doğunca söner
      const e = airfield.terminal.dot(sky.sunDir) / airfield.terminal.length();
      const x = Math.min(1, Math.max(0, (0.12 - e) / 0.17)); // güneş yüksekliği 0.12 → −0.05 arasında yumuşak geçiş
      airfield.setNight(x * x * (3 - 2 * x));
    }
    planet.update(elapsed);
    { // Görünmeyen gezegen arka yüzünü ve ağaçları gizle (chunk culling)
      const useCam = cannon.active || mapCam.on || onMoon || walk.active;
      if (useCam) {
        _visDir.copy(camera.position).sub(world.position);
        const visAlt = Math.max(0, _visDir.length() - planet.radius);
        _visDir.normalize();
        planet.updateVisibility(_visDir, visAlt);
        vegetation.updateVisibility(_visDir, visAlt);
        if (sky.clouds.userData.updateVisibility) sky.clouds.userData.updateVisibility(_visDir, visAlt);
      } else {
        const visAlt = high ? fv.altitude : player.altitude;
        planet.updateVisibility(focusUp, visAlt);
        vegetation.updateVisibility(focusUp, visAlt);
        if (sky.clouds.userData.updateVisibility) sky.clouds.userData.updateVisibility(focusUp, visAlt);
      }
    }
    if (!onMoon && (grass.density ?? 1) > 0 && (!high || (fv.heightAboveGround < 25 && (fv.speed || 0) < 35))) grass.update(focus);
    updateBend(focusUp, curPlanet().radius, onMoon ? 1e4 : high ? fv.altitude : player.altitude); // ayda kavis ayarı yok
    windUniforms.uTime.value = elapsed;
    wind.update(dt);
    windStreaks.mesh.visible = !onMoon && !(high && fv.inSpace); // uzayda ve ayda rüzgâr şeritleri yok
    if (windStreaks.mesh.visible) windStreaks.update(dt, camera);
    updateWindsock(airfield.windsock, wind.at(_heliUp, _windTmp), wind.max, dt);

    // Ekrandaki ipuçları
    let prompt = '';
    if (mode === 'play') {
      const near = !flying && vehicles.find((v) => v.active && v.canBoard(player.position));
      if (flying && veh.canExit() && !onMoon) prompt = veh.exitText;
      else if (!flying && !walk.active && onMoon && moonbase.atDoorOutside(player.position)) prompt = "E — Selene Üssü'ne gir";
      else if (!flying && walk.active && atBase() && walk.atAirlock) prompt = 'E — Ay yüzeyine çık';
      else if (!flying && nearTerminal()) prompt = 'E — Bilgisayar (araç seç)';
      else if (near) prompt = near.boardText;
    }
    promptEl.textContent = prompt;
    promptEl.classList.toggle('hidden', !prompt);
    flightEl.classList.toggle('hidden', !flying || walk.active);
    cannon.update(dt, mode === 'play' && input.locked ? input : noClick, cannon.active && input.locked && mode === 'play' ? mouse : noMouse);
    if (flying) updateFlightHud(dt);

    input.endFrame();
    post.render();

    frames++;
    hudTimer += dt;
    if (hudTimer >= 0.5) {
      const fps = Math.round(frames / hudTimer);
      frames = 0;
      hudTimer = 0;
      const hour = sky.localHour(focusUp);
      const hh = String(Math.floor(hour)).padStart(2, '0');
      const mm = String(Math.floor((hour % 1) * 60)).padStart(2, '0');
      const state = cannon.active ? 'Yörünge topunda' : walk.active ? (atBase() ? 'Selene Üssü' : 'Ares Uydusu') : flying ? 'Uçakta' : player.swimming ? 'Yüzüyor' : player.grounded ? (onMoon ? 'Ay yüzeyinde' : 'Yerde') : 'Havada';
      const alt = flying ? veh.altitude : walk.active ? (atBase() ? 0 : station.alt) : player.altitude;
      hudEl.textContent = `Saat ${hh}:${mm} · Yükseklik ${alt.toFixed(1)} m · ${state} · ${fps} FPS`;

    }
  });
}

start().catch((err) => {
  console.error(err);
  loadingEl.classList.remove('hidden');
  loadingEl.textContent = 'Hata: ' + err.message;
});
