import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';

// Karakter modeli: assets/characters/male_casual (kemikli, dokulu FBX).
// Oyundaki animasyon kodu (player.js) görünmez "sürücü" eklemleri döndürür (kalça, diz, bilek, omuz,
// gövde, kafa; hepsi karakterin yan ekseni X etrafında). Bu modül her karede o açıları modelin
// kemiklerine aktarır: açı, kemiğin dinlenme duruşuna göre karakter uzayındaki X ekseni etrafında uygulanır.
// Eldeki eşya (kazma, kürek, maden) sağ el kemiğine bağlanır. Model yüklenene kadar eski model görünür.

const URL = 'assets/characters/male_casual/male_casual.fbx';
const TEX = 'assets/characters/male_casual/man_tex.png';
const MODEL_HEIGHT = 1.73; // FBX'in kendi boyu (m)
const BACK_UP = 0.02, BACK_OUT = 0.16; // sırt çapasının kemiğe göre konumu (gövde uzayı, karakter ölçeği)

let cache = null; // tek yükleme; her karakter kopyası klonlanır
function loadModel() {
  if (!cache) {
    cache = Promise.all([
      new FBXLoader().loadAsync(URL),
      new THREE.TextureLoader().loadAsync(TEX),
    ]).then(([obj, tex]) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      obj.traverse((o) => {
        if (!o.isMesh) return;
        // Sahnenin ışığıyla uyumlu olsun: Phong yerine Standard
        o.material = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0 });
      });
      return obj;
    });
  }
  return cache;
}

// --- Araç dilinde görünüm (docs/STYLE_GUIDE.md) ---
// Dokulu, pürüzsüz insan modeli gizlenir; iskelet ve animasyonlar aynen kalır. Her kemiğe, iki eklem arasını
// dolduran düşük kenarlı (6–8 kenar) parçalar sert biçimde takılır: Gezgin gibi kitbash bir pilot tulumu.
// Renkler Gezgin'in paleti: krem tulum, turuncu vurgular, koyu arduvaz eldiven/çizme/kemer, turkuaz kask camı.
const SUIT = { hull: 0xe9e3d3, accent: 0xdf6a2e, dark: 0x3b3f46, mid: 0x55585c, glass: 0x5fa8c8 };
let suitMats = null;
function suitMaterials() {
  if (suitMats) return suitMats;
  const m = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.6, metalness: 0.15, ...extra });
  suitMats = {
    hull: m(SUIT.hull), accent: m(SUIT.accent, { roughness: 0.65 }), dark: m(SUIT.dark, { roughness: 0.7, metalness: 0.3 }),
    mid: m(SUIT.mid, { roughness: 0.7, metalness: 0.3 }), glass: m(SUIT.glass, { roughness: 0.15, metalness: 0.5 }),
  };
  return suitMats;
}

