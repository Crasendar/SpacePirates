import * as THREE from 'three';
import { makeClouds } from './clouds.js'; // bulut türleri (Cumulus, Cirrus, Cumulonimbus ...)
import { spaceFactor } from './orbit.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

// Gökyüzü dokuları (equirect HDR): assets/Sky — gündüz ve gece, güneş yüksekliğine göre karışır
const SKY_DAY = 'assets/Sky/PSX_Daysky_HDRI/DAYSKY.hdr';
const SKY_NIGHT = 'assets/Sky/PSX_Nightsky_HDRI/PSX_NIGHTSKY.hdr';
const USE_HDR_SKY = false; // kapalı: renk degradeli gökyüzü tercih edildi (açmak için true)
import { mulberry32, randomDirection, smoothstep } from './noise.js';

// Gökyüzü, güneş, gün/gece döngüsü, yıldızlar ve bulutlar.
// Güneş gezegenin etrafında döner; gökyüzü rengi oyuncunun bulunduğu yerdeki
// güneş yüksekliğine göre hesaplanır (gezegenin öbür yüzü gerçekten gecedir).

const DAY_LENGTH = 600; // saniye (gerçek zamanlı 10 dakika = 1 gün)
const SUN_TILT = 0.35;

const COLORS = {
  dayZenith: new THREE.Color(0x3f7cc4),
  dayHorizon: new THREE.Color(0xc3d3da), // hafif mavi: uzaklar derinlik kazansın
  duskZenith: new THREE.Color(0x46507a),
  duskHorizon: new THREE.Color(0xf08a4b),
  nightZenith: new THREE.Color(0x050914),
  nightHorizon: new THREE.Color(0x111b30),
  daySun: new THREE.Color(0xffdca0),
  duskSun: new THREE.Color(0xff9a5a),
  hemiDay: new THREE.Color(0xa9c8ff),
  hemiNight: new THREE.Color(0x4a5a99),
  groundDay: new THREE.Color(0x6a5a3a),
  groundNight: new THREE.Color(0x15161c),
};

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vDir = wp.xyz - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * wp;
    gl_Position.z = gl_Position.w;
  }
