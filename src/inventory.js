// Eşyalar ve oyuncunun envanteri.
// slots[0..24]: ana envanter (5x5), slots[25..29]: hızlı erişim çubuğu (1x5), slots[30..33]: giyim
// (kask, göğüslük, pantolon, ayakkabı; her biri yalnızca kendi türünden eşya alır). Kutu başına en fazla STACK adet.

export const RESOURCES = {
  // Giyilebilir: equip = hangi giyim kutusuna konabilir
  jetpack: { name: 'Jetpack', color: 0x9aa3ab, equip: 'chest', stack: 1,
    icon: '<svg viewBox="0 0 64 64"><rect x="14" y="12" width="15" height="34" rx="7" fill="#aab2ba"/><rect x="35" y="12" width="15" height="34" rx="7" fill="#aab2ba"/><rect x="14" y="16" width="36" height="6" fill="#df6a2e"/><rect x="27" y="18" width="10" height="24" fill="#4a5058"/><path d="M16 46 L27 46 L25 54 L18 54 Z M37 46 L48 46 L46 54 L39 54 Z" fill="#3b3f46"/><path d="M19 55 L24 55 L21.5 62 Z M40 55 L45 55 L42.5 62 Z" fill="#ffb05a"/></svg>' },
};

/** Bir kutuya en fazla kaç adet sığar. */
export const stackOf = (key) => RESOURCES[key].stack || STACK;

export const MAIN_SLOTS = 25;
export const HOTBAR_SLOTS = 5;
export const HOTBAR_START = MAIN_SLOTS;
export const SLOT_COUNT = MAIN_SLOTS + HOTBAR_SLOTS;
export const STACK = 50;
// Giyim kutuları (yukarıdan aşağı)
export const EQUIP = [
  { type: 'head', name: 'Kask' },
  { type: 'chest', name: 'Göğüslük' },
  { type: 'legs', name: 'Pantolon' },
  { type: 'feet', name: 'Ayakkabı' },
];
export const EQUIP_START = SLOT_COUNT;
export const EQUIP_INDEX = Object.fromEntries(EQUIP.map((e, i) => [e.type, EQUIP_START + i]));

/** Bu eşya bu kutuya konabilir mi (giyim kutusu yalnızca kendi türünü alır) */
export function canPlace(index, key) {
  if (!key) return true;
  if (index < EQUIP_START) return true;
  return RESOURCES[key].equip === EQUIP[index - EQUIP_START].type;
}

export class Inventory {
  constructor() {
    /** Her eleman null ya da { key, count } */
    this.slots = Array.from({ length: SLOT_COUNT + EQUIP.length }, () => null);
    this.onChange = null; // (key, eklenenMiktar) => void
    this.selected = 0;    // hızlı erişimde seçili kutu (0..4)
  }

  /** Hızlı erişimde seçili kutudaki eşya (yoksa null). */
  get selectedItem() {
    return this.slots[HOTBAR_START + this.selected];
  }

  /** Eşyayı bir kutudan diğerine taşır: aynı türse birleştirir, değilse yer değiştirir. */
  move(from, to) {
    const a = this.slots[from], b = this.slots[to];
    if (from === to || !a) return false;
    if (!canPlace(to, a.key) || (b && !canPlace(from, b.key))) return false; // giyim kutusu kuralı
    if (b && b.key === a.key && b.count < stackOf(a.key)) {
      const n = Math.min(a.count, stackOf(a.key) - b.count);
      b.count += n;
      a.count -= n;
      if (a.count === 0) this.slots[from] = null;
    } else {
      this.slots[from] = b;
      this.slots[to] = a;
    }
    return true;
  }

  /** Giyim kutusundaki eşya (type: 'head' | 'chest' | 'legs' | 'feet') */
  worn(type) {
    const s = this.slots[EQUIP_INDEX[type]];
    return s ? s.key : null;
  }

  /**
   * Önce aynı türden yarım kutuları doldurur; sonra boş kutulara koyar: önce hızlı erişim
   * (soldan sağa), o da doluysa ana envanter. Eklenen miktarı döndürür.
   */
  add(key, amount = 1) {
    let left = amount;
    for (const slot of this.slots) {
      if (left === 0) break;
      if (slot && slot.key === key && slot.count < stackOf(key)) {
        const n = Math.min(left, stackOf(key) - slot.count);
        slot.count += n;
        left -= n;
      }
    }
    const order = [];
    for (let i = HOTBAR_START; i < SLOT_COUNT; i++) order.push(i);
    for (let i = 0; i < HOTBAR_START; i++) order.push(i);
    for (const i of order) {
      if (left === 0) break;
      if (this.slots[i]) continue;
      const n = Math.min(left, stackOf(key));
      this.slots[i] = { key, count: n };
      left -= n;
    }
    const added = amount - left;
    if (added > 0 && this.onChange) this.onChange(key, added);
    return added; // envanter doluysa amount'tan az olabilir
  }

  /** Belirli bir kutuya doğrudan eşya koyar (ör. başlangıç aletleri). */
  put(index, key, count = 1) {
    this.slots[index] = { key, count };
  }

  /** Bir kutudan n adet eksiltir (kutu boşalırsa null olur). */
  removeFromSlot(index, n = 1) {
    const slot = this.slots[index];
    if (!slot) return 0;
    const taken = Math.min(n, slot.count);
    slot.count -= taken;
    if (slot.count === 0) this.slots[index] = null;
    if (taken > 0 && this.onChange) this.onChange(slot.key, -taken);
    return taken;
  }

  get(key) {
    let n = 0;
    for (const slot of this.slots) if (slot && slot.key === key) n += slot.count;
    return n;
  }

  /** Hata ayıklama için: { stone: 12, copper: 3, ... } */
  get counts() {
    return Object.fromEntries(Object.keys(RESOURCES).map((k) => [k, this.get(k)]));
  }
}
