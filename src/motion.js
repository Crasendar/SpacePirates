import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';

// Karakter hareketleri: assets/characters/Retro  low poly character (Mixamo animasyonları).
// O dosyanın görünmez iskeleti animasyonları oynatır; her karede kemik yönleri oyundaki karakter
// modelinin (male_casual) kemiklerine aktarılır (yeniden hedefleme):
//  - kollar ve bacaklar: kemikten çocuğuna uzanan yön kopyalanır (iki modelin dinlenme duruşu farklı:
//    biri T, öteki A pozunda; yön eşlemesi bundan etkilenmez)
//  - kalça, gövde, boyun, kafa, ayak: dinlenme duruşuna göre dönüş farkı kopyalanır
//  - kalça yüksekliği iki modelin boy oranıyla ölçeklenir
// Kazma savurma oyunun kendi kol hareketiyle (sürücü eklemler) üstüne bindirilir.

const URL = 'assets/characters/Retro  low poly character/Low poly character.fbx';

// Dosyadaki klip sırası (adları anlamsız: "Armature.006|mixamo.com|Layer0" gibi). Görsel olarak belirlendi.
const CLIPS = { swim: 1 }; // oyunda yalnızca yüzme kullanılıyor (diğerleri: idle 15, walk 6, run 4, crouchIdle 3, crouchWalk 5)

// [kaynak kemik, hedef kemik, yöntem, kaynak çocuk, hedef çocuk]
const RIG = [
  ['mixamorigHips', 'pelvis', 'delta'],
  ['mixamorigSpine', 'spine', 'delta'],
  ['mixamorigSpine2', 'chest', 'delta'],
  ['mixamorigNeck', 'neck', 'delta'],
  ['mixamorigHead', 'head', 'delta'],
  ['mixamorigLeftShoulder', 'shoulder_left', 'dir', 'mixamorigLeftArm', 'upper_arm_left'],
  ['mixamorigLeftArm', 'upper_arm_left', 'dir', 'mixamorigLeftForeArm', 'forearm_left'],
  ['mixamorigLeftForeArm', 'forearm_left', 'dir', 'mixamorigLeftHand', 'hand_left'],
  ['mixamorigLeftHand', 'hand_left', 'dir', 'mixamorigLeftHandIndex1', 'f_middle01L'],
  ['mixamorigRightShoulder', 'shoulder_right', 'dir', 'mixamorigRightArm', 'upper_arm_right'],
  ['mixamorigRightArm', 'upper_arm_right', 'dir', 'mixamorigRightForeArm', 'forearm_right'],
  ['mixamorigRightForeArm', 'forearm_right', 'dir', 'mixamorigRightHand', 'hand_right'],
  ['mixamorigRightHand', 'hand_right', 'dir', 'mixamorigRightHandIndex1', 'f_middle01R'],
  ['mixamorigLeftUpLeg', 'thigh_left', 'dir', 'mixamorigLeftLeg', 'shinL'],
  ['mixamorigLeftLeg', 'shinL', 'dir', 'mixamorigLeftFoot', 'foot_left'],
  ['mixamorigLeftFoot', 'foot_left', 'delta'],
  ['mixamorigRightUpLeg', 'thigh_right', 'dir', 'mixamorigRightLeg', 'shinR'],
  ['mixamorigRightLeg', 'shinR', 'dir', 'mixamorigRightFoot', 'foot_right'],
  ['mixamorigRightFoot', 'foot_right', 'delta'],
];

let cache = null;
const load = () => (cache ||= new FBXLoader().loadAsync(encodeURI(URL)));

const _m = new THREE.Matrix4(), _hInv = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _s = new THREE.Vector3();

/** Kemiğin tutucuya (holder) göre dönüşü ve konumu. */
const _junk = new THREE.Vector3();
function rel(bone, outQ, outP) {
  _m.multiplyMatrices(_hInv, bone.matrixWorld).decompose(outP || _junk, outQ, _s);
}

/**
 * parts: attachSkin sonrası (parts.skinBones, parts.skin var). parts.motion oluşturulur.
 * Yüklenemezse false döner ve eski (sürücü eklemli) animasyon kullanılmaya devam eder.
 */