function buildSuit(skin, bones, holder) {
  const M = suitMaterials();
  skin.traverse((o) => { if (o.isSkinnedMesh) o.visible = false; });
  holder.updateMatrixWorld(true);
  const toH = new THREE.Matrix4().copy(holder.matrixWorld).invert();
  const P = (name) => { const b = bones[name]; if (!b) return null; const v = new THREE.Vector3(); b.getWorldPosition(v); return v.applyMatrix4(toH); };
  const Y = new THREE.Vector3(0, 1, 0);
  // Parçayı tutucu uzayında kurar, sonra kemiğe dünya konumunu koruyarak bağlar
  const put = (bone, geo, mat, pos, quat = null) => {
    const b = bones[bone]; if (!b) return null;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos); if (quat) mesh.quaternion.copy(quat);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    holder.add(mesh); mesh.updateMatrixWorld(true);
    b.attach(mesh);
    return mesh;
  };
  // a→b arası düşük kenarlı dikme (kol, bacak)
  const seg = (bone, a, b, r0, r1, mat, sides = 7, ext = 0) => {
    if (!a || !b) return;
    const d = b.clone().sub(a), len = d.length() + ext;
    const q = new THREE.Quaternion().setFromUnitVectors(Y, d.clone().normalize());
    put(bone, new THREE.CylinderGeometry(r1, r0, len, sides, 1), mat, a.clone().lerp(b, 0.5), q);
  };
  const band = (bone, a, b, t, r, h, mat) => { // a→b doğrultusunda t noktasında halka
    if (!a || !b) return;
    const d = b.clone().sub(a).normalize();
    put(bone, new THREE.CylinderGeometry(r, r, h, 8, 1), mat, a.clone().lerp(b, t), new THREE.Quaternion().setFromUnitVectors(Y, d));
  };
  const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

  // Astronot giysisi: iri, şişkin tulum; körüklü dirsek/diz, büyük kubbe kask, ay botları.
  // Gövde: kalça, karın, göğüs (öne +Z hafif basık)
  const pelvis = P('pelvis'), spine = P('spine'), chest = P('chest'), neck = P('neck'), head = P('head');
  if (pelvis && spine && chest && neck) {
    put('pelvis', new THREE.CylinderGeometry(0.18, 0.17, 0.22, 8, 1).scale(1, 1, 0.82), M.hull, v3(0, pelvis.y + 0.01, pelvis.z));
    put('pelvis', new THREE.CylinderGeometry(0.188, 0.188, 0.06, 8, 1).scale(1, 1, 0.84), M.dark, v3(0, pelvis.y + 0.11, pelvis.z)); // bel halkası
    put('spine', new THREE.CylinderGeometry(0.195, 0.18, chest.y - spine.y + 0.04, 8, 1).scale(1, 1, 0.82), M.hull, v3(0, (spine.y + chest.y) / 2 + 0.02, (spine.z + chest.z) / 2));
    const ch = neck.y - chest.y;
    put('chest', new THREE.CylinderGeometry(0.235, 0.2, ch, 8, 1).scale(1, 1, 0.8), M.hull, v3(0, chest.y + ch / 2, chest.z));
    put('chest', new THREE.CylinderGeometry(0.238, 0.232, 0.045, 8, 1).scale(1, 1, 0.81), M.accent, v3(0, chest.y + ch * 0.25, chest.z)); // göğüs şeridi
    // Göğüs kontrol ünitesi: koyu kutu, üstünde turuncu düğmeler ve turkuaz ekran
    const fz = chest.z + 0.18;
    put('chest', new THREE.BoxGeometry(0.2, 0.11, 0.07), M.mid, v3(0, chest.y + ch * 0.55, fz));
    put('chest', new THREE.BoxGeometry(0.08, 0.045, 0.02), M.glass, v3(-0.045, chest.y + ch * 0.58, fz + 0.04));
    for (const x of [0.03, 0.065]) put('chest', new THREE.BoxGeometry(0.022, 0.022, 0.02), M.accent, v3(x, chest.y + ch * 0.58, fz + 0.04));
    // Ünite ile yan bağlantılar arasında iki hortum
    for (const sx of [-1, 1]) {
      const a = v3(sx * 0.1, chest.y + ch * 0.5, fz), b = v3(sx * 0.17, chest.y + ch * 0.05, chest.z + 0.12);
      seg('chest', a, b, 0.016, 0.016, M.dark, 5);
      put('chest', new THREE.CylinderGeometry(0.03, 0.03, 0.03, 6).rotateX(Math.PI / 2), M.accent, b);
    }
    // Kask yatağı: boynun çevresinde kalın koyu halka
    put('chest', new THREE.CylinderGeometry(0.14, 0.175, 0.07, 10, 1), M.dark, v3(0, neck.y - 0.005, neck.z));
  }
  // Kask: büyük krem kubbe, öne geniş turkuaz vizör, yanlarda lambalar, tepede kısa anten
  if (head) {
    const hc = v3(0, head.y + 0.07, head.z + 0.01);
    put('head', new THREE.IcosahedronGeometry(0.2, 1), M.hull, hc);
    put('head', new THREE.SphereGeometry(0.205, 10, 6, Math.PI * 0.12, Math.PI * 0.76, Math.PI * 0.22, Math.PI * 0.42).scale(1, 1, 1.02), M.glass, v3(hc.x, hc.y + 0.005, hc.z + 0.005));
    // Vizör çerçevesi (üst kenar)
    put('head', new THREE.TorusGeometry(0.206, 0.012, 4, 10, Math.PI * 0.8).rotateZ(Math.PI * 0.1).rotateX(Math.PI / 2 - 0.8), M.accent, v3(hc.x, hc.y + 0.01, hc.z));
    for (const sx of [-1, 1]) {
      put('head', new THREE.BoxGeometry(0.05, 0.06, 0.07), M.mid, v3(sx * 0.19, hc.y + 0.06, hc.z - 0.01));          // lamba gövdesi
      put('head', new THREE.BoxGeometry(0.04, 0.04, 0.012), M.accent, v3(sx * 0.19, hc.y + 0.06, hc.z + 0.03));      // lamba camı
    }
    put('head', new THREE.CylinderGeometry(0.008, 0.008, 0.14, 4), M.dark, v3(0.13, hc.y + 0.2, hc.z - 0.06));
  }
  // Kollar: şişkin omuz, turuncu omuz bandı, körüklü dirsek, iri eldiven ve turuncu bilek manşeti
  const bellows = (bone, a, b, t, r, mat) => { for (const d of [-0.05, 0, 0.05]) band(bone, a, b, t + d, r, 0.022, mat); };
  for (const s of ['left', 'right']) {
    const S = s === 'left' ? 'L' : 'R';
    const ua = P('upper_arm_' + s), fa = P('forearm_' + s), hd = P('hand_' + s), fm = P('f_middle01' + S);
    if (!ua || !fa || !hd) continue;
    put('upper_arm_' + s, new THREE.IcosahedronGeometry(0.11, 1).scale(1, 0.9, 1), M.hull, ua.clone().add(v3(Math.sign(ua.x) * 0.015, 0.01, 0)));
    band('upper_arm_' + s, ua, fa, 0.18, 0.092, 0.04, M.accent);
    seg('upper_arm_' + s, ua, fa, 0.088, 0.078, M.hull, 8, 0.03);
    if (s === 'left') put('upper_arm_' + s, new THREE.BoxGeometry(0.02, 0.06, 0.08), M.accent, ua.clone().lerp(fa, 0.42).add(v3(Math.sign(ua.x) * 0.085, 0, 0))); // kol arması
    bellows('forearm_' + s, fa, hd, 0.06, 0.08, M.dark);
    seg('forearm_' + s, fa, hd, 0.076, 0.068, M.hull, 8);
    band('forearm_' + s, fa, hd, 0.9, 0.082, 0.06, M.accent); // bilek manşeti
    const tip = fm ? hd.clone().lerp(fm, 1.6) : hd.clone().add(v3(0, -0.1, 0));
    const hq = new THREE.Quaternion().setFromUnitVectors(Y, tip.clone().sub(hd).normalize());
    put('hand_' + s, new THREE.BoxGeometry(0.095, 0.13, 0.075), M.dark, hd.clone().lerp(tip, 0.45), hq);
  }
  // Bacaklar: şişkin uyluk, körüklü diz, iri ay botları (kalın taban, turuncu üst bant)
  for (const s of ['left', 'right']) {
    const S = s === 'left' ? 'L' : 'R';
    const th = P('thigh_' + s), sh = P('shin' + S), ft = P('foot_' + s);
    if (!th || !sh || !ft) continue;
    seg('thigh_' + s, th, sh, 0.12, 0.1, M.hull, 8, 0.04);
    bellows('shin' + S, sh, ft, 0.04, 0.1, M.dark);
    const bootTop = sh.clone().lerp(ft, 0.5);
    seg('shin' + S, sh, bootTop, 0.094, 0.09, M.hull, 8);
    seg('shin' + S, bootTop, ft.clone().add(v3(0, -0.02, 0)), 0.105, 0.1, M.hull, 8);
    band('shin' + S, sh, ft, 0.5, 0.108, 0.045, M.accent);
    put('foot_' + s, new THREE.BoxGeometry(0.15, 0.1, 0.28), M.hull, v3(ft.x, Math.max(0.06, ft.y - 0.035), ft.z + 0.055));
    put('foot_' + s, new THREE.BoxGeometry(0.16, 0.045, 0.3), M.dark, v3(ft.x, 0.022, ft.z + 0.055));
  }
}

