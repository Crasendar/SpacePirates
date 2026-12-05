# SPACE PIRATES — Birleşik Görsel Stil Kılavuzu (araç tasarım dilinden türetildi)

Durum: **ONAYLANDI (2026-12-03), sürüm 1.68'de oyuna uygulandı.** Prototip: `prototype.html`. Bu kılavuz `ART_DIRECTION.md`'deki Valheim referansının yerini alır.

Temel ilke: çevre, araçlarla aynı oyun için tasarlanmış gibi görünmeli. Çevre, araçlardan daha gerçekçi ya da
daha ayrıntılı olmamalı. Kaynak model: **Gezgin** (spaceship.js), destekleyen: **Kartal** (airplane.js).

## 1. Araç analizi (mevcut modeller)

| Özellik | Gezgin / Kartal'da gözlenen |
|---|---|
| Yapım | Basit ilkel parçaların birleşimi: 6–10 kenarlı tüpler, kalınlığı olan düz plakalar (kanat, kuyruk), kutular. Parçalar kitbash gibi üst üste oturur. |
| Kenar sayısı | Düşük ama "kaba" değil: silindirler 6–10 kenar, küre/kubbe 8×6. Yuvarlak yerler hâlâ yuvarlak okunur. |
| Gölgeleme | `flatShading`: her yüzey tek düz ton, yüzeyler ışıkla ayrışır. Pürüzsüz gölgeleme yok. |
| Doku | **Yok.** Renk köşe rengi (vertex color) ya da tek renkli malzeme. Gürültü, kir, fotoğraf dokusu yok. |
| Malzeme | Mat-saten: roughness 0.55–0.7, metalness 0.15 (gövde); koyu parçalar 0.3–0.4 metalik; cam roughness 0.15. |
| Renk düzeni | Geniş nötr alanlar (krem 0xe9e3d3 / 0xd4cdbb) + küçük doygun vurgu (turuncu 0xdf6a2e, yaklaşık %10) + işlevsel koyu parçalar (arduvaz 0x3b3f46: ağızlar, ayaklar, motorlar) + tek "özel" renk (cam turkuaz 0x5fa8c8). |
| Ayrıntı | Ayrıntı **ayrı küçük parçalarla** verilir (panel şeritleri, ağızlar, ayak tabanları), yüzey dokusuyla değil. |
| Oranlar | Tıknaz, hafif abartılı (kalın gövde, iri ayak tabanları, büyük kokpit): uzaktan okunan güçlü silüet. |

## 2. Çevreye uygulanan kurallar

1. **Geometri:** düşük kenarlı ilkel şekillerden türet (6–8 kenarlı koni/prizma, 0–1 alt bölmeli ikosahedron). Köşeleri
   hafifçe kaydırarak "el yapımı" his ver, ama yüzeyler büyük ve okunur kalsın. Voxel/blok yok, aşırı yuvarlak yok.
2. **Gölgeleme:** her şey `flatShading`. Arazi dahil: yüzeyler düz, sırtlar ve yamaçlar ışıkla ayrışır.
3. **Doku yok:** renk köşe renkleriyle. Yüzeyler arası çok küçük ton farkı (±%4) serbest; gürültü dokusu yasak.
4. **Malzeme:** tek ortak doğa malzemesi — roughness 0.8, metalness 0 (araçlardan biraz daha mat, ama aynı aile).
   Maden kristalleri araç camı gibi: roughness 0.2–0.3, hafif metalik.
5. **Renk düzeni (araçla aynı oran):** geniş, hafif desatüre nötr alan (yeşil-adaçayı çimen, kum, arduvaz kaya)
   + küçük vurgular. Vurgular araç paletinden gelir: **turuncu** (bakır cevheri, bazı çiçekler/sonbahar yaprağı),
   **turkuaz** (kristal cevher, su), **koyu arduvaz** (kaya gölgesi, gövdeler).
6. **Ayrıntı ayrı parçayla:** kayada üst yüzde açık renk "taç", cevherde kayadan çıkan kristal prizmalar, ağaçta katman
   halkaları. Doku ile ayrıntı yok.
7. **Oranlar:** tıknaz ve okunur: kalın ağaç gövdeleri, iri kristaller, kayalarda geniş düz yüzler.
8. **Kaynak araçla eşit ayrıntı:** bir çevre nesnesi en çok Gezgin'in bir parçası (ör. ayak) kadar ayrıntılı olur.

## 3. Palet

| Rol | Renk |
|---|---|
| Çimen (açık / koyu) | 0x8fae6a / 0x6f9152 |
| Kum, patika | 0xd9c9a3 |
| Toprak | 0xa98a64 |
| Kaya (açık / ana / koyu) | 0xa3a39c / 0x7d7f80 / 0x55585c |
| Ağaç gövdesi | 0x5b4636 |
| Yaprak (çam / yuvarlak / sonbahar) | 0x56784a / 0x7d9c55 / 0xdf8a3e |
| Cevher: bakır | 0xdf6a2e (araç vurgusu) |
| Cevher: kristal | 0x5fa8c8 (araç camı) |
| Cevher: demir | 0x3b3f46 (araç koyusu) + 0xc9b9a0 benekler |

## 4. Değişmeyenler (önceki kılavuzdan)
Post-processing: motion blur, chromatic aberration, film grain, aşırı dithering, pixelation **kapalı**. Yumuşak gölgeler,
kontrollü sis, okunur ışık. Çalışan mekanikler değişmez; önce prototip, onaydan sonra oyuna.
