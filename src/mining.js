import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, randomDirection, smoothstep } from './noise.js';
import { plain, merge, rockGeometry } from './geo-utils.js';
import { RESOURCES } from './inventory.js';
import { sfx } from './audio.js';
import { rockGeoStyle, STYLE } from './style-trees.js';
import { SURF, surfaceTexture2D } from './textures.js';

// Dünyadaki kayalar (manzara; kazma mekaniği kaldırıldı, kod ileride yeniden kullanılabilir).
// Eski: kazılabilir maden noktaları: kayalar, bakır/demir damarları, kristal kümeleri.
// Her tür için iki InstancedMesh vardır: kaya gövdesi + (varsa) maden parçaları.
// Kırılan madenden ganimet saçılır, sonra oyuncuya uçup envantere girer.

const NODE_TYPES = {
  stone: { name: 'Kaya', ore: null, metallic: false, loot: [['stone', 1, 2]], chip: 0x8a857c },
  copper: { name: 'Bakır Damarı', ore: 'copper', hp: 4, metallic: true, loot: [['copper', 2, 4], ['stone', 1, 1]], chip: 0xd07a3c },
  iron: { name: 'Demir Damarı', ore: 'iron', hp: 6, metallic: true, loot: [['iron', 2, 3], ['stone', 1, 2]], chip: 0xa8614a },
  crystal: { name: 'Kristal Kümesi', ore: 'crystal', hp: 8, metallic: true, loot: [['crystal', 1, 3]], chip: 0x7fe6ff },
};

const CAPS = { stone: 1400, copper: 0, iron: 0, crystal: 0 }; // maden cevherleri kaldırıldı: yalnızca manzara kayaları
const RESPAWN_TIME = 240; // saniye
const REACH = 1.9;        // göğüsten maden yüzeyine en fazla mesafe
const GRAVITY = 18;
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

const Y = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _v = new THREE.Vector3();
const _to = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _chest = new THREE.Vector3();
const _facing = new THREE.Vector3();
const _n = new THREE.Vector3();
const _col = new THREE.Color();

function oreGeometry(type, seed) {
  const rand = mulberry32(seed);
  const parts = [];
  const d = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const pickDir = (minY) => {
    do randomDirection(rand, d); while (d.y < minY);
    return d;
  };
  // Kaya yüzeyine yakın bir nokta (rockGeometry ile aynı basıklık)
  const surface = (dir, k) => new THREE.Vector3(dir.x * k, dir.y * k * 0.7 + 0.25, dir.z * k);

  if (type === 'crystal') {
    const count = 6 + Math.floor(rand() * 3);
    for (let i = 0; i < count; i++) {
      pickDir(0.3);
      // Altıgen prizma + sivri uç (araç camı turkuazı): iri, okunur kristaller
      const h = 0.45 + rand() * 0.6, r = 0.1 + rand() * 0.07;
      const body = new THREE.CylinderGeometry(r, r * 1.1, h, 6, 1).translate(0, h / 2, 0);
      const tip = new THREE.ConeGeometry(r, r * 1.7, 6).translate(0, h + r * 0.85, 0);
      const g = mergeGeometries([body.toNonIndexed(), tip.toNonIndexed()]);
      g.applyQuaternion(q.setFromUnitVectors(Y, d));
      const at = surface(d, 0.6);
      g.translate(at.x, at.y, at.z);
      parts.push(plain(g));
    }
  } else {
    const count = 7 + Math.floor(rand() * 4);
    for (let i = 0; i < count; i++) {
      pickDir(-0.15);
      const g = new THREE.OctahedronGeometry(0.18 + rand() * 0.16, 0);
      g.scale(1, 0.7 + rand() * 0.6, 1);
      g.applyQuaternion(q.setFromUnitVectors(Y, d));
      const at = surface(d, 0.88);
      g.translate(at.x, at.y, at.z);
      parts.push(plain(g));
    }
  }
  return merge(parts);
}

// Cevher malzemeleri: doku yok, araç paletinin vurguları (STYLE_GUIDE): bakır = turuncu, kristal = cam turkuazı,
// demir = koyu arduvaz
function oreMaterial(type) {
  const flat = { flatShading: true };
  if (type === 'copper') return new THREE.MeshStandardMaterial({ ...flat, color: STYLE.copper, roughness: 0.45, metalness: 0.35 });
  if (type === 'iron') return new THREE.MeshStandardMaterial({ ...flat, color: 0x4a4f58, roughness: 0.5, metalness: 0.45 });
  return new THREE.MeshStandardMaterial({ ...flat, color: STYLE.crystal, roughness: 0.25, metalness: 0.2, emissive: 0x1a4a5e, emissiveIntensity: 0.7 });
}

