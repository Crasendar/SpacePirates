import * as THREE from 'three';
import { chainShader } from './shading.js';

// Rüzgâr: InstancedMesh malzemelerine köşe gölgelendiricisinde sallanma ekler.
// Yerel yüksekliğe göre (tepe çok, kök hiç) sallanır; her örnek kendi konumuna göre farklı fazda.

export const windUniforms = { uTime: { value: 0 }, uWind: { value: 0.4 } }; // uWind: 0 sakin .. 1 en sert

export function applyWind(material, { amp = 0.15, height = 5, fadeRadius = 0 } = {}) {
  material.userData.wind = { amp, height, fadeRadius }; // gölge malzemesi aynı rüzgârı kullansın
  chainShader(material, `wind-${amp}-${height}-${fadeRadius}`, (shader) => {
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uWind = windUniforms.uWind;
    const fade = fadeRadius
      ? `transformed *= 1.0 - smoothstep(${(fadeRadius * 0.7).toFixed(1)}, ${fadeRadius.toFixed(1)}, distance(iPos, cameraPosition));`
      : '';
    shader.vertexShader =
      'uniform float uTime;\nuniform float uWind;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `vec3 transformed = vec3(position);
        #ifdef USE_INSTANCING
          vec3 iPos = instanceMatrix[3].xyz;
        #else
          vec3 iPos = vec3(0.0);
        #endif
        float hk = clamp(position.y / ${height.toFixed(3)}, 0.0, 1.0);
        hk *= hk;
        hk *= 0.55 + 0.9 * uWind; // rüzgâr sertleştikçe daha çok sallanır
        float ph = uTime * (1.3 + 0.8 * uWind) + dot(iPos, vec3(0.11, 0.13, 0.07));
        transformed.x += (sin(ph) * 0.7 + sin(ph * 2.7 + 1.3) * 0.3) * ${amp.toFixed(3)} * hk;
        transformed.z += cos(ph * 0.8) * ${(amp * 0.6).toFixed(3)} * hk;
        ${fade}`,
      );
  });
}

// ---------------------------------------------------------------------------
// Hava rüzgârı: çok hafif (0.5–4 m/s), yönü ve hızı zamanla rastgele, yavaşça değişir.
// Yön dünya uzayında bir birim vektör; bir noktadaki yatay rüzgâr bunun yüzeye izdüşümüdür.
const MAX_WIND = 4;
const _rnd = new THREE.Vector3();

export const wind = {
  dir: new THREE.Vector3(0.6, 0.2, -0.77).normalize(),
  target: new THREE.Vector3(0.6, 0.2, -0.77).normalize(),
  speed: 1.5,
  targetSpeed: 1.5,
  timer: 0,
  max: MAX_WIND,
  update(dt) {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 15 + Math.random() * 35; // 15–50 sn'de bir yeni hedef
      _rnd.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(1.6);
      this.target.copy(this.dir).add(_rnd).normalize();
      this.targetSpeed = 0.5 + Math.random() * (MAX_WIND - 0.5);
    }
    const k = 1 - Math.exp(-dt / 8); // ~8 sn'lik yumuşak geçiş
    this.dir.lerp(this.target, k).normalize();
    this.speed += (this.targetSpeed - this.speed) * k;
    windUniforms.uWind.value = this.speed / MAX_WIND;
  },
  /** up (birim, yüzey normali) noktasındaki yatay rüzgâr hızı vektörü (m/s). */
  at(up, out = new THREE.Vector3()) {
    out.copy(this.dir).addScaledVector(up, -this.dir.dot(up));
    const l = out.length();
    return l < 1e-4 ? out.set(0, 0, 0) : out.multiplyScalar(this.speed / l);
  },
};
