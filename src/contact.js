import * as THREE from 'three';

// Temas gölgeleri: nesnelerin zemine değdiği yerde yumuşak kenarlı, koyu leke (ortam ışığının kapanması).
// Güneş gölgesine ek olarak çalışır: güneş tepedeyken ya da nesne başka bir gölgenin içindeyken de
// ağaç, kaya ve araçlar zemine "oturur", havada süzülüyor gibi görünmez. Gürültü yok: düz, yumuşak geçiş.

const Y = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3(), _n = new THREE.Vector3(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const LIFT = 0.05;

function blobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.45, 'rgba(0,0,0,0.7)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function blobMaterial(opacity) {
  return new THREE.MeshBasicMaterial({
    map: blobTexture(), color: 0x000000, transparent: true, opacity, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
}

/** Nesnenin dibine göre leke yarıçapı (r) ve boyut çarpanı (k). */
function blobFor(o) {
  if (o.label === 'hangara') return { r: 0.9, k: 0.6 };      // hangar duvarı dibi, terminal, sandıklar
  if (o.top) return { r: o.radius * 1.45 + 0.25, k: 1 };     // kaya, kütük, maden
  return { r: Math.max(0.9, o.radius * 5), k: 0.9 };         // ağaç gövdesi
}

export class ContactShadows {
  constructor(planet, scene) {
    this.planet = planet;
    const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);

    // ---- Sabit nesneler (engel listesinden) ----
    const all = [];
    for (const list of planet.obsHash.values()) for (const o of list) all.push(o);
    this.static = new THREE.InstancedMesh(geo, blobMaterial(0.42), Math.max(1, all.length));
    this.entries = [];
    all.forEach((o, i) => {
      const { r, k } = blobFor(o);
      const m = this._place(o.position, r * k);
      this.static.setMatrixAt(i, m);
      if (o.top) this.entries.push({ o, i, m: m.clone(), shown: true }); // kırılabilir (maden) olabilir
    });
    this.static.count = all.length;
    this.static.instanceMatrix.needsUpdate = true;
    this.static.frustumCulled = false;
    this.static.renderOrder = 1;
    scene.add(this.static);
    this._t = 0;

    // ---- Hareketli: karakter ve araçlar ----
    this.dynamic = [];
    this.scene = scene;
  }

  /** Zeminde, zeminin eğimine yatık leke matrisi. */
  _place(pos, r) {
    _d.copy(pos).normalize();
    const ground = this.planet.surfaceRadius(_d.x, _d.y, _d.z, _n);
    if (_n.dot(_d) < 0) _n.negate();
    _p.copy(_d).multiplyScalar(Math.max(ground, this.planet.seaLevel) + LIFT);
    _q.setFromUnitVectors(Y, _n);
    _s.set(r, 1, r);
    return _m.compose(_p, _q, _s).clone();
  }

  /** Hareketli bir nesne için leke ekler; döndürülen nesneyle her kare güncellenir. */
  addDynamic(radius, maxHeight, opacity = 0.5) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), blobMaterial(opacity));
    mesh.renderOrder = 1;
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);
    const item = { mesh, radius, maxHeight, opacity };
    this.dynamic.push(item);
    return item;
  }

  /** item: addDynamic sonucu; pos: nesnenin konumu; visible: gösterilsin mi; height: zeminden yükseklik (verilmezse pos'tan). */
  setDynamic(item, pos, visible = true, height = null) {
    if (!visible || (height !== null && height > item.maxHeight)) { item.mesh.visible = false; return; }
    const planet = this.planet;
    _d.copy(pos).normalize();
    const ground = planet.surfaceRadius(_d.x, _d.y, _d.z, _n);
    const h = height ?? pos.length() - Math.max(ground, planet.seaLevel);
    if (h > item.maxHeight || ground < planet.seaLevel) { item.mesh.visible = false; return; }
    if (_n.dot(_d) < 0) _n.negate();
    const f = 1 - Math.max(0, h) / item.maxHeight; // yükseldikçe solar ve biraz büyür
    item.mesh.visible = true;
    item.mesh.material.opacity = item.opacity * f * f;
    _p.copy(_d).multiplyScalar(Math.max(ground, planet.seaLevel) + LIFT);
    _q.setFromUnitVectors(Y, _n);
    const r = item.radius * (1 + (1 - f) * 0.6);
    _s.set(r, 1, r);
    item.mesh.matrix.compose(_p, _q, _s);
  }

  /** Kırılan / yeniden çıkan madenlerin lekesini aç-kapa (saniyede bir bakılır). */
  update(dt) {
    this._t += dt;
    if (this._t < 1) return;
    this._t = 0;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    let dirty = false;
    for (const e of this.entries) {
      const show = !e.o.disabled;
      if (show === e.shown) continue;
      e.shown = show;
      this.static.setMatrixAt(e.i, show ? e.m : zero);
      dirty = true;
    }
    if (dirty) this.static.instanceMatrix.needsUpdate = true;
  }
}
