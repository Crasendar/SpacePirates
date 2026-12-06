# SpacePirates — Prototip

Tarayıcıda çalışan, low poly tarzında 3B uçuş ve uzay oyunu. Küçük bir gezegende havalimanından uçaklarla, roketle ve Gezgin uzay gemisiyle kalkılır. Yörüngedeki **Ares Uydusu**'na kenetlenilir, **Ay**'a gidilip **Selene Üssü**'ne inilir.

Three.js r170 ile yazıldı; kurulum gerektirmez.

## Çalıştırma

`start.bat` dosyasına çift tıkla. Tarayıcıda `http://localhost:8000` açılır.
(Python gerekir. `index.html` dosyasını doğrudan açmak çalışmaz; tarayıcılar modülleri `file://` üzerinden yüklemez.)

## Oyunda neler var

- **Gezegen** (yarıçap 1000 m): ormanlar, okyanus, gün-gece döngüsü, havalimanı (iki pist, üç hangar, kule, roket rampası, helikopter pisti). Pist ve hangar ışıkları gece yanar.
- **Araçlar:** Kartal (pervaneli uçak), jetler (füzeli), Osprey (helikopter ⇄ uçak), roket ve Gezgin (uzay gemisi). Hangar bilgisayarından çağrılır.
- **Yörünge:** dairesel yörünge kuralı. Gezegende 400 km/sa altı alçalır, 400–900 kararlı, 900 ve üstü yörüngeden çıkar. Ay'da 300 / 700 km/sa.
- **Ares Uydusu:** 2250 m'de yörüngede. Elle mıknatıslı kenetlenme, içinde yürüme, gezegene ateş eden yörünge topu.
- **Ay ve Selene Üssü:** kubbeler, sera, ışınlanma platformu. Hava kilidinden çıkıp düşük çekimde Ay yüzeyinde yürünür.
- **Işınlanma:** ESC → Işınlan → Havalimanı / Ares Uydusu / Selene Üssü.
- Karakter astronot giysili; jetpack giyilebilir.

## Kontroller

**Yürürken**

| Tuş | İşlev |
| --- | --- |
| W A S D | Yürü |
| Shift | Koş |
| Boşluk | Zıpla |
| Ctrl | Eğil / kalk |
| E | Araca bin / in, kapı ve bilgisayar kullan |
| TAB | Envanter |
| M | Harita (Ay'dayken Ay haritası) |
| Fare / tekerlek | Kamerayı döndür / yakınlaş |
| Esc | Menü (ayarlar, ışınlanma) |

**Uçaklar**

| Tuş | İşlev |
| --- | --- |
| W / S | Gaz (basılı tut) / fren ve hava freni |
| A / D | Dümen |
| ↑ / ↓ | Burun |
| ← / → | Yatış |
| G | Tekerlekler |
| X | Motoru kes |
| Shift | Füze (jetler) |
| C (basılı) | Arkaya bak |
| H | Tuş ipuçlarını gizle |

**Gezgin (uzay gemisi)**

| Tuş | İşlev |
| --- | --- |
| W (atmosferde) / Z (uzayda) | Ana motor |
| W/S/A/D (uzayda) | İleri-geri, sola-sağa kayma |
| Boşluk / Shift | Yukarı (alt iticiler) / aşağı (üst iticiler) |
| Q / E | Dönüş |
| R | Dönüşü durdur |
| Y | Hedef seç (Ares Uydusu / Ay) |
| J | Hedefle yörünge düzlemini eşle |
| V | Yörünge görünümü |
| K | Uydudan ayrıl |
| T (basılı) | Zamanı hızlandır |

Ayrıntılar oyun içindeki tuş ipuçlarında.

## Kod yapısı (özet)

| Dosya | Görev |
| --- | --- |
| `src/main.js` | Başlatma, ana döngü, HUD, menüler, ışınlanma, kenetlenme akışı |
| `src/orbit.js` | Yörünge kuralı ve gök cismi sabitleri |
| `src/planet.js`, `src/runway.js`, `src/airfield.js` | Gezegen, pistler, havalimanı yapıları ve ışıkları |
| `src/spaceship.js`, `src/airplane.js`, `src/jets.js`, `src/osprey.js`, `src/rocket.js` | Araçlar |
| `src/station.js`, `src/station-interior.js`, `src/docking.js`, `src/orbital-cannon.js` | Ares Uydusu |
| `src/moon.js`, `src/moonbase.js` | Ay ve Selene Üssü |
| `src/player.js`, `src/character-skin.js`, `src/camera.js` | Karakter ve kamera |
| `src/sky.js`, `src/postfx.js`, `src/bend.js` | Gökyüzü, ışık, son işlem, görsel kavis |

Ayrıntılı dosya haritası ve mekanikler: `docs/DEVIR_NOTU.md`. Görsel stil: `docs/STYLE_GUIDE.md`.

Hata ayıklama: tarayıcı konsolunda `game` nesnesi var.
