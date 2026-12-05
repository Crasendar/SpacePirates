import * as THREE from 'three';
import { orbitStep } from './orbit.js';
import { PORT_Z } from './station.js';

// Kenetlenme: istasyonun kapısına yanaşma yardımları ve manyetik yakalama.
// Bağıl hareket istasyonla birlikte dönen çerçevede ölçülür (yörüngede iki aracın hız vektörlerinin yönü
// konum farkı yüzünden zaten farklıdır; asıl önemli olan bu dönen çerçevedeki kayma hızıdır).
// Kapı çerçevesi: istasyonun yerel eksenleri; kapı −Z ucunda, dışa bakan yön −Z.

export const DOCK_ZONE = 600;   // m: yanaşma göstergesi ve mıknatıs denetimi bu uzaklıkta açılır
const CAPTURE_R = 2.2;          // m: burun ucu kapı merkezine bu kadar yakınsa yakalanır
const CAPTURE_V = 1.2;          // m/s: en çok bu hızla (bağıl)
const CAPTURE_ANG = 20;         // derece: burun kapı eksenine en çok bu kadar açılı
const PULL_T = 1.4;             // s: mıknatısın aracı yerine çekme süresi
const PROX_R = 150;             // m: bu yakınlıkta istasyona göre hareket sadeleşir (aşağıya bak)

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _e = new THREE.Vector3(), _f = new THREE.Vector3(), _w = new THREE.Vector3();

/** Aracın merkezinden burun ucuna uzaklık (modelin köşelerinden bir kez ölçülür) */
function noseLength(v) {
  if (v._noseLen != null) return v._noseLen;
  v.model.position.copy(v.position); v.model.quaternion.copy(v.quat);
  v.model.updateMatrixWorld(true);
  const fwd = _a.set(0, 0, -1).applyQuaternion(v.quat), p = _b;
  let best = 1;
  v.model.traverse((o) => {
    if (!o.isMesh || !o.visible || !o.geometry.attributes.position) return;
    const pos = o.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 400));
    for (let i = 0; i < pos.count; i += step) {
      p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).sub(v.position);
      best = Math.max(best, p.dot(fwd));
    }
  });
  v._noseLen = Math.min(best, 12);
  return v._noseLen;
}

export class Docking {
  constructor(station) {
    this.st = station;
    this.state = null;      // null | { veh, phase: 'pull'|'docked', t, fromP, fromQ }
    this.info = null;       // son ölçüm (gösterge için)
    this.prox = null;       // yakın bölge: önceki adımdaki istasyona göre durum
  }

  get docked() { return !!this.state && this.state.phase === 'docked'; }
  get busy() { return !!this.state; }

  /** İstasyonun dönen çerçevesinde bağıl hız */
  relVel(pos, vel, out) {
    const st = this.st;
    _c.copy(st.n).multiplyScalar(st.omega);                 // açısal hız vektörü
    _d.copy(pos).sub(st.position);
    return out.copy(vel).sub(st.velocity).sub(_c.cross(_d)); // v − vS − ω × (p − pS)
  }

  /** Kapıya göre durum: burun ucunun kapı çerçevesindeki konumu ve hızı, açı */
  measure(v) {
    const st = this.st;
    _qi.copy(st.model.quaternion).invert();
    const nose = noseLength(v);
    const fwd = _a.set(0, 0, -1).applyQuaternion(v.quat);
    const tip = _b.copy(v.position).addScaledVector(fwd, nose);
    const local = tip.sub(st.position).applyQuaternion(_qi);       // istasyon yerel uzayında
    const rel = this.relVel(v.position, v.velocity, new THREE.Vector3()).applyQuaternion(_qi);
    const fLocal = fwd.clone().applyQuaternion(_qi);                 // burnun yerel yönü (+Z = istasyona doğru)
    const ang = Math.acos(Math.max(-1, Math.min(1, fLocal.z))) * 57.2958;
    // Yanal bilgi pilotun gözünden (aracın kendi sağ/üst eksenleri): kapı ne tarafta, araç yana ne hızla kayıyor
    const rightL = new THREE.Vector3(1, 0, 0).applyQuaternion(v.quat).applyQuaternion(_qi);
    const upL = new THREE.Vector3(0, 1, 0).applyQuaternion(v.quat).applyQuaternion(_qi);
    const toPort = new THREE.Vector3(0, 0, PORT_Z).sub(local);
    const info = {
      dist: Math.hypot(local.x, local.y, local.z - PORT_Z),
      ahead: PORT_Z - local.z,                    // kapının önünde ne kadar (+ önünde)
      x: toPort.dot(rightL), y: toPort.dot(upL),  // kapı aracın sağında (+) / üstünde (+)
      vx: rel.dot(rightL), vy: rel.dot(upL),      // araç sağa (+) / yukarı (+) kayıyor
      close: rel.z,                               // + kapıya yaklaşıyor
      speed: rel.length(), ang, nose,
      center: v.position.distanceTo(st.position),
    };
    this.info = info;
    return info;
  }

  /** Kenetli pozdaki araç konumu ve yönelimi (dünya) */
  dockedPose(v, outP, outQ) {
    const st = this.st, nose = noseLength(v);
    const sq = st.model.quaternion;
    outP.set(0, 0, PORT_Z - nose).applyQuaternion(sq).add(st.position);
    // Araç: burun (−Z yerel) istasyona doğru (+Z istasyon), üstü istasyonun üstü
    _m.makeBasis(_a.set(-1, 0, 0), _b.set(0, 1, 0), _c.set(0, 0, -1));
    outQ.setFromRotationMatrix(_m).premultiply(sq);
    return outQ;
  }

