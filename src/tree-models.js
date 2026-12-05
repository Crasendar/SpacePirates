import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { chainShader } from './shading.js';
import { applyWind } from './wind.js';

// Ağaç ve çalı modelleri: assets/environment/tree_pack_1.1 (her model kendi dokusuyla; dal ve yapraklar
// alfa kesimli kartlar). Modeller santimetre biriminde: metreye çevrilir, tabanı y = 0'a oturtulur.
// Kart normalleri ağacın tepesinin ortasından dışarı bakacak şekilde yeniden verilir: kartlar tek tek
// değil bütün bir taç gibi aydınlanır (stilize ağaçlarda yaygın yöntem).

const DIR = 'assets/environment/tree_pack_1.1/';
const SETS = {
  pine: { files: ['tree03', 'tree04', 'tree07', 'tree09', 'tree10'], height: 10, wind: { amp: 0.12, height: 7 } },
  broadleaf: { files: ['tree16', 'tree19', 'tree20', 'tree23', 'tree24', 'tree25', 'tree30'], height: 9, wind: { amp: 0.14, height: 7 } },
  bush: { files: ['bush02', 'bush04', 'bush06', 'bush08'], height: 1.5, wind: { amp: 0.06, height: 1.2 } },
};

function prepare(obj, height) {
  obj.updateMatrixWorld(true);
  let mesh = null;
  obj.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
  const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  for (const name of Object.keys(geo.attributes)) if (name !== 'position' && name !== 'uv') geo.deleteAttribute(name);
  geo.computeBoundingBox();
  const b = geo.boundingBox;
  geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
  const k = height / (b.max.y - b.min.y);
  geo.scale(k, k, k);
  // Taç normalleri: tepe merkezinden dışarı, biraz yukarı eğik
  const pos = geo.attributes.position, n = new Float32Array(pos.count * 3), v = new THREE.Vector3();
  const cy = height * 0.6;
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), (pos.getY(i) - cy) * 0.6, pos.getZ(i));
    if (v.lengthSq() < 1e-6) v.set(0, 1, 0);
    v.normalize();
    v.y += 0.35;
    v.normalize();
    n.set([v.x, v.y, v.z], i * 3);
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  geo.computeBoundingSphere();
  return geo;
}

function material(tex, wind) {
  const mat = new THREE.MeshStandardMaterial({
    map: tex, roughness: 0.92, metalness: 0, alphaTest: 0.5, side: THREE.DoubleSide, alphaToCoverage: true,
  });
  // Kartın arka yüzü de aynı normalle aydınlansın
  chainShader(mat, 'leaf-noflip', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      'float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;');
  });
  applyWind(mat, wind);
  return mat;
}

/**
 * Tüm ağaç/çalı modellerini yükler: { pine: [{ geo, mat }], broadleaf: [...], bush: [...] }.
 * Yüklenemeyen model atlanır; bir türün hiç modeli yüklenemezse o tür boş dizi olur (eski modeller kullanılır).
 */
export async function loadTreeModels() {
  const fbx = new FBXLoader(), tl = new THREE.TextureLoader();
  const out = {};
  await Promise.all(Object.entries(SETS).map(async ([kind, set]) => {
    const list = await Promise.all(set.files.map(async (f) => {
      try {
        const [obj, tex] = await Promise.all([fbx.loadAsync(`${DIR}models/${f}.fbx`), tl.loadAsync(`${DIR}textures/${f}.png`)]);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        return { geo: prepare(obj, set.height), mat: material(tex, set.wind) };
      } catch (e) {
        console.warn('Ağaç modeli yüklenemedi:', f, e);
        return null;
      }
    }));
    out[kind] = list.filter(Boolean);
  }));
  return out;
}