`;

const skyFragment = /* glsl */ `
  uniform vec3 uUp;
  uniform vec3 uSunDir;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSunColor;
  uniform sampler2D uDayTex, uNightTex;
  uniform float uHdr, uDay, uDusk, uSpace, uNightYaw;
  uniform vec3 uT1, uT2;
  varying vec3 vDir;
  const float PI = 3.14159265;
  vec2 eqUV(vec3 l, float yaw) {
    return vec2(atan(l.z, l.x) / (2.0 * PI) + 0.5 + yaw, asin(clamp(l.y, -1.0, 1.0)) / PI + 0.5);
  }
  void main() {
    vec3 d = normalize(vDir);
    float h = dot(d, uUp);
    vec3 col = mix(uHorizon, uZenith, smoothstep(-0.02, 0.55, h));
    if (uHdr > 0.0) {
      // Oyuncunun yerel çerçevesinde (uUp = yukarı) equirect örnekleme
      vec3 l = vec3(dot(d, uT1), h, dot(d, uT2));
      vec3 day = texture2D(uDayTex, eqUV(l, 0.0)).rgb;
      vec3 night = texture2D(uNightTex, eqUV(l, uNightYaw)).rgb * 0.45;
      vec3 hdr = mix(night, day, uDay);
      hdr = mix(hdr, hdr * uHorizon * 1.7, uDusk * 0.55); // gün doğumu/batımı tonu
      // Ufukta degradeye (ve sise) yumuşak geçiş; uzayda doku kaybolur
      float w = smoothstep(-0.03, 0.22, h) * (1.0 - uSpace) * uHdr;
      col = mix(col, hdr, w);
    }
    float s = max(dot(d, uSunDir), 0.0);
    col += uSunColor * (pow(s, 1200.0) * 6.0 + pow(s, 14.0) * 0.35);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const SPACE_ZENITH = new THREE.Color(0x01020a), SPACE_HORIZON = new THREE.Color(0x0a1830);

export class Sky {
  constructor(scene, planet) {
    this.planet = planet;
    this.sunAngle = 0;
    this.sunDir = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._tmp = new THREE.Vector3();

    this.uniforms = {
      uUp: { value: new THREE.Vector3(0, 1, 0) },
      uSunDir: { value: this.sunDir },
      uZenith: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uSunColor: { value: new THREE.Color() },
      uDayTex: { value: null }, uNightTex: { value: null },
      uHdr: { value: 0 }, uDay: { value: 1 }, uDusk: { value: 0 }, uSpace: { value: 0 }, uNightYaw: { value: 0 },
      uT1: { value: new THREE.Vector3(1, 0, 0) }, uT2: { value: new THREE.Vector3(0, 0, 1) },
    };
    // HDR gökyüzü dokuları: ikisi de yüklenince devreye girer (yüklenene kadar renk degradesi)
    const loader = new RGBELoader();
    let loaded = 0;
    const onTex = (key) => (tex) => {
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
      tex.wrapS = THREE.RepeatWrapping;
      this.uniforms[key].value = tex;
      if (++loaded === 2) this.uniforms.uHdr.value = 1;
    };
    if (USE_HDR_SKY) {
      loader.load(SKY_DAY, onTex('uDayTex'), undefined, (e) => console.warn('Gökyüzü dokusu yüklenemedi', e));
      loader.load(SKY_NIGHT, onTex('uNightTex'), undefined, (e) => console.warn('Gökyüzü dokusu yüklenemedi', e));
    }

    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(1000, 32, 16),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
      }),
    );
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    scene.add(this.dome);

    // Yıldızlar
    const rand = mulberry32(99);
    const starPos = new Float32Array(2500 * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < 2500; i++) {
      randomDirection(rand, v).multiplyScalar(1500);
      starPos.set([v.x, v.y, v.z], i * 3);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xffffff,
        size: 1.6,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        fog: false,
      }),
    );
    this.stars.renderOrder = -9;
    this.stars.frustumCulled = false;
    scene.add(this.stars);

    // Işıklar
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048); // okunur, keskin gölgeler
    const sc = this.sun.shadow.camera;
    sc.left = -32; sc.right = 32; sc.top = 32; sc.bottom = -32; // oyuncu çevresinde ~3 cm'lik gölge pikseli
    sc.near = 10; sc.far = 420;
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.03;
    scene.add(this.sun, this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xc4dcff, 0x5a4a30, 1);
    scene.add(this.hemi);
    // Dolgu ışığı: güneşin karşı tarafından gelen hafif, serin, gölgesiz ışık (gökyüzü/yer yansıması).
    // Arkadan aydınlanan nesneler (ör. güneşe karşı çamlar) siyaha dönmesin, okunabilsin.
    this.fill = new THREE.DirectionalLight(0xa8bcd6, 0);
    scene.add(this.fill, this.fill.target);

    this.fog = new THREE.FogExp2(0xc3d3da, 0.0026); // kontrollü atmosferik sis (renk her kare ufukla eşlenir)
    scene.fog = this.fog;

    this.clouds = makeClouds(planet.radius, 4242);
    scene.add(this.clouds);

    this._computeSun();
  }

  _computeSun() {
    this.sunDir.set(Math.cos(this.sunAngle), SUN_TILT, Math.sin(this.sunAngle)).normalize();
  }

  /** Verilen konumda (birim "yukarı" vektörü) yerel saati ayarlar. */
  setLocalHour(up, hour) {
    const lon = Math.atan2(up.z, up.x);
    this.sunAngle = lon + ((hour - 12) / 24) * Math.PI * 2;
    this._computeSun();
  }

  localHour(up) {
    const lon = Math.atan2(up.z, up.x);
    const h = 12 + ((this.sunAngle - lon) / (Math.PI * 2)) * 24;
    return ((h % 24) + 24) % 24;
  }

  update(dt, camera, playerPos) {
    this.sunAngle += (dt * Math.PI * 2) / DAY_LENGTH;
    this._computeSun();

    const up = this._up.copy(playerPos).normalize();
    const elev = up.dot(this.sunDir);
    const day = smoothstep(-0.12, 0.3, elev);
    const dusk = Math.max(0, 1 - Math.abs(elev - 0.03) / 0.22);

    const u = this.uniforms;
    u.uUp.value.copy(up);
    // Yerel yatay eksenler (HDR örneklemesi için)
    const upRef = Math.abs(up.y) < 0.99 ? this._tmp.set(0, 1, 0) : this._tmp.set(1, 0, 0);
    u.uT1.value.crossVectors(upRef, up).normalize();
    u.uT2.value.crossVectors(u.uT1.value, up).normalize();
    u.uDay.value = day; u.uDusk.value = dusk;
    u.uNightYaw.value = -this.sunAngle / (Math.PI * 2); // gece göğü zamanla yavaşça döner
    u.uZenith.value.lerpColors(COLORS.nightZenith, COLORS.dayZenith, day).lerp(COLORS.duskZenith, dusk * 0.4);
    u.uHorizon.value.lerpColors(COLORS.nightHorizon, COLORS.dayHorizon, day).lerp(COLORS.duskHorizon, dusk * 0.85);
    u.uSunColor.value.lerpColors(COLORS.duskSun, COLORS.daySun, smoothstep(0.0, 0.35, elev));
    // Uzay: atmosferden çıktıkça gök kararır, sis kalkar
    const space = spaceFactor(playerPos.length() - this.planet.radius);
    u.uSpace.value = space;
    if (space > 0) {
      u.uZenith.value.lerp(SPACE_ZENITH, space);
      u.uHorizon.value.lerp(SPACE_HORIZON, space);
    }
    this.fog.color.copy(u.uHorizon.value);
    // Yükseldikçe sis incelir (150 m'den 700 m'ye kalkar): yukarıdan dünya net görünsün
    const altFog = 1 - smoothstep(150, 700, playerPos.length() - this.planet.radius);
    this.fog.density = 0.0026 * (this.fogScale || 1) * (1 - space) * altFog; // uzayda sis yok: gezegen uzaktan da görünür // fogScale: görüş mesafesi ayarı

    this.sun.color.copy(u.uSunColor.value);
    this.sun.intensity = 4.2 * smoothstep(-0.03, 0.12, elev);
    if (space > 0) {
      // Uzayda güneş, gezegenin gölgesinde değilse her yönden tam parlar
      const proj = playerPos.dot(this.sunDir);
      const perp = this._tmp.copy(playerPos).addScaledVector(this.sunDir, -proj).length();
      const lit = proj > 0 ? 1 : smoothstep(this.planet.radius * 0.97, this.planet.radius * 1.05, perp);
      this.sun.intensity += (4.2 * lit - this.sun.intensity) * space;
      this.sun.color.lerp(COLORS.daySun, space * lit);
    }
    this.hemi.color.lerpColors(COLORS.hemiNight, COLORS.hemiDay, day);
    this.hemi.groundColor.lerpColors(COLORS.groundNight, COLORS.groundDay, day);
    this.hemi.intensity = (0.7 + 0.85 * day) * (1 - space * 0.6); // gölgedeki yüzler (ör. karakterin sırtı) kararmasın; uzayda yansıyan ışık az
    this.hemi.position.copy(up); // yarımküre ışığı her zaman oyuncunun "yukarısından"
    // Dolgu ışığı yönü: güneşin yatay ters yönü + biraz yukarı
    const sunFlat = this._tmp.copy(this.sunDir).addScaledVector(up, -this.sunDir.dot(up));
    if (sunFlat.lengthSq() < 1e-6) sunFlat.set(1, 0, 0).addScaledVector(up, -up.x);
    sunFlat.normalize();
    this.fill.position.copy(playerPos).addScaledVector(sunFlat, -60).addScaledVector(up, 40);
    this.fill.target.position.copy(playerPos);
    this.fill.target.updateMatrixWorld();
    this.fill.intensity = 0.9 * day; // gölgeler daha belirgin, hemi ışığından serin mavi alır

    // Gölge kamerası oyuncuyu takip eder
    this.sun.position.copy(playerPos).addScaledVector(this.sunDir, 200);
    this.sun.target.position.copy(playerPos);
    this.sun.target.updateMatrixWorld();
    const ref = Math.abs(this.sunDir.y) < 0.9 ? this._tmp.set(0, 1, 0) : this._tmp.set(1, 0, 0);
    this.sun.shadow.camera.up.crossVectors(this.sunDir, ref).normalize();

    this.dome.position.copy(camera.position);
    this.stars.position.copy(camera.position);
    // Yıldız küresi uzak düzleme yakın: gezegen her zaman önünde kalır (yüksekte gezegenin içinden görünmez)
    this.stars.scale.setScalar((camera.far * 0.95) / 1500);
    this.stars.rotation.y = -this.sunAngle;
    // HDR gece göğünde kendi yıldızları var: nokta yıldızlar yalnızca uzayda (ya da doku yoksa)
    this.stars.material.opacity = Math.max((1 - smoothstep(-0.2, 0.05, elev)) * (1 - u.uHdr.value), space);

    this.clouds.rotation.y += dt * 0.004;
    this.clouds.userData.update(dt); // yağmur çizgileri
  }
}