export class Mining {
  constructor({ planet, scene, seed, spawnDir, inventory, camera }) {
    this.planet = planet;
    this.scene = scene;
    this.inventory = inventory;
    this.camera = camera;
    this.time = 0;
    this.nodes = [];
    this.target = null;
    this.enabled = true; // main: elde kazma var mı
    this.shaking = new Set();
    this.drops = [];
    this._respawnTimer = 0;
    this._rand = mulberry32(seed ^ 0x9e3779b9);

    const rand = mulberry32(seed);
    this._generate(rand, spawnDir);
    this._buildMeshes(seed);
    this._buildEffects();
  }

  // ---------- Yerleşim ----------

  _isFree(pos, radius) {
    let free = true;
    this.planet.forEachObstacleNear(pos, (o) => {
      if (free && !o.disabled && o.position.distanceTo(pos) < o.radius + radius + 0.4) free = false;
    });
    return free;
  }

  _tryAdd(type, d, r, s, rand) {
    const radius = type === 'stone' ? 0.9 * s : 1.0 * s;
    if (this.planet.onRunway(d.x, d.y, d.z, 8)) return false; // pistte maden olmasın
    _p.copy(d).multiplyScalar(r);
    if (!this._isFree(_p, radius)) return false;

    const quat = new THREE.Quaternion().setFromUnitVectors(Y, d);
    quat.multiply(new THREE.Quaternion().setFromAxisAngle(Y, rand() * Math.PI * 2));
    const scale = new THREE.Vector3();
    if (type === 'stone') {
      const axis = new THREE.Vector3(rand() - 0.5, 0, rand() - 0.5).normalize();
      quat.multiply(new THREE.Quaternion().setFromAxisAngle(axis, (rand() - 0.5) * 0.6));
      scale.set(s, s * (0.6 + rand() * 0.6), s * (0.8 + rand() * 0.4));
    } else {
      scale.setScalar(s);
    }

    const pos = d.clone().multiplyScalar(r - 0.15 * s);
    const center = pos.clone().addScaledVector(d, 0.35 * scale.y);
    const hp = type === 'stone' ? Math.max(2, Math.round(1 + s * 2.5)) : NODE_TYPES[type].hp;
    const obstacle = type === 'stone' && s < 0.7 ? null : this.planet.addObstacle(pos, radius * 0.9);
    if (obstacle) obstacle.top = scale.y * 1.05; // üzerine çıkılabilir (kubbe yüksekliği)

    this.nodes.push({
      type, pos, center, dir: d.clone(), quat, scale, radius, size: s,
      hp, maxHp: hp, alive: true, respawnAt: 0, index: -1, obstacle,
      shake: 0, tint: 0.85 + rand() * 0.25, highlighted: false,
    });
    return true;
  }

  _generate(rand, spawnDir) {
    const planet = this.planet;
    const counts = { stone: 0, copper: 0, iron: 0, crystal: 0 };
    const areaK = Math.min(3, (planet.radius / 400) ** 2);
    const caps = Object.fromEntries(Object.entries(CAPS).map(([k, v]) => [k, Math.round(v * areaK)]));
    const d = new THREE.Vector3();
    const spawnPos = spawnDir.clone().multiplyScalar(planet.radius);

    const add = (type, dir, r, s) => {
      if (counts[type] >= caps[type]) return false;
      if (this._tryAdd(type, dir, r, s, rand)) {
        counts[type]++;
        return true;
      }
      return false;
    };

    // Başlangıç noktasının yakınında garanti madenler (hemen denemek için)
    const near = [['stone', 1.3], ['stone', 0.9]];
    const t1 = new THREE.Vector3().crossVectors(spawnDir, Math.abs(spawnDir.y) < 0.9 ? Y : new THREE.Vector3(1, 0, 0)).normalize();
    const t2 = new THREE.Vector3().crossVectors(spawnDir, t1);
    near.forEach(([type, s], i) => {
      for (let attempt = 0; attempt < 40; attempt++) {
        const ang = (i / near.length) * Math.PI * 2 + 0.6 + rand() * 0.8;
        const dist = 6 + i * 1.5 + rand() * 4;
        d.copy(spawnDir).multiplyScalar(planet.radius)
          .addScaledVector(t1, Math.cos(ang) * dist)
          .addScaledVector(t2, Math.sin(ang) * dist)
          .normalize();
        const r = planet.surfaceRadius(d.x, d.y, d.z, _n);
        if (r - planet.radius < 1.5 || _n.dot(d) < 0.75) continue;
        if (add(type, d.clone(), r, s)) break;
      }
    });

    for (let i = 0; i < 70000 * areaK; i++) {
      randomDirection(rand, d);
      const r = planet.surfaceRadius(d.x, d.y, d.z, _n);
      const h = r - planet.radius;
      if (h < 1.5) continue;
      if (_v.copy(d).multiplyScalar(planet.radius).distanceTo(spawnPos) < 4) continue;
      const slope = _n.dot(d);

      if (h > 60 && rand() < 0.03) {
        add('crystal', d.clone(), r, 0.9 + rand() * 0.4);
        continue;
      }
      if ((h > 14 || slope < 0.8) && h < 50 && rand() < 0.02) {
        add('iron', d.clone(), r, 0.9 + rand() * 0.35);
        continue;
      }
      if (h < 28 && slope > 0.75 && rand() < 0.012) {
        add('copper', d.clone(), r, 0.85 + rand() * 0.35);
        continue;
      }
      const rockChance = 0.02 + smoothstep(15, 40, h) * 0.05 + (slope < 0.8 ? 0.03 : 0);
      if (h < 55 && rand() < rockChance) add('stone', d.clone(), r, 0.4 + rand() ** 2 * 2.2);
    }
  }