  /**
   * Her fizik adımında araç güncellemesinden sonra çağrılır.
   * Döner: 'capture' | 'docked' | null (olay)
   */
  step(dt, v) {
    const st = this.st;
    if (this.state) {
      const S = this.state;
      if (S.veh !== v) { this.state = null; return null; }
      v.autoThrottle = 0; v.dockLock = true;
      if (v.space) { v.space.lock = null; v.space.spin.set(0, 0, 0); }
      const P = _d, Q = _q;
      this.dockedPose(v, P, Q);
      if (S.phase === 'pull') {
        S.t += dt;
        const k = Math.min(1, S.t / PULL_T), e = k * k * (3 - 2 * k);
        // Çekiş başlangıcı istasyonla birlikte taşınır (istasyon hızla ilerliyor)
        const from = S.fromLocal.clone().applyQuaternion(st.model.quaternion).add(st.position);
        const fromQ = S.fromQLocal.clone().premultiply(st.model.quaternion);
        v.position.lerpVectors(from, P, e);
        v.quat.slerpQuaternions(fromQ, Q, e);
        if (k >= 1) S.phase = 'docked';
      } else {
        v.position.copy(P); v.quat.copy(Q);
      }
      // istasyonla aynı hareket: v = vS + ω × (p − pS)
      v.velocity.copy(st.velocity).add(_c.copy(st.n).multiplyScalar(st.omega).cross(_b.copy(v.position).sub(st.position)));
      v.model.position.copy(v.position); v.model.quaternion.copy(v.quat);
      return S.phase === 'docked' && S.t >= PULL_T && !S.announced ? (S.announced = true, 'docked') : null;
    }
    this._proximity(dt, v);
    const info = this.measure(v);
    if (info.center > DOCK_ZONE) return null;
    // Manyetik yakalama
    if (this.noCapture && info.dist > 5) this.noCapture = false; // ayrıldıktan sonra kapıdan uzaklaşınca yeniden açılır
    if (!this.noCapture && info.dist < CAPTURE_R && info.speed < CAPTURE_V && info.ang < CAPTURE_ANG && info.ahead > -1) {
      _qi.copy(st.model.quaternion).invert();
      this.state = {
        veh: v, phase: 'pull', t: 0,
        fromLocal: v.position.clone().sub(st.position).applyQuaternion(_qi),
        fromQLocal: v.quat.clone().premultiply(_qi),
      };
      if (v.space) v.space.lock = null;
      this.prox = null;
      return 'capture';
    }
    return null;
  }

  /**
   * Yakın bölge (PROX_R): istasyon her yörünge turunda bir kez kendi çevresinde döner ve iki araç arasında
   * yörünge etkileri (Coriolis, gelgit) bağıl yolu büker. Elle yanaşmayı mümkün kılmak için burada:
   *  - araç istasyonla birlikte döner (bırakılan burun kapıya bakmaya devam eder),
   *  - istasyona göre hareket düz çizgidir: yalnızca iticiler bağıl hızı değiştirir.
   * Araç güncellemesinden sonra çağrılır; itki = hız değişimi − yerçekimi payı.
   */
  _proximity(dt, v) {
    const st = this.st, P = this.prox;
    if (v.position.distanceTo(st.position) > PROX_R || dt <= 0) { this.prox = null; return; }
    const sq = st.model.quaternion;
    _qi.copy(sq).invert();
    _c.copy(st.n).multiplyScalar(st.omega);                              // ω
    if (P && P.veh === v) {
      // itiklerin kazandırdığı hız (dünya): Δv − g·dt
      // itkisiz doğal hareket (yörünge kuralı) ile gerçek hız farkı = itiklerin kazandırdığı hız
      const nv = P.vW.clone(); orbitStep(P.pW.clone(), nv, dt);
      const dvT = _e.copy(v.velocity).sub(nv);
      P.vL.add(dvT.applyQuaternion(_qi));
      P.pL.addScaledVector(P.vL, dt);
      v.position.copy(P.pL).applyQuaternion(sq).add(st.position);
      _f.copy(v.position).sub(st.position);
      v.velocity.copy(P.vL).applyQuaternion(sq).add(st.velocity).add(_w.copy(_c).cross(_f));
      v.quat.premultiply(_q.setFromAxisAngle(st.n, st.omega * dt)).normalize(); // istasyonla birlikte dön
    } else {
      this.prox = { veh: v, pL: new THREE.Vector3(), vL: new THREE.Vector3(), pW: new THREE.Vector3(), vW: new THREE.Vector3() };
      this.prox.pL.copy(v.position).sub(st.position).applyQuaternion(_qi);
      this.prox.vL.copy(this.relVel(v.position, v.velocity, _e)).applyQuaternion(_qi);
    }
    this.prox.pW.copy(v.position); this.prox.vW.copy(v.velocity);
    v.model.position.copy(v.position); v.model.quaternion.copy(v.quat);
  }

  /** Ayrıl: araç kapıdan geri itilir */
  undock() {
    if (!this.docked) return false;
    const v = this.state.veh, st = this.st;
    this.state = null; this.prox = null;
    this.noCapture = true;
    v.velocity.addScaledVector(_a.set(0, 0, -1).applyQuaternion(st.model.quaternion), 0.6);
    v.autoThrottle = null; v.dockLock = false;
    return true;
  }

  release() { if (this.state) { this.state.veh.autoThrottle = null; this.state.veh.dockLock = false; this.state = null; } }
}
