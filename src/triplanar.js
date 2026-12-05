import * as THREE from 'three';
import { chainShader } from './shading.js';
import { surfaceTextures, surfaceMean, SURF, SURF_METERS } from './textures.js';

// Elle boyanmış dokuları UV gerektirmeden uygular.
// - Nesneler (ağaç, kaya, kütük...): yerel uzayda üç yönlü (triplanar) izdüşüm; ağırlıklar keskin
//   (her düz yüz tek bir yönden doku alır: çamurlu karışım yok). Köşe özelliği 'surf' doku katmanını seçer
//   (-1 = dokusuz, yalnızca renk). Köşe rengi dokuyu tonlar.
// - Arazi (yalnızca test alanı): alanın düzlemine tek, temiz izdüşüm; tekrar etmesin diye iki farklı
//   ölçek/açıdaki zemin örneği büyük bir maskeyle değiştirilir. 'zoneMask' köşe özelliği geçişi yumuşatır.

const common = /* glsl */ `
  uniform highp sampler2DArray tSurf;
  uniform float uSurfM[${SURF_METERS.length}];
`;

function uniforms(shader) {
  shader.uniforms.tSurf = { value: surfaceTextures() };
  shader.uniforms.uSurfM = { value: SURF_METERS };
}
// Aynı malzemeye birden fazla doku yaması zincirlenirse ortak tanımlar bir kez eklensin
const decl = (fs) => (fs.includes('sampler2DArray tSurf') ? '' : common);

/** Orman nesneleri için (geometride 'surf' özelliği olmalı). */
export function applyTriplanar(material) {
  chainShader(material, 'tri-asset', (shader) => {
    uniforms(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float surf;\nvarying vec3 vTriPos;\nvarying vec3 vTriN;\nvarying float vSurf;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvTriPos = position;\nvTriN = normal;\nvSurf = surf;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + decl(shader.fragmentShader) + 'varying vec3 vTriPos;\nvarying vec3 vTriN;\nvarying float vSurf;')
      .replace('#include <roughnessmap_fragment>', `
        if (vSurf > -0.5) {
          int L = int(vSurf + 0.5);
          float sc = 1.0 / uSurfM[L];
          vec3 tn = normalize(vTriN);
          vec3 w = pow(abs(tn), vec3(8.0));
          w /= (w.x + w.y + w.z);
          float fl = float(L);
          vec3 tc = texture(tSurf, vec3(vTriPos.zy * sc, fl)).rgb * w.x
                  + texture(tSurf, vec3(vTriPos.xz * sc, fl)).rgb * w.y
                  + texture(tSurf, vec3(vTriPos.xy * sc, fl)).rgb * w.z;
          diffuseColor.rgb *= tc;
        }
        #include <roughnessmap_fragment>`);
  });
}

/**
 * Tüm arazi: yüksekliğe ve eğime göre elle boyanmış katmanlar (çayır, kaya, kar, kum).
 * Çayır dokusu köşe rengiyle (biyom tonu: kuru çayır, orman kenarı, kazılmış toprak) çarpılır; böylece
 * çimen sapları ve zemin aynı renkte kalır. Kaya, kar ve kum kendi boyanmış renklerini kullanır.
 * Katman sınırları üçgen başına değil piksel başına hesaplanır: 5 m'lik üçgenlere yayılan çamurlu geçiş yok.
 */
