// Malzemelere "doku" hissi veren prosedürel desen: dünya konumuna göre yumuşak renk lekeleri.
// Dosya/doku gerekmez.

/** Önceki onBeforeCompile ile zincirleme (rüzgâr + desen aynı malzemede çalışabilsin). */
export function chainShader(material, key, fn) {
  const prev = material.onBeforeCompile;
  const prevKey = material._chainKey || '';
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    fn(shader);
  };
  material._chainKey = prevKey + '|' + key;
  material.customProgramCacheKey = () => material._chainKey;
}

export function addDetail(material, { scale = 3, strength = 0.12 } = {}) {
  chainShader(material, `detail-${scale}-${strength}`, (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDetailPos;')
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
        #ifdef USE_INSTANCING
          vDetailPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vDetailPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vDetailPos;
        float detailHash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        // Yumuşak (ara değerli) gürültü: blok/küp deseni oluşturmaz, doğal lekeler verir
        float detailNoise(vec3 p) {
          vec3 i = floor(p);
          vec3 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(detailHash(i), detailHash(i + vec3(1, 0, 0)), f.x),
                mix(detailHash(i + vec3(0, 1, 0)), detailHash(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(detailHash(i + vec3(0, 0, 1)), detailHash(i + vec3(1, 0, 1)), f.x),
                mix(detailHash(i + vec3(0, 1, 1)), detailHash(i + vec3(1, 1, 1)), f.x), f.y),
            f.z);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float dFine = detailNoise(vDetailPos * ${scale.toFixed(2)});
        float dCoarse = detailNoise(vDetailPos * ${(scale * 0.23).toFixed(3)} + 7.0);
        diffuseColor.rgb *= 1.0 + (dFine - 0.5) * ${strength.toFixed(3)} + (dCoarse - 0.5) * ${(strength * 1.2).toFixed(3)};`,
      );
  });
}