/** Yaşam destek sırt çantası (metre; +Z sırttan dışarı, +Y yukarı). Jetpack bunun arkasına takılır. */
export const PACK_DEPTH = 0.18;
function buildLifePack() {
  const M = suitMaterials();
  const g = new THREE.Group();
  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  const d = PACK_DEPTH;
  add(new THREE.BoxGeometry(0.42, 0.5, d), M.hull, 0, -0.02, d / 2);
  add(new THREE.BoxGeometry(0.38, 0.07, d * 0.9), M.dark, 0, 0.26, d / 2);           // üst kapak
  add(new THREE.BoxGeometry(0.425, 0.045, d + 0.005), M.accent, 0, 0.1, d / 2);       // turuncu şerit
  add(new THREE.BoxGeometry(0.3, 0.16, 0.02), M.mid, 0, -0.12, d + 0.005);            // arka kapak
  add(new THREE.BoxGeometry(0.05, 0.03, 0.015), M.glass, 0.1, -0.06, d + 0.018);      // durum ışığı
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.03, 0.3, d * 0.7), M.dark, sx * 0.225, -0.05, d / 2); // yan raylar
  return g;
}

// Sürücü eklem -> kemik eşlemesi
const MAP = [
  ['legL', 'thigh_left'], ['legR', 'thigh_right'],
  ['kneeL', 'shinL'], ['kneeR', 'shinR'],
  ['ankleL', 'foot_left'], ['ankleR', 'foot_right'],
  ['armL', 'upper_arm_left'], ['armR', 'upper_arm_right'],
  ['elbowL', 'forearm_left'], ['elbowR', 'forearm_right'],
  ['upper', 'spine'], ['head', 'head'],
];

