import * as THREE from 'three';
import { chainShader } from './shading.js';
import { smoothstep } from './noise.js';

// Görsel eğrilik ayarı: dünya, oyuncunun bulunduğu nokta etrafında daha büyük bir küreymiş gibi çizilir.
// Yüzey üzerindeki mesafeler ve yükseklikler korunur, yalnızca kavis K kat azalır.
// Yerdeyken dünya neredeyse düz hissettirir; oyuncu yükseldikçe K -> 1 olur ve gerçek kavis görünür.
// Fizik ve oyun mantığı gerçek küre üzerinde çalışmaya devam eder (oyuncunun yakınında fark ~milimetre).

const K_GROUND = 3;      // yerdeyken kavis kaç kat azaltılır
const K_HIGH = 1;        // yüksekteyken (1 = gerçek kavis)
const ALT_START = 25;    // bu yükseklikten (m) itibaren kavis belirginleşmeye başlar
const ALT_FULL = 100;    // bu yükseklikte gerçek kavis

export const bendUniforms = {
  uBendUp: { value: new THREE.Vector3(0, 1, 0) },
  uBendR: { value: 400 },
  uBendK: { value: 1 },
};

const GLSL = /* glsl */ `
uniform vec3 uBendUp;
uniform float uBendR;
uniform float uBendK;
vec3 bendRotate(vec3 v, vec3 a, float ang) {
  float c = cos(ang), s = sin(ang);
  return v * c + cross(a, v) * s + a * dot(a, v) * (1.0 - c);
}
// p: gerçek dünya konumu. Daha büyük (uBendR * uBendK) küreye taşınmış konumu döndürür.
vec3 bendPos(vec3 p, out vec3 axis, out float dAngle) {
  axis = vec3(1.0, 0.0, 0.0);
  dAngle = 0.0;
  float r = length(p);
  vec3 d = p / r;
  float c = dot(d, uBendUp);
  vec3 t = d - uBendUp * c;
  float tl = length(t);
  if (tl < 1e-6 || uBendK < 1.0001) return p;
  t /= tl;
  float th = atan(tl, c);           // küçük açılarda acos'tan çok daha hassas
  float Rb = uBendR * uBendK;
  float thb = th / uBendK;
  axis = normalize(cross(uBendUp, t));
  dAngle = thb - th;
  vec3 C = uBendUp * (uBendR - Rb);
  return C + (Rb + (r - uBendR)) * (uBendUp * cos(thb) + t * sin(thb));
}
`;

function projectChunk(withNormals) {
  return /* glsl */ `
  vec4 bendWorld = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    bendWorld = instanceMatrix * bendWorld;
  #endif
  bendWorld = modelMatrix * bendWorld;
  vec3 bendAxis; float bendAngle;
  bendWorld.xyz = bendPos(bendWorld.xyz, bendAxis, bendAngle);
  vec4 mvPosition = viewMatrix * bendWorld;
  gl_Position = projectionMatrix * mvPosition;
  ${withNormals ? `
  #if !defined(FLAT_SHADED) && defined(NORMAL_BEND_OK)
    vec3 bendN = (vec4(vNormal, 0.0) * viewMatrix).xyz; // görüş -> dünya
    bendN = bendRotate(bendN, bendAxis, bendAngle);
    vNormal = normalize((viewMatrix * vec4(bendN, 0.0)).xyz);
  #endif` : ''}
  `;
}

let counter = 0;
const bentMats = new WeakSet(); // aynı malzeme iki kez eğilmesin

export function applyBend(material, { normals = true } = {}) {
  if (normals) { if (bentMats.has(material)) return; bentMats.add(material); }
  chainShader(material, `bend-${++counter}`, (shader) => {
    Object.assign(shader.uniforms, bendUniforms);
    // vNormal yalnızca ışık alan malzemelerde var (MeshBasicMaterial vb. için normal eğme atlanır)
    const hasNormal = !material.isMeshBasicMaterial && !material.isPointsMaterial && !material.isLineBasicMaterial;
    shader.vertexShader = (hasNormal ? '#define NORMAL_BEND_OK\n' : '') + shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + GLSL)
      .replace('#include <project_vertex>', projectChunk(normals))
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = bendWorld;');
  });
}

/** Sonradan kurulan nesneleri (füzeler, patlamalar) de eğer: görüntüleri eğilmiş arazinin üstünde doğru yerde dursun. */
export function bendObjects(roots) {
  for (const root of roots) root.traverse((o) => {
    if (!o.isMesh) return;
    const mat = o.material;
    if (!mat || Array.isArray(mat) || mat.isShaderMaterial) return;
    applyBend(mat);
    o.frustumCulled = false;
  });
}

/**
 * Sahnedeki gezegene bağlı her şeyi (arazi, su, ağaçlar, kayalar, çimen, bulutlar) eğer.
 * Gölgeler de aynı şekilde eğilsin diye her nesneye özel gölge malzemesi verilir.
 * exclude: eğilmeyecek kök nesneler (gökyüzü, karakter).
 */
export function bendScene(scene, exclude, windOf) {
  const done = new Set();
  const depthFor = new Map();
  const excluded = (o) => {
    for (let p = o; p; p = p.parent) if (exclude.includes(p)) return true;
    return false;
  };
  scene.traverse((o) => {
    if (!o.isMesh || excluded(o)) return;
    const mat = o.material;
    if (!mat || Array.isArray(mat) || mat.isShaderMaterial) return;
    if (!done.has(mat)) {
      applyBend(mat);
      done.add(mat);
    }
    o.frustumCulled = false; // eğilmiş konum, eğilmemiş sınır küresinin dışına çıkabilir
    if (o.castShadow) {
      let depth = depthFor.get(mat);
      if (!depth) {
        depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
        const wind = windOf(mat);
        if (wind) wind(depth); // rüzgârlı malzemelerin gölgesi de sallansın
        if (mat.alphaTest > 0 && mat.map) { depth.map = mat.map; depth.alphaTest = mat.alphaTest; } // yaprak kartları: kesik gölge
        applyBend(depth, { normals: false });
        depthFor.set(mat, depth);
      }
      o.customDepthMaterial = depth;
    }
  });
}

/** Her kare: eğrilik merkezini oyuncuya taşı, yüksekliğe göre kavisi ayarla. */
export function updateBend(up, planetRadius, altitude) {
  bendUniforms.uBendUp.value.copy(up);
  bendUniforms.uBendR.value = planetRadius;
  const k = smoothstep(ALT_START, ALT_FULL, altitude);
  bendUniforms.uBendK.value = K_GROUND + (K_HIGH - K_GROUND) * k;
}
