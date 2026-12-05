// Bilgisayar (doğma noktasının yanında): sahip olunan araçları listeler; seçilen araç hangarda, pistlerden birinde,
// helikopter pistinde ya da fırlatma rampasında belirir. Bir yere çağrılan araç orada duran başka aracın yerini alır.
// "Sıfırla": hangarların dışında kalan (boş) tüm araçları dünyadan kaldırır.
import { JETS } from './jets.js';

export const FLEET = [
  { id: 'kartal', name: 'Kartal', desc: 'Tek motorlu, kuyruk tekerlekli pervaneli uçak', owned: true,
    spots: [['hangar', 'Hangarda çıkar'], ['runway', '1. pistten kalkış'], ['runway2', '2. pistten kalkış']] },
  { id: 'osprey', name: 'V-22 Osprey', desc: 'Dönebilir motorlu: helikopter gibi kalkar, uçak gibi uçar', owned: true,
    spots: [['heli', 'Helikopter pistinde çıkar'], ['runway', 'Pistten kalkış yapsın']] },
  { id: 'ship', name: 'Gezgin (uzay gemisi)', desc: 'Dikey kalkar, atmosferden çıkıp yörüngeye girer', owned: true,
    spots: [['heli', 'Helikopter pistinde çıkar'], ['runway', 'Pistin başında çıkar']] },
  { id: 'rocket', name: 'Ufuk-1 (dikey roket)', desc: 'Rampadan dikey kalkar, eğilerek atmosferden çıkıp yörüngeye oturur', owned: true,
    spots: [['pad', 'Fırlatma rampasında hazırla']] },
  ...JETS.map((j) => ({ id: j.id, name: j.name, desc: j.desc, owned: true,
    spots: [['hangar', 'Hangarda çıkar'], ['runway', '1. pistten kalkış'], ['runway2', '2. pistten kalkış']] })),
];

export class HangarMenu {
  /** onSpawn(id, where): where = 'hangar' | 'runway' | 'heli' */
  constructor(onSpawn, onReset) {
    this.el = document.getElementById('hangar-screen');
    this.list = document.getElementById('hangar-list');
    this.onSpawn = onSpawn;
    this.list.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-id]');
      if (btn) this.onSpawn(btn.dataset.id, btn.dataset.where);
      else if (e.target.closest('button[data-reset]') && onReset) onReset();
    });
  }

  open() {
    this.list.innerHTML = FLEET.map((p) => `
      <div class="hangar-card${p.owned ? '' : ' locked'}">
        <div class="hangar-info"><div class="hangar-name">${p.name}</div><div class="hangar-desc">${p.desc}</div></div>
        <div class="hangar-actions">${p.owned
          ? p.spots.map(([w, label]) => `<button data-id="${p.id}" data-where="${w}">${label}</button>`).join('')
          : '<span class="hangar-lock">Sahip değilsin</span>'}</div>
      </div>`).join('') + `
      <div class="hangar-card">
        <div class="hangar-info"><div class="hangar-name">Sıfırla</div><div class="hangar-desc">Hangarların dışındaki tüm araçları kaldırır</div></div>
        <div class="hangar-actions"><button data-reset="1">Sıfırla</button></div>
      </div>`;
    this.el.classList.remove('hidden');
  }

  close() {
    this.el.classList.add('hidden');
  }
}
