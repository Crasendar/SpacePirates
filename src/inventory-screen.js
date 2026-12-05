import * as THREE from 'three';
import { RESOURCES, HOTBAR_START, HOTBAR_SLOTS, EQUIP, EQUIP_START, canPlace } from './inventory.js';

// TAB ile açılan envanter ekranı.
// Sol: giyim kutuları (kask, göğüslük, pantolon, ayakkabı) ve bize bakan karakter (kafası fare imlecini takip eder).
// Sağ: 5x5 eşya kutuları, altında 1x5 hızlı erişim. Eşyalar sürükle bırak ile taşınır.

const hex = (n) => '#' + n.toString(16).padStart(6, '0');

function makeSlot(keyLabel, placeholder) {
  const s = document.createElement('div');
  s.className = 'slot empty';
  s.innerHTML =
    (keyLabel ? `<span class="slot-key">${keyLabel}</span>` : '') +
    (placeholder ? `<span class="slot-ph">${placeholder}</span>` : '') +
    '<span class="slot-icon"></span><span class="slot-count"></span>';
  return s;
}

function renderSlot(el, slot) {
  const icon = el.querySelector('.slot-icon');
  const count = el.querySelector('.slot-count');
  if (!slot) {
    el.classList.add('empty');
    el.title = '';
    count.textContent = '';
    return;
  }
  const res = RESOURCES[slot.key];
  el.classList.remove('empty');
  el.title = res.name;
  icon.innerHTML = res.icon || '';
  icon.classList.toggle('tool', !!res.icon);
  icon.style.background = res.icon ? 'none' : hex(res.color);
  count.textContent = res.tool || res.equip ? '' : slot.count;
}

/** Oyun sırasında ekranın altında görünen hızlı erişim çubuğu (1-5 tuşlarıyla seçilir). */
export class Hotbar {
  constructor(inventory) {
    this.inventory = inventory;
    this.el = document.getElementById('hotbar');
    this.slotEls = [];
    for (let i = 0; i < HOTBAR_SLOTS; i++) {
      const s = makeSlot(i + 1);
      this.el.appendChild(s);
      this.slotEls.push(s);
    }
    this.refresh();
  }

  select(i) {
    this.inventory.selected = i;
    this.refresh();
  }

  refresh() {
    const inv = this.inventory;
    this.slotEls.forEach((el, i) => {
      renderSlot(el, inv.slots[HOTBAR_START + i]);
      el.classList.toggle('selected', i === inv.selected);
    });
  }

  show(visible) {
    this.el.classList.toggle('hidden', !visible);
  }
}
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));

