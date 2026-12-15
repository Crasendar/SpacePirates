import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

// Görüntü sonrası: yalnızca hafif renk düzenleme (sanat yönetimi: motion blur, chromatic aberration,
// film grain, dithering ve pixelation yok). Hafif desatüre, nötr kontrast, sıcak ışık / serin gölge,
// çok hafif vinyet.

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSaturation: { value: 1.08 }, // canlı ama abartısız doğa renkleri
    uContrast: { value: 1.06 },   // ışık/gölge ayrımı belirgin
    uGain: { value: new THREE.Vector3(1.05, 1.01, 0.93) },  // güneşli yüzler sıcak, altın tonlu
    uLift: { value: new THREE.Vector3(0.0, 0.016, 0.05) },  // gölgeler serin mavi
    uVignette: { value: 0.35 },    // fark edilmeyecek kadar hafif
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSaturation, uContrast, uVignette;
    uniform vec3 uGain, uLift;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, uSaturation);
      c = (c - 0.5) * uContrast + 0.5;
      c = c * uGain + uLift * (1.0 - c);
      vec2 d = vUv - 0.5;
      c *= 1.0 - dot(d, d) * uVignette;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }
  `,
};

export function createPostFX(renderer, scene, camera) {
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }); // MSAA: keskin ama yumuşak kenarlar
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  // Yumuşak parıltı: güneşe yakın gökyüzü ve parlak yüzeyler hafifçe ışık saçar (atmosferik his)
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.75, 0.82);
  composer.addPass(bloom);
  composer.addPass(new OutputPass()); // ton eşleme + sRGB
  composer.addPass(new ShaderPass(GradeShader));

  let usePost = true;
  const setSize = (w, h) => {
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
  };
  /** Kalite: görüntü sonrası açık/kapalı, MSAA örnek sayısı ve parıltı (bloom) */
  const setQuality = ({ samples, bloom: bloomOn, postfx = true }) => {
    usePost = postfx;
    bloom.enabled = bloomOn;
    for (const t of [composer.renderTarget1, composer.renderTarget2]) {
      if (t.samples !== samples) { t.samples = samples; t.dispose(); }
    }
  };
  return {
    render: () => (usePost ? composer.render() : renderer.render(scene, camera)),
    setSize,
    setQuality,
  };
}