export async function attachMotion(parts) {
  let src;
  try {
    src = await load();
  } catch (e) {
    console.warn('Karakter animasyonları yüklenemedi:', e);
    return false;
  }
  const SkeletonUtils = await import('three/addons/utils/SkeletonUtils.js');
  const rig = SkeletonUtils.clone(src);
  rig.traverse((o) => { if (o.isMesh) o.visible = false; }); // yalnızca iskelet kullanılır
  const holder = parts.skin, T = parts.skinBones;
  holder.add(rig); // aynı yön: iki model de +Z'ye bakar

  const S = {};
  rig.traverse((o) => { if (o.isBone) S[o.name] = o; });
  holder.updateMatrixWorld(true);
  _hInv.copy(holder.matrixWorld).invert();

  const links = [];
  for (const [sn, tn, mode, scn, tcn] of RIG) {
    const s = S[sn], t = T[tn];
    if (!s || !t) continue;
    const l = { s, t, mode, restLocal: t.quaternion.clone(), restPos: t.position.clone(), sRest: new THREE.Quaternion(), tRest: new THREE.Quaternion(), sP: new THREE.Vector3(), tP: new THREE.Vector3() };
    rel(s, l.sRest, l.sP);
    rel(t, l.tRest, l.tP);
    if (mode === 'dir') {
      l.sc = S[scn]; l.tc = T[tcn];
      if (!l.sc || !l.tc) continue;
    }
    links.push(l);
  }
  const hips = links.find((l) => l.t.name === 'pelvis');
  const hipRatio = hips ? hips.tP.y / hips.sP.y : 1;

  // Klipler
  const mixer = new THREE.AnimationMixer(rig);
  const actions = {};
  for (const [name, i] of Object.entries(CLIPS)) {
    const clip = src.animations[i];
    if (!clip) continue;
    const a = mixer.clipAction(clip);
    a.play();
    a.setEffectiveWeight(0);
    actions[name] = a;
  }
  // Havada: koşu klibinin bacakları açık bir karesi, durağan
  if (src.animations[CLIPS.run]) {
    const air = mixer.clipAction(src.animations[CLIPS.run].clone());
    air.play();
    air.time = src.animations[CLIPS.run].duration * 0.3;
    air.timeScale = 0;
    air.setEffectiveWeight(0);
    actions.air = air;
  }
  const w = {};
  for (const k of Object.keys(actions)) w[k] = 0;
  w.idle = 1;
  let attackW = 0;
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qh = new THREE.Quaternion();
  const hp = new THREE.Vector3();

  parts.motion = {
    /**
     * st: { speed (m/s), grounded, swimming, crouch (0..1), attacking }
     * walkSpeed / runSpeed: oyunun yürüme ve koşma hızları (klip hızını ayarlamak için)
     */
    update(dt, st, walkSpeed = 5, runSpeed = 9) {
      // Hedef ağırlıklar
      const goal = {};
      for (const k of Object.keys(w)) goal[k] = 0;
      const sp = st.speed;
      if (st.swimming) goal.swim = 1;
      else if (!st.grounded) goal.air = 1;
      else {
        const move = THREE.MathUtils.smoothstep(sp, 0.2, 1.2);
        const run = THREE.MathUtils.smoothstep(sp, walkSpeed * 1.05, runSpeed * 0.9);
        const c = st.crouch;
        goal.idle = (1 - move) * (1 - c);
        goal.walk = move * (1 - run) * (1 - c);
        goal.run = move * run * (1 - c);
        goal.crouchIdle = (1 - move) * c;
        goal.crouchWalk = move * c;
      }
      const k = 1 - Math.exp(-10 * dt);
      let sum = 0;
      for (const n of Object.keys(w)) { if (goal[n] === undefined) goal[n] = 0; w[n] += (goal[n] - w[n]) * k; sum += w[n]; }
      for (const [n, a] of Object.entries(actions)) a.setEffectiveWeight(sum > 0 ? w[n] / sum : 0);
      // Adım hızı oyundaki hıza uysun
      if (actions.walk) actions.walk.timeScale = THREE.MathUtils.clamp(sp / (walkSpeed * 0.8), 0.6, 1.6);
      if (actions.run) actions.run.timeScale = THREE.MathUtils.clamp(sp / runSpeed, 0.7, 1.3);
      if (actions.crouchWalk) actions.crouchWalk.timeScale = THREE.MathUtils.clamp(sp / 2.2, 0.5, 1.5);
      if (actions.swim) actions.swim.timeScale = 0.8 + Math.min(1, sp / 3) * 0.5;
      mixer.update(dt);

      // Yeniden hedefleme
      holder.position.y = -parts.body.position.y; // klipler kendi çömelme/sallanma hareketini taşır
      holder.updateMatrixWorld(true);
      _hInv.copy(holder.matrixWorld).invert();
      rig.updateMatrixWorld(true);
      for (const l of links) l.t.quaternion.copy(l.restLocal);
      if (hips) hips.t.position.copy(hips.restPos);
      holder.getWorldQuaternion(qh);
      for (const l of links) {
        const t = l.t;
        t.updateWorldMatrix(false, false);
        if (l.mode === 'delta') {
          rel(l.s, qa);
          // hedef = kaynak · kaynakDinlenme⁻¹ · hedefDinlenme (tutucu uzayında)
          qb.copy(qa).multiply(_q.copy(l.sRest).invert()).multiply(l.tRest);
        } else {
          // Kaynak yön
          rel(l.s, qa, _a); rel(l.sc, _q2, _b);
          _b.sub(_a).normalize();
          // Hedefin şimdiki yönü (çocuğun yerel konumu dönüşten bağımsız)
          _c.copy(l.tc.position).applyMatrix4(t.matrixWorld).applyMatrix4(_hInv);
          _a.setFromMatrixPosition(t.matrixWorld).applyMatrix4(_hInv);
          _c.sub(_a).normalize();
          rel(t, qa);
          qb.setFromUnitVectors(_c, _b).multiply(qa);
        }
        // Tutucu uzayından ebeveyn uzayına
        t.parent.getWorldQuaternion(_q);
        t.quaternion.copy(_q.invert().multiply(qh).multiply(qb));
        if (l === hips) {
          rel(l.s, _q2, hp);
          hp.sub(l.sP).multiplyScalar(hipRatio).add(l.tP);
          holder.localToWorld(hp);
          t.parent.worldToLocal(hp);
          t.position.copy(hp);
        }
        t.updateWorldMatrix(false, false);
      }

      // Kazma savurma: oyunun kol/gövde hareketi üste bindirilir
      attackW += ((st.attacking ? 1 : 0) - attackW) * (1 - Math.exp(-18 * dt));
      if (attackW > 0.01 && parts.syncSkin) parts.syncSkin(attackW, ATTACK_BONES);
      holder.updateMatrixWorld(true);
    },
  };
  // Yalnızca yüzme: kod tabanlı hareketin üstüne yüzme klibi bindirilir (suya girince yumuşak geçiş)
  for (const n of Object.keys(w)) w[n] = 0;
  w.swim = 1;
  const saved = links.map(() => new THREE.Quaternion()), savedHip = new THREE.Vector3();
  let sw = 0;
  /** swimming: suda mı; speed: yatay hız; lift: yüzerken modelin yukarı kaldırılması (gövde birimi) */
  parts.motion.swim = (dt, swimming, speed, lift = 0) => {
    sw += ((swimming ? 1 : 0) - sw) * (1 - Math.exp(-6 * dt));
    if (sw < 0.005) {
      sw = 0;
      if (holder.position.y !== 0) { holder.position.y = 0; holder.updateMatrixWorld(true); }
      return;
    }
    links.forEach((l, i) => saved[i].copy(l.t.quaternion));
    if (hips) savedHip.copy(hips.t.position);
    parts.motion.update(dt, { speed, grounded: true, swimming: true, crouch: 0, attacking: false });
    links.forEach((l, i) => l.t.quaternion.copy(saved[i].slerp(l.t.quaternion, sw)));
    if (hips) hips.t.position.lerpVectors(savedHip, hips.t.position, sw);
    holder.position.y = (-parts.body.position.y + lift) * sw;
    holder.updateMatrixWorld(true);
  };
  return true;
}

// Savururken oyunun kendi hareketini kullanan kemikler
const ATTACK_BONES = new Set(['upper_arm_left', 'upper_arm_right', 'forearm_left', 'forearm_right', 'spine']);