const _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _m = new THREE.Matrix4();

/**
 * parts: buildCharacter() çıktısı. Model yüklenince parts.syncSkin() kullanılabilir hale gelir.
 * Döndürür: Promise<boolean> (yüklendi mi).
 */
export async function attachSkin(parts, heightWorld) {
  let src;
  try {
    src = await loadModel();
  } catch (e) {
    console.warn('Karakter modeli yüklenemedi, eski model kullanılıyor:', e);
    return false;
  }
  const SkeletonUtils = await import('three/addons/utils/SkeletonUtils.js');
  const skin = SkeletonUtils.clone(src);
  skin.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; }
  });

  // Yerleşim: model +Z'ye bakıyor, oyunda karakter -Z'ye bakar -> 180° çevir. Boyu oyundaki boya eşitle.
  // body grubuna bağlanır: zıplama/eğilmede gövdenin aşağı inmesi modele de uygulanır.
  const holder = new THREE.Group();
  holder.rotation.y = Math.PI;
  const rootScale = parts.root.scale.x;
  holder.scale.setScalar(heightWorld / MODEL_HEIGHT / rootScale);
  holder.add(skin);
  parts.body.add(holder);

  // Sürücüleri dinlenme duruşuna al ve kemiklerin dinlenme yönelimlerini kaydet (body uzayında)
  const drivers = MAP.map(([d]) => parts[d]);
  const saved = drivers.map((g) => g.rotation.x);
  drivers.forEach((g) => { g.rotation.x = 0; });
  const bodyY = parts.body.position.y;
  parts.body.position.y = 0;
  parts.root.updateMatrixWorld(true);
  const bodyInv = new THREE.Quaternion();
  parts.body.getWorldQuaternion(bodyInv).invert();

  const bones = {};
  skin.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  const links = [];
  for (const [d, b] of MAP) {
    const bone = bones[b];
    if (!bone) continue;
    const qw = new THREE.Quaternion();
    bone.getWorldQuaternion(qw);
    const rest = qw.premultiply(bodyInv); // kemiğin body uzayındaki dinlenme yönelimi
    links.push({ driver: parts[d], driverRestInv: parts[d].quaternion.clone().invert(), bone, restLocal: bone.quaternion.clone(), rest, restInv: rest.clone().invert() });
  }

  // Eldeki eşya: sağ el kemiğine bir çapa; çapanın dünya yönelimi kolun dinlenme yönelimiyle aynı
  const hand = bones.hand_right, finger = bones.f_middle01R;
  if (hand) {
    const anchor = new THREE.Object3D();
    hand.add(anchor);
    const pw = new THREE.Vector3(), pf = new THREE.Vector3();
    hand.getWorldPosition(pw);
    if (finger) { finger.getWorldPosition(pf); pw.lerp(pf, 0.55); }
    const qArm = new THREE.Quaternion();
    parts.armR.getWorldQuaternion(qArm);
    const sw = new THREE.Vector3();
    parts.root.getWorldScale(sw);
    _m.compose(pw, qArm, sw);
    hand.updateMatrixWorld(true);
    _m.premultiply(new THREE.Matrix4().copy(hand.matrixWorld).invert());
    _m.decompose(anchor.position, anchor.quaternion, anchor.scale);
    parts.pick.parent && parts.pick.parent.remove(parts.pick);
    parts.pick.position.set(0, 0, 0);
    anchor.add(parts.pick);
  }

  // Sırt çapası (jetpack): göğüs/omurga kemiğine, gövdenin arkasına; yönelimi gövdeyle aynı
  const spine = ['chest', 'spine_03', 'spine03', 'spine2', 'spine_02', 'spine02', 'spine1', 'spine'].map((n) => bones[n]).find(Boolean);
  if (spine && parts.back) {
    const anchor = new THREE.Object3D();
    spine.add(anchor);
    const pw = new THREE.Vector3();
    spine.getWorldPosition(pw);
    const qb = new THREE.Quaternion();
    parts.body.getWorldQuaternion(qb);
    const sw = new THREE.Vector3();
    parts.root.getWorldScale(sw);
    // gövde uzayında sırta doğru (+Z) ve biraz yukarı
    pw.add(new THREE.Vector3(0, BACK_UP, BACK_OUT).multiply(sw).applyQuaternion(qb));
    _m.compose(pw, qb, new THREE.Vector3(1, 1, 1));
    spine.updateMatrixWorld(true);
    _m.premultiply(new THREE.Matrix4().copy(spine.matrixWorld).invert());
    _m.decompose(anchor.position, anchor.quaternion, anchor.scale);
    parts.back.parent && parts.back.parent.remove(parts.back);
    parts.back.position.set(0, 0, 0);
    parts.back.quaternion.identity();
    parts.back.scale.setScalar(1);
    anchor.add(parts.back);
    // Astronotun yaşam destek çantası hep sırtta; jetpack giyilince çantanın arkasına takılır
    parts.back.add(buildLifePack());
    if (parts.jetpack) parts.jetpack.position.z += PACK_DEPTH;
  }

  // Eski modelin görünür parçalarını gizle (eklem grupları animasyon için kalır)
  parts.root.traverse((o) => {
    if (!o.isMesh) return;
    for (let p = o; p; p = p.parent) { if (p === holder || p === parts.pick || p === parts.back) return; }
    o.visible = false;
  });

  buildSuit(skin, bones, holder); // dinlenme duruşundayken: araç dilinde düşük kenarlı kıyafet kemiklere takılır
  parts.pick.traverse((o) => { if (o.material && !o.material.flatShading) { o.material.flatShading = true; o.material.needsUpdate = true; } }); // eldeki aletler de düz yüzeyli

  drivers.forEach((g, i) => { g.rotation.x = saved[i]; });
  parts.body.position.y = bodyY;

  /** weight < 1: kemiğin şimdiki dönüşüyle karıştır; only: yalnızca bu adlardaki kemikler (Set). */
  parts.syncSkin = (weight = 1, only = null) => {
    for (const l of links) {
      if (only && !only.has(l.bone.name)) continue;
      // Sürücünün dinlenme duruşuna göre dönüşü (çoğunlukla X; envanter önizlemesinde kafa Y de döner),
      // kemiğin dinlenme çerçevesine taşınır
      _qa.copy(l.driver.quaternion).multiply(l.driverRestInv);
      _q.copy(l.restInv).multiply(_qa).multiply(l.rest);
      _qa.copy(l.restLocal).multiply(_q);
      if (weight >= 1) l.bone.quaternion.copy(_qa);
      else l.bone.quaternion.slerp(_qa, weight);
    }
  };
  parts.syncSkin();
  parts.skin = holder;
  parts.skinBones = bones;
  return true;
}
