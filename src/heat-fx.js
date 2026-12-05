import * as THREE from 'three';

// Atmosfer sürtünmesi efekti (yeniden giriş ısınması): aracın önünde akkor bir şok kabuğu,
// arkasında hız yönünde uzanan alev kuyruğu ve geriye akan kıvılcım şeritleri.
// Her şey hız vektörüne hizalanır; yoğunluk 0..1 (set ile) yumuşakça açılıp kapanır.

const vert = /* glsl */ `
varying vec3 vN; varying vec3 vV; varying float vY;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  vY = uv.y;
  gl_Position = projectionMatrix * mv;
}`;
const frag = /* glsl */ `
uniform vec3 uColor; uniform float uK; uniform float uTime; uniform float uFadeY;
varying vec3 vN; varying vec3 vV; varying float vY;
void main() {
  float rim = pow(clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 1.6);
  float along = mix(1.0, smoothstep(0.0, 1.0, vY), uFadeY); // kuyrukta uca doğru söner
  float flick = 0.85 + 0.15 * sin(uTime * 37.0 + vY * 20.0);
  gl_FragColor = vec4(uColor * (0.08 + rim) * along * flick * uK, 1.0); // kenarlar parlak, ortası saydam
}`;

function glowMat(color, fadeY) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uK: { value: 0 }, uTime: { value: 0 }, uFadeY: { value: fadeY } },
    vertexShader: vert, fragmentShader: frag,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
}

export class HeatFX {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.group.frustumCulled = false;
    scene.add(this.group);
    // Yerel eksen: +Z = hız yönü (ön)
    this.shellMat = glowMat(0xff8a3a, 0);
    this.shell = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), this.shellMat);
    this.tailMat = glowMat(0xff5a1e, 1);
    const tg = new THREE.ConeGeometry(1, 1, 18, 1, true); // uv.y: tabanda 0, uçta 1
    tg.rotateX(Math.PI);      // uç aşağı (−Y)
    tg.translate(0, -0.5, 0); // taban y=0, uç y=-1
    tg.rotateX(Math.PI / 2);  // uç −Z (arkaya)
    // uv.y'yi ters çevir: tabanda (ön) 1, uçta 0 → uca doğru söner
    const uv = tg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    this.tail = new THREE.Mesh(tg, this.tailMat);
    this.inner = new THREE.Mesh(tg, glowMat(0xffd27a, 1));
    for (const m of [this.shell, this.tail, this.inner]) { m.frustumCulled = false; m.renderOrder = 6; this.group.add(m); }
    // Kıvılcım şeritleri
    this.sparkMat = new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    const sg = new THREE.BoxGeometry(0.07, 0.07, 1);
    this.sparks = [];
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(sg, this.sparkMat);
      m.frustumCulled = false;
      m.renderOrder = 6;
      this.group.add(m);
      this.sparks.push({ m, z: 0, life: 0, x: 0, y: 0 });
    }
    this.k = 0;
    this.time = 0;
    this._q = new THREE.Quaternion();
    this._z = new THREE.Vector3(0, 0, 1);
  }

  /**
   * veh: araç (position, velocity); goal: istenen yoğunluk 0..1; size: aracın yarı boyu (m)
   * Döner: şu anki yoğunluk (kamera sarsıntısı için)
   */
  update(dt, veh, goal, size = 6) {
    this.time += dt;
    this.k += (goal - this.k) * (1 - Math.exp(-(goal > this.k ? 3 : 1.5) * dt));
    const k = this.k;
    this.group.visible = !!veh && k > 0.01;
    if (!this.group.visible) return k;
    const v = veh.velocity, sp = v.length();
    if (sp > 0.5) this.group.quaternion.copy(this._q.setFromUnitVectors(this._z, v.clone().divideScalar(sp)));
    this.group.position.copy(veh.heatCenter ? veh.heatCenter() : veh.position);
    const R = size;
    const fl = 1 + Math.sin(this.time * 29) * 0.04;
    this.shell.scale.set(R * 0.6 * fl, R * 0.6 * fl, R * 0.95);
    this.shell.position.set(0, 0, R * 0.3);
    const L = R * (2.5 + 3.5 * k);
    this.tail.scale.set(R * 0.8, R * 0.8, L * fl);
    this.tail.position.set(0, 0, R * 0.2);
    this.inner.scale.set(R * 0.4, R * 0.4, L * 0.6 * fl);
    this.inner.position.set(0, 0, R * 0.3);
    for (const m of [this.shellMat, this.tailMat, this.inner.material]) {
      m.uniforms.uTime.value = this.time;
    }
    this.shellMat.uniforms.uK.value = k * 0.85;
    this.tailMat.uniforms.uK.value = k * 0.9;
    this.inner.material.uniforms.uK.value = k * 0.8;
    // Kıvılcımlar: önde doğar, hızla geriye akar
    this.sparkMat.color.setHex(0xffb060).multiplyScalar(0.4 + k);
    for (const s of this.sparks) {
      s.life -= dt;
      if (s.life <= 0) {
        const a = Math.random() * Math.PI * 2, r = R * (0.3 + Math.random() * 0.6);
        s.x = Math.cos(a) * r; s.y = Math.sin(a) * r;
        s.z = R * (0.2 + Math.random() * 0.4);
        s.life = 0.25 + Math.random() * 0.35;
        s.speed = R * (6 + Math.random() * 6);
      }
      s.z -= s.speed * dt;
      const len = R * (0.4 + k * 0.9);
      s.m.position.set(s.x, s.y, s.z - len / 2);
      s.m.scale.set(1, 1, len);
      s.m.visible = Math.random() < 0.3 + 0.7 * k;
    }
    return k;
  }
}