export class InventoryScreen {
  constructor(inventory, characterParts) {
    this.inventory = inventory;
    this.el = document.getElementById('inv-screen');
    this.grid = document.getElementById('inv-grid');
    this.canvas = document.getElementById('inv-preview');
    this.isOpen = false;
    this.mouse = { x: innerWidth / 2, y: innerHeight / 2 };
    this.look = { yaw: 0, pitch: 0 };
    this.time = 0;

    addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
    });

    // Kutular: ilk 25'i 5x5 alana, sonraki 5'i hızlı erişim satırına, son 4'ü karakterin solundaki giyim sütununa
    const hotbarRow = document.getElementById('inv-hotbar');
    const equipCol = document.getElementById('inv-equip');
    this.slotEls = inventory.slots.map((_, i) => {
      const eq = i >= EQUIP_START ? EQUIP[i - EQUIP_START] : null;
      const s = makeSlot(i >= HOTBAR_START && !eq ? i - HOTBAR_START + 1 : null, eq && eq.name);
      if (eq) { s.classList.add('equip'); s.dataset.equip = eq.type; }
      (eq ? equipCol : i < HOTBAR_START ? this.grid : hotbarRow).appendChild(s);
      s.addEventListener('mousedown', (e) => {
        if (e.button === 0) this._startDrag(i, e);
      });
      return s;
    });
    this.onMove = null; // eşya taşındığında (oyun içi çubuğu güncellemek için)

    // Sürükle bırak
    this.drag = null;
    addEventListener('mousemove', (e) => this._moveGhost(e.clientX, e.clientY));
    addEventListener('mouseup', (e) => this._endDrag(e.clientX, e.clientY));

    this._setupPreview(characterParts);
  }

  _startDrag(i, e) {
    if (!this.inventory.slots[i]) return;
    e.preventDefault();
    const ghost = this.slotEls[i].cloneNode(true);
    ghost.classList.add('drag-ghost');
    document.body.appendChild(ghost);
    this.slotEls[i].classList.add('dragging');
    const key = this.inventory.slots[i].key;
    this.slotEls.forEach((el, j) => el.classList.toggle('no-drop', !canPlace(j, key)));
    this.drag = { from: i, ghost };
    this._moveGhost(e.clientX, e.clientY);
  }

  _moveGhost(x, y) {
    if (!this.drag) return;
    this.drag.ghost.style.left = `${x - 32}px`;
    this.drag.ghost.style.top = `${y - 32}px`;
  }

  _endDrag(x, y) {
    if (!this.drag) return;
    const { from, ghost } = this.drag;
    this.drag = null;
    ghost.remove();
    this.slotEls[from].classList.remove('dragging');
    this.slotEls.forEach((el) => el.classList.remove('no-drop'));
    const target = document.elementFromPoint(x, y)?.closest('.slot');
    const to = this.slotEls.indexOf(target);
    if (to >= 0 && to !== from && this.inventory.move(from, to)) {
      this.refresh();
      if (this.onMove) this.onMove();
    }
  }

  _setupPreview(parts) {
    this.parts = parts;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;

    this.scene = new THREE.Scene();
    parts.root.rotation.y = Math.PI; // bize baksın
    this.scene.add(parts.root);

    this.scene.add(new THREE.HemisphereLight(0xcfd8ff, 0x3a2e22, 1.2));
    const key = new THREE.DirectionalLight(0xffe2b4, 2.6);
    key.position.set(1.5, 2.5, 3);
    const rim = new THREE.DirectionalLight(0x9fc4ff, 1.6);
    rim.position.set(-2, 2, -2.5);
    this.scene.add(key, rim);

    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    this.camera.position.set(0, 1.15, 4.4);
    this.camera.lookAt(0, 1.0, 0);
    this._headPos = new THREE.Vector3();
  }

  _resizePreview() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w && h && (this._w !== w || this._h !== h)) {
      this._w = w;
      this._h = h;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
  }

  open() {
    this.isOpen = true;
    this.el.classList.remove('hidden');
    this.refresh();
  }

  close() {
    if (this.drag) this._endDrag(-1, -1);
    this.isOpen = false;
    this.el.classList.add('hidden');
  }

  refresh() {
    const inv = this.inventory;
    inv.slots.forEach((slot, i) => {
      renderSlot(this.slotEls[i], slot);
      this.slotEls[i].classList.toggle('selected', i === HOTBAR_START + inv.selected);
    });
  }

  update(dt) {
    if (!this.isOpen) return;
    this.time += dt;
    this._resizePreview();

    // Kafanın ekrandaki yerini bul, fareye göre bakış açısını hesapla
    const P = this.parts;
    P.head.getWorldPosition(this._headPos);
    this._headPos.y += 0.15;
    this._headPos.project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    const hx = rect.left + ((this._headPos.x + 1) / 2) * rect.width;
    const hy = rect.top + ((1 - this._headPos.y) / 2) * rect.height;
    const targetYaw = clamp((this.mouse.x - hx) / 350, -1, 1) * 0.85;
    const targetPitch = clamp(-(this.mouse.y - hy) / 300, -1, 1) * 0.45;
    this.look.yaw = damp(this.look.yaw, targetYaw, 10, dt);
    this.look.pitch = damp(this.look.pitch, targetPitch, 10, dt);

    P.head.rotation.y = this.look.yaw * 0.8;
    P.head.rotation.x = this.look.pitch;
    P.body.rotation.y = this.look.yaw * 0.2; // gövde de hafifçe döner
    P.body.position.y = Math.sin(this.time * 2) * 0.008; // nefes
    if (P.syncSkin) P.syncSkin();

    this.renderer.render(this.scene, this.camera);
  }
}
