import * as THREE from 'three';
import { chainShader } from './shading.js';

// PSX (PlayStation 1) görünümü: köşeler kaba bir ekran ızgarasına yapışır ("titreyen" geometri).
// Düşük çözünürlük, renk azaltma ve titrekleme (dithering) postfx.js ve main.js'te yapılır.

export const PSX_HEIGHT = 540; // dengeli: 1080p ekranda tam 2 kat keskin piksel   // oyunun çizildiği satır sayısı (ekrana keskin piksellerle büyütülür)
const SNAP = 0.6;                // köşe ızgarası = çözünürlük * SNAP (küçüldükçe titreme artar)

export const psxUniforms = { uSnap: { value: new THREE.Vector2(320, 240) } };

export function setPsxResolution(w, h) {
  psxUniforms.uSnap.value.set(w * SNAP, h * SNAP);
}

function applyPsx(material) {
  chainShader(material, 'psx', (shader) => {
    shader.uniforms.uSnap = psxUniforms.uSnap;
    shader.vertexShader =
      'uniform vec2 uSnap;\n' +
      shader.vertexShader.replace(
        '#include <logdepthbuf_vertex>',
        `{ vec4 sp = gl_Position;
           sp.xy = floor(sp.xy / sp.w * uSnap * 0.5 + 0.5) / (uSnap * 0.5) * sp.w;
           gl_Position = sp; }
         #include <logdepthbuf_vertex>`,
      );
  });
}

/** Sahnedeki tüm (gökyüzü dışı) malzemelere köşe titremesini uygula. */
export function psxScene(scene) {
  const done = new Set();
  scene.traverse((o) => {
    if (!o.isMesh && !o.isPoints) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || m.isShaderMaterial || done.has(m)) continue;
      applyPsx(m);
      done.add(m);
    }
  });
}