export function applyTerrainTextures(material, radius) {
  chainShader(material, 'tri-terrain', (shader) => {
    uniforms(shader);
    shader.uniforms.uTerR = { value: radius };
    shader.uniforms.uMeadowMean = { value: surfaceMean(SURF.meadow) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTerPos;\nvarying vec3 vTerN;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvTerPos = position;\nvTerN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + decl(shader.fragmentShader) + `
        uniform float uTerR;
        uniform vec3 uMeadowMean;
        varying vec3 vTerPos;
        varying vec3 vTerN;
        vec3 triS(float L, vec3 p, vec3 w, float sc) {
          return texture(tSurf, vec3(p.zy * sc, L)).rgb * w.x
               + texture(tSurf, vec3(p.xz * sc, L)).rgb * w.y
               + texture(tSurf, vec3(p.xy * sc, L)).rgb * w.z;
        }`)
      .replace('#include <roughnessmap_fragment>', `
        {
          vec3 up = normalize(vTerPos);
          float h = length(vTerPos) - uTerR;
          vec3 tn = normalize(vTerN);
          float slope = dot(tn, up);
          // Düz zemin gezegenin "yukarısından", yamaçlar yüzey normalinden izdüşüm alır
          vec3 wu = pow(abs(up), vec3(8.0)); wu /= (wu.x + wu.y + wu.z);
          vec3 wn = pow(abs(tn), vec3(8.0)); wn /= (wn.x + wn.y + wn.z);
          float macro = triS(${SURF.macro}.0, vTerPos, wu, 1.0 / uSurfM[${SURF.macro}]).r;
          float sandW = 1.0 - smoothstep(1.0, 1.6, h);
          float snowLine = 100.0 + (macro - 0.5) * 8.0;
          float snowW = smoothstep(snowLine - 1.5, snowLine + 1.5, h) * smoothstep(0.5, 0.6, slope);
          float rockW = max(1.0 - smoothstep(0.76, 0.84, slope), smoothstep(43.0, 47.0, h));
          float gs = 1.0 / uSurfM[${SURF.meadow}];
          // Tekrar etmesin: farklı ölçekteki iki örnek büyük lekelerle değişir
          vec3 g = mix(triS(${SURF.meadow}.0, vTerPos, wu, gs),
                       triS(${SURF.meadow}.0, vTerPos + vec3(17.3, 5.1, 11.7), wu, gs * 0.63),
                       smoothstep(0.35, 0.65, macro));
          vec3 c = diffuseColor.rgb * clamp(g / uMeadowMean, 0.0, 2.0);
          // Arazi kayası: nesne kayalarından 2.5 kat büyük ölçek + ikinci örnek (kaldırım gibi tekrar etmesin)
          float rs = 1.0 / (uSurfM[${SURF.rock}] * 2.5);
          vec3 rock = mix(triS(${SURF.rock}.0, vTerPos, wn, rs), triS(${SURF.rock}.0, vTerPos + vec3(7.1, 13.3, 3.9), wn, rs * 0.57),
                          smoothstep(0.3, 0.7, macro)) * mix(0.78, 1.0, smoothstep(0.6, 0.7, slope));
          c = mix(c, rock, rockW);
          c = mix(c, triS(${SURF.snow}.0, vTerPos, wu, 1.0 / uSurfM[${SURF.snow}]), snowW);
          c = mix(c, triS(${SURF.sand}.0, vTerPos, wu, 1.0 / uSurfM[${SURF.sand}]), sandW);
          diffuseColor.rgb = mix(diffuseColor.rgb, c, smoothstep(-0.7, -0.3, h)); // su altı: köşe rengi
        }
        #include <roughnessmap_fragment>`);
  });
}

/** Arazi için: yalnızca 'zoneMask' > 0 olan köşelerde orman zemini dokusu. */
export function applyGroundTexture(material, zone) {
  chainShader(material, 'tri-ground', (shader) => {
    uniforms(shader);
    shader.uniforms.uZoneT1 = { value: zone.t1.clone() };
    shader.uniforms.uZoneT2 = { value: zone.t2.clone() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float zoneMask;\nvarying vec3 vGroundPos;\nvarying float vZone;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvGroundPos = position;\nvZone = zoneMask;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + decl(shader.fragmentShader) + 'uniform vec3 uZoneT1;\nuniform vec3 uZoneT2;\nvarying vec3 vGroundPos;\nvarying float vZone;')
      .replace('#include <roughnessmap_fragment>', `
        if (vZone > 0.001) {
          vec2 uv = vec2(dot(vGroundPos, uZoneT1), dot(vGroundPos, uZoneT2));
          float sc = 1.0 / uSurfM[0];
          vec3 a = texture(tSurf, vec3(uv * sc, 0.0)).rgb;
          vec2 uv2 = mat2(0.8, -0.6, 0.6, 0.8) * (uv * sc * 0.61) + vec2(0.37, 0.71);
          vec3 b = texture(tSurf, vec3(uv2, 0.0)).rgb;
          float m = smoothstep(0.35, 0.65, texture(tSurf, vec3(uv / uSurfM[8], 8.0)).r);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(a, b, m), vZone);
        }
        #include <roughnessmap_fragment>`);
  });
}
