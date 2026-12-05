import * as THREE from 'three';

// Motor alevi (afterburner): uzay gemisi Gezgin'in ana motoruyla jetlerin egzozu aynı alevi kullanır.
// Dış turuncu koni + iç mavi-beyaz çekirdek, toplamalı karışım. Boyu ve parlaklığı gazla orantılı, hafif titrer.
// Grup yerelinde alev +Z yönünde (arkaya) uzanır; grubun konumu motor ağzıdır.

function cone(r) {
  const g = new THREE.ConeGeometry(r, 1, 10, 1, true);
  g.rotateX(Math.PI);     // uç −Y
  g.translate(0, -0.5, 0); // taban y = 0'da
  return g;
}

/** nozzleR: motor ağzının yarıçapı (m); outerK: dış alevin genişlik oranı. Döner: { group, update(throttle, dt) } */
export function makeEngineFlame(nozzleR, outerK = 1) {
  const s = nozzleR / 0.8; // Gezgin'in motor ağzına (0.8 m) göre ölçek
  const mat = (hex) => new THREE.MeshBasicMaterial({
    color: hex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, fog: false, toneMapped: false,
  });
  const outerMat = mat(0xff7a2a), coreMat = mat(0xa8c8ff);
  const group = new THREE.Group();
  const holder = new THREE.Group();
  holder.rotation.x = -Math.PI / 2; // yerel −Y → +Z (arkaya)
  const outer = new THREE.Mesh(cone(0.85 * s * outerK), outerMat);
  const core = new THREE.Mesh(cone(0.5 * s), coreMat);
  for (const m of [outer, core]) { m.frustumCulled = false; m.renderOrder = 5; holder.add(m); }
  group.add(holder);
  let t = Math.random() * 10;
  const oA = new THREE.Color(0xff7a2a), oB = new THREE.Color(0x8a4dff), cA = new THREE.Color(0xa8c8ff), cB = new THREE.Color(0x7fe6ff);
  const oC = new THREE.Color(), cC = new THREE.Color();
  return {
    group,
    tint: 0, // 0: turuncu alev, 1: mavi-mor (seyir motoru)
    update(th, dt) {
      t += dt;
      group.visible = th > 0.02;
      if (!group.visible) return;
      const fl = 1 + Math.sin(t * 43) * 0.06 + Math.sin(t * 71) * 0.05;
      outer.scale.set(0.8 + th * 0.3, (1 + th * 6) * fl * s, 0.8 + th * 0.3);
      core.scale.set(0.85, (0.6 + th * 3.2) * fl * s, 0.85);
      outerMat.color.copy(oC.copy(oA).lerp(oB, this.tint)).multiplyScalar(0.5 + th * 0.6);
      coreMat.color.copy(cC.copy(cA).lerp(cB, this.tint)).multiplyScalar(0.5 + th * 0.5);
    },
  };
}