  _buildMeshes(seed) {
    const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85 }); // doku yok
    this.kinds = {};
    for (const type of Object.keys(NODE_TYPES)) {
      const nodes = this.nodes.filter((n) => n.type === type);
      if (!nodes.length) continue;
      // Düz kaya açık, maden damarlarının kayası bir ton koyu (madenler uzaktan seçilsin)
      const baseGeo = rockGeoStyle(seed + type.length * 31, 1, 0.7, 1);
      if (type !== 'stone') { // maden damarının kayası bir ton koyu (uzaktan seçilsin)
        const c = baseGeo.attributes.color.array;
        for (let k = 0; k < c.length; k++) c[k] *= 0.9;
      }
      const base = new THREE.InstancedMesh(baseGeo, rockMat, nodes.length);
      let ore = null;
      if (NODE_TYPES[type].ore) {
        const oreGeo = oreGeometry(type, seed + 77 + type.length);
        ore = new THREE.InstancedMesh(oreGeo, oreMaterial(type), nodes.length);
      }
      const kind = { base, ore };
      this.kinds[type] = kind;
      nodes.forEach((node, i) => {
        node.index = i;
        this._writeMatrix(node);
        this._writeColor(node);
      });
      for (const mesh of [base, ore]) {
        if (!mesh) continue;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        this.scene.add(mesh);
      }
    }
  }

  _writeMatrix(node) {
    const kind = this.kinds[node.type];
    if (!node.alive) {
      _m.copy(HIDDEN);
    } else {
      _p.copy(node.pos);
      _s.copy(node.scale);
      if (node.shake > 0) {
        const k = node.shake / 0.3;
        const w = Math.sin(node.shake * 70) * 0.07 * k;
        _s.multiplyScalar(1 + w);
        _p.addScaledVector(node.dir, -Math.abs(w) * 0.6);
      }
      _m.compose(_p, node.quat, _s);
    }
    kind.base.setMatrixAt(node.index, _m);
    kind.base.instanceMatrix.needsUpdate = true;
    if (kind.ore) {
      kind.ore.setMatrixAt(node.index, _m);
      kind.ore.instanceMatrix.needsUpdate = true;
    }
  }

  _writeColor(node) {
    const kind = this.kinds[node.type];
    const glow = node.highlighted ? 1.45 : 1;
    _col.setScalar(node.tint * glow);
    kind.base.setColorAt(node.index, _col);
    kind.base.instanceColor.needsUpdate = true;
    if (kind.ore) {
      _col.setScalar(node.highlighted ? 1.5 : 1);
      kind.ore.setColorAt(node.index, _col);
      kind.ore.instanceColor.needsUpdate = true;
    }
  }

  // ---------- Efektler: kırıntılar ve ganimet ----------

  _buildEffects() {
    const CHIPS = 160;
    this.chipMesh = new THREE.InstancedMesh(
      new THREE.TetrahedronGeometry(0.09, 0),
      new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.8 }),
      CHIPS,
    );
    this.chipMesh.castShadow = true;
    this.chipMesh.frustumCulled = false;
    this.chips = [];
    for (let i = 0; i < CHIPS; i++) {
      this.chips.push({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, max: 1, rot: 0 });
      this.chipMesh.setMatrixAt(i, HIDDEN);
      this.chipMesh.setColorAt(i, _col.set(0xffffff));
    }
    this._chipCursor = 0;
    this._chipsActive = 0;
    this.scene.add(this.chipMesh);

    this.dropGeo = new THREE.OctahedronGeometry(0.16, 0);
    this.dropMats = {};
    for (const [key, res] of Object.entries(RESOURCES)) {
      // Yere düşen parçalar: cevherin düz rengi (doku yok)
      const flatCol = { copper: STYLE.copper, iron: 0x4a4f58, crystal: STYLE.crystal, stone: STYLE.rock }[key];
      this.dropMats[key] = new THREE.MeshStandardMaterial({
        color: flatCol !== undefined ? flatCol : res.color,
        flatShading: true,
        roughness: 0.5,
        emissive: key === 'crystal' ? 0x1aa8d8 : 0x000000,
        emissiveIntensity: 0.8,
      });
    }
  }

  _spawnChips(count, origin, up, hex) {
    const rand = this._rand;
    for (let i = 0; i < count; i++) {
      const c = this.chips[this._chipCursor];
      this.chipMesh.setColorAt(this._chipCursor, _col.set(rand() < 0.6 ? hex : 0x8a857c));
      this._chipCursor = (this._chipCursor + 1) % this.chips.length;
      c.pos.copy(origin);
      randomDirection(rand, c.vel);
      c.vel.multiplyScalar(2 + rand() * 3).addScaledVector(up, 2.5 + rand() * 3);
      c.max = c.life = 0.6 + rand() * 0.6;
      c.rot = rand() * 6;
    }
    this.chipMesh.instanceColor.needsUpdate = true;
  }

  _spawnDrop(key, origin, up) {
    const rand = this._rand;
    const mesh = new THREE.Mesh(this.dropGeo, this.dropMats[key]);
    mesh.castShadow = true;
    this.scene.add(mesh);
    const vel = new THREE.Vector3();
    randomDirection(rand, vel);
    vel.addScaledVector(up, -vel.dot(up)).multiplyScalar(2.5).addScaledVector(up, 4 + rand() * 2.5);
    this.drops.push({ key, mesh, pos: origin.clone(), vel, age: -rand() * 0.15 });
  }

  _updateChips(dt) {
    let any = false;
    for (let i = 0; i < this.chips.length; i++) {
      const c = this.chips[i];
      if (c.life <= 0) continue;
      c.life -= dt;
      if (c.life <= 0) {
        this.chipMesh.setMatrixAt(i, HIDDEN);
        any = true;
        continue;
      }
      _v.copy(c.pos).normalize();
      c.vel.addScaledVector(_v, -GRAVITY * dt);
      c.pos.addScaledVector(c.vel, dt);
      const ground = this.planet.surfaceRadius(_v.x, _v.y, _v.z) + 0.05;
      if (c.pos.length() < ground) {
        c.pos.copy(_v).multiplyScalar(ground);
        c.vel.multiplyScalar(0.3);
      }
      c.rot += dt * 8;
      const k = Math.min(1, c.life / (c.max * 0.4));
      _s.setScalar(k);
      _m.makeRotationY(c.rot).scale(_s).setPosition(c.pos);
      this.chipMesh.setMatrixAt(i, _m);
      any = true;
    }
    if (any) this.chipMesh.instanceMatrix.needsUpdate = true;
  }

  _updateDrops(dt, player) {
    const target = _chest.copy(player.position).addScaledVector(player.up, 1.0);
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;
      const up = _v.copy(d.pos).normalize();
      if (d.age < 0.85) {
        // Önce etrafa saçılır, zıplar
        d.vel.addScaledVector(up, -GRAVITY * dt);
        d.pos.addScaledVector(d.vel, dt);
        const ground = this.planet.surfaceRadius(up.x, up.y, up.z) + 0.16;
        if (d.pos.length() < ground) {
          d.pos.copy(up).multiplyScalar(ground);
          const vr = d.vel.dot(up);
          if (vr < 0) d.vel.addScaledVector(up, -vr * 1.4);
          d.vel.multiplyScalar(0.55);
        }
      } else {
        // Sonra oyuncuya doğru uçar
        _to.subVectors(target, d.pos);
        const dist = _to.length();
        const speed = 3 + (d.age - 0.85) * 30;
        if (dist < 0.45) {
          this.scene.remove(d.mesh);
          this.drops.splice(i, 1);
          this.inventory.add(d.key, 1);
          sfx.pickup();
          continue;
        }
        d.pos.addScaledVector(_to, Math.min(dist, speed * dt) / dist);
      }
      d.mesh.position.copy(d.pos);
      d.mesh.rotation.x += dt * 2.5;
      d.mesh.rotation.y += dt * 4;
    }
  }

  // ---------- Hedefleme ve vuruş ----------

  /** Nişangahın baktığı (yoksa karakterin önündeki) erişilebilir maden. */
  findTarget(player) {
    const up = player.up;
    const chest = _chest.copy(player.position).addScaledVector(up, 1.0);
    const origin = this.camera.position;
    this.camera.getWorldDirection(_fwd);
    _facing.set(0, 0, -1).applyQuaternion(player.model.quaternion);

    let aimed = null, aimedT = Infinity;
    let front = null, frontDist = Infinity;
    for (const node of this.nodes) {
      if (!node.alive) continue;
      const dSq = node.center.distanceToSquared(chest);
      if (dSq > 64) continue;
      const surfDist = Math.sqrt(dSq) - node.radius;
      if (surfDist > REACH) continue;

      _to.subVectors(node.center, origin);
      const t = _to.dot(_fwd);
      if (t > 0) {
        const perpSq = _to.lengthSq() - t * t;
        const r = node.radius * 1.15;
        if (perpSq < r * r && t < aimedT) {
          aimed = node;
          aimedT = t;
        }
      }

      _to.subVectors(node.center, chest);
      _to.addScaledVector(up, -_to.dot(up));
      const len = _to.length();
      if (len > 0.01 && _to.dot(_facing) / len > 0.5 && surfDist < frontDist) {
        front = node;
        frontDist = surfDist;
      }
    }
    return aimed || front;
  }

  /** Kazma yere değdiği an çağrılır. Bir şeye vurduysa true döner. */
  strike(player) {
    const node = this.findTarget(player);
    if (!node) return false;
    const type = NODE_TYPES[node.type];
    const up = node.dir;

    _to.subVectors(player.position, node.center);
    _to.addScaledVector(up, -_to.dot(up)).normalize();
    _p.copy(node.center).addScaledVector(_to, node.radius * 0.8).addScaledVector(up, 0.2);

    node.hp -= 1;
    node.shake = 0.3;
    this.shaking.add(node);
    this._spawnChips(7, _p, up, type.chip);

    if (node.hp > 0) {
      sfx.hit(type.metallic);
      return true;
    }

    // Kırıldı
    sfx.shatter();
    node.alive = false;
    node.shake = 0;
    node.highlighted = false;
    this.shaking.delete(node);
    node.respawnAt = this.time + RESPAWN_TIME;
    if (node.obstacle) node.obstacle.disabled = true;
    this._writeMatrix(node);
    this._writeColor(node);
    this._spawnChips(30, node.center, up, type.chip);

    const rand = this._rand;
    for (const [key, min, max] of type.loot) {
      let n = min + Math.floor(rand() * (max - min + 1));
      if (node.type === 'stone') n += Math.floor(node.size); // büyük kaya = daha çok taş
      for (let i = 0; i < n; i++) this._spawnDrop(key, node.center, up);
    }
    if (this.target === node) this.target = null;
    return true;
  }

  update(dt, player) {
    this.time += dt;

    // Hedef vurgusu (yalnızca elde kazma varken)
    const target = this.enabled ? this.findTarget(player) : null;
    if (target !== this.target) {
      if (this.target && this.target.alive) {
        this.target.highlighted = false;
        this._writeColor(this.target);
      }
      if (target) {
        target.highlighted = true;
        this._writeColor(target);
      }
      this.target = target;
    }

    for (const node of this.shaking) {
      node.shake = Math.max(0, node.shake - dt);
      this._writeMatrix(node);
      if (node.shake === 0) this.shaking.delete(node);
    }

    // Kırılan madenler zamanla yeniden çıkar (oyuncu yakında değilse)
    this._respawnTimer += dt;
    if (this._respawnTimer > 1) {
      this._respawnTimer = 0;
      for (const node of this.nodes) {
        if (node.alive || this.time < node.respawnAt) continue;
        if (node.pos.distanceTo(player.position) < 15) continue;
        node.alive = true;
        node.hp = node.maxHp;
        if (node.obstacle) node.obstacle.disabled = false;
        this._writeMatrix(node);
        this._writeColor(node);
      }
    }

    this._updateChips(dt);
    this._updateDrops(dt, player);
  }

  describe(node) {
    return { name: NODE_TYPES[node.type].name, hp: node.hp, maxHp: node.maxHp };
  }
}
