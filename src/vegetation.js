import * as THREE from 'three';
import { mulberry32, randomDirection, smoothstep } from './noise.js';
import { applyWind } from './wind.js';
import { pineGeo, roundTreeGeo, bushGeoStyle } from './style-trees.js';
import { addLeafTwin } from './foliage.js';

// Dünyadaki çamlar, yapraklı ağaçlar ve çalılar. (Kayalar mining.js içinde: kazılabilirler.)
// Modeller araçların tasarım dilinde (style-trees.js, docs/STYLE_GUIDE.md): doku yok, düşük kenarlı şekiller.
// Her türün birkaç farklı modeli var; hepsi InstancedMesh ile çizilir.

const _Y = new THREE.Vector3(0, 1, 0);

/** models: loadTreeModels() sonucu (varsa ağaç/çalı modelleri dosyadan; yoksa çizilen modeller). */
export function populate(planet, scene, seed, models = {}) {
  const rand = mulberry32(seed);
  const areaK = Math.min(3, (planet.radius / 400) ** 2); // 400 m yarıçapa göre
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8, metalness: 0 });
  applyWind(material, { amp: 0.12, height: 7 });

  const kinds = {
    pine: {
      geos: [
        ...[0, 1, 2].map((i) => pineGeo(seed + 200 + i, { height: 10, tiers: 3, radius: 2.6 })),
        ...[0, 1].map((i) => pineGeo(seed + 210 + i, { height: 11.5, tiers: 4, radius: 2.1 })),
      ],
      max: Math.round(4000 * areaK), items: [], trunk: 0.3,
    },
    broadleaf: { geos: [0, 1, 2, 3].map((i) => roundTreeGeo(seed + 220 + i, { height: 8.5, autumn: i === 3 })), max: Math.round(900 * areaK), items: [], trunk: 0.22 },
    bush: { geos: [0, 1, 2].map((i) => bushGeoStyle(seed + 230 + i)), max: Math.round(1500 * areaK), items: [], trunk: 0 },
  };
  void models; // dosyadan yüklenen dokulu modeller artık kullanılmıyor (stil kılavuzu: doku yok)

  const d = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < 45000 * areaK; i++) {
    randomDirection(rand, d);
    const r = planet.surfaceRadius(d.x, d.y, d.z, n);
    const h = r - planet.radius;
    if (h < 1.5 || h > 30) continue;
    if (n.dot(d) < 0.82) continue;
    if (planet.onRunway(d.x, d.y, d.z, 14)) continue; // pist ve çevresi boş kalsın
    if (planet._forestF(d.x, d.y, d.z) > 0 || planet.forestZone && d.distanceTo(planet.forestZone.center) * planet.radius < planet.forestZone.radius) continue; // prototip orman alanı forest.js'te
    const f = planet.forestAt(d.x, d.y, d.z);
    const push = (kind, s) => {
      const k = kinds[kind];
      if (k.items.length < k.max) k.items.push({ r, d: d.clone(), s, model: Math.floor(rand() * k.geos.length) });
    };
    if (f > 0.06 && rand() < 0.6 * smoothstep(0.06, 0.2, f)) push('pine', 0.6 + rand() * 0.5);
    else if (f > -0.15 && f <= 0.06 && rand() < 0.05) push('broadleaf', 0.75 + rand() * 0.45);
    else if (rand() < 0.04) push('bush', 0.7 + rand() * 0.8);
  }

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), qYaw = new THREE.Quaternion();
  const p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  const meshes = [];
  for (const kind of Object.values(kinds)) {
    kind.geos.forEach((geo, gi) => {
      const items = kind.items.filter((it) => it.model === gi);
      if (!items.length) return;
      const mesh = new THREE.InstancedMesh(geo, kind.mats ? kind.mats[gi] : material, items.length);
      mesh.castShadow = true;
      // Ağaçlar yere gölge düşürür ama kendi dal katmanlarının gölgesini almaz: yoksa ağacın tamamı
      // kendi gölgesinde kalıp siyaha döner (stilize oyunlarda yaygın yöntem)
      mesh.receiveShadow = false;
      items.forEach((it, idx) => {
        q.setFromUnitVectors(_Y, it.d).multiply(qYaw.setFromAxisAngle(_Y, rand() * Math.PI * 2));
        sc.setScalar(it.s);
        p.copy(it.d).multiplyScalar(it.r - 0.1 * it.s);
        m.compose(p, q, sc);
        mesh.setMatrixAt(idx, m);
        mesh.setColorAt(idx, col.setScalar(0.92 + rand() * 0.14)); // yalnızca hafif parlaklık farkı
        if (kind.trunk) planet.addObstacle(p, kind.trunk * it.s); // karakter gövdelerin içinden geçemez
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
      meshes.push(mesh);
      const leaves = addLeafTwin(mesh, scene);
      if (leaves) meshes.push(leaves);
    });
  }
  return meshes;
}
