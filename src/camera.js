import * as THREE from 'three';

// Karakterin arkasından bakan üçüncü şahıs kamera.
// Fare ile döndürülür, tekerlek ile yakınlaştırılır, zeminin altına girmez.

const _pivot = new THREE.Vector3();
const _offset = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _look = new THREE.Vector3();
const _target = new THREE.Vector3();
const SHOULDER_OFFSET = 0.75; // omuzdan yana kayma (m)

export class ThirdPersonCamera {
  constructor(camera, planet) {
    this.camera = camera;
    this.planet = planet;
    this.yaw = 0;
    this.pitch = 0.32;
    this.distance = 6;
    this.targetDistance = 6;
    this.sensitivity = 0.0022;
    // Omuz kamerası: 1 = sağ omuz, -1 = sol omuz (ESC menüsünden seçilir, kaydedilir)
    this.shoulder = localStorage.getItem('sp-shoulder') === 'left' ? -1 : 1;
    this.side = this.shoulder;
  }

  setShoulder(side) {
    this.shoulder = side === 'left' ? -1 : 1;
    localStorage.setItem('sp-shoulder', side);
  }

  update(dt, mouse, player) {
    this.yaw -= mouse.dx * this.sensitivity;
    this.pitch += mouse.dy * this.sensitivity;
    this.pitch = Math.min(Math.max(this.pitch, -1.25), 1.35); // eksi: aşağıdan yukarı (gökyüzüne) bakış
    this.targetDistance = Math.min(Math.max(this.targetDistance + mouse.wheel * 0.8, 2.5), 16);
    this.distance += (this.targetDistance - this.distance) * (1 - Math.exp(-10 * dt));

    const up = player.up;
    _pivot.copy(player.position).addScaledVector(up, player.eyeHeight);

    // Bakış noktasını omuz tarafına kaydır (kameranın sağ yönü boyunca)
    this.side += (this.shoulder - this.side) * (1 - Math.exp(-8 * dt));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).applyQuaternion(player.frame);
    _pivot.addScaledVector(_right, this.side * SHOULDER_OFFSET * (0.6 + 0.4 * Math.min(this.distance / 6, 1.5)));

    const cp = Math.cos(this.pitch);
    _offset
      .set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp)
      .multiplyScalar(this.distance)
      .applyQuaternion(player.frame);

    const cam = this.camera;
    // Bakış yönü her zaman fareyle seçilen yön; kamera zemine değerse yalnızca konumu değişir
    _look.copy(_offset).negate().normalize();
    const floorAt = (pos) => {
      _dir.copy(pos).normalize();
      const f = player.extraFloor ? player.extraFloor(pos) : -Infinity; // ör. ay üssü platformu
      return Math.max(this.planet.surfaceRadius(_dir.x, _dir.y, _dir.z), this.planet.seaLevel + 0.2, f) + 0.4;
    };
    // Zemine giriyorsa önce karaktere yaklaş (en fazla %25'e), yetmezse zeminin üstüne kaldır
    // Zemine değmeyen en uzak noktayı kesintisiz bul (ikiye bölme), sonra yumuşat: yaklaşma hemen, uzaklaşma yavaşça
    const under = (s) => _target.copy(_pivot).addScaledVector(_offset, s).length() < floorAt(_target);
    let k = 1;
    if (under(1)) {
      let lo = 0.25, hi = 1;
      for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; if (under(m)) hi = m; else lo = m; }
      k = lo;
    }
    this.fit = this.fit === undefined || k < this.fit ? k : this.fit + (k - this.fit) * (1 - Math.exp(-6 * dt));
    cam.position.copy(_pivot).addScaledVector(_offset, this.fit);
    const ground = floorAt(cam.position);
    if (cam.position.length() < ground) cam.position.copy(_dir).multiplyScalar(ground);

    cam.up.copy(up);
    cam.lookAt(_target.copy(cam.position).add(_look));
  }
}
