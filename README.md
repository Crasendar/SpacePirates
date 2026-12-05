# SpacePirates — Prototip

Tarayıcıda çalışan, low poly tarzında 3B maden kazma / gezegenler arası yolculuk oyunu.
Şu anki aşama: küre şeklinde bir gezegen ve üzerinde dolaşan bir karakter.

## Çalıştırma

`start.bat` dosyasına çift tıkla. Tarayıcıda `http://localhost:8000` açılır.
(Python gerekir. `index.html` dosyasını doğrudan açmak çalışmaz; tarayıcılar modülleri `file://` üzerinden yüklemez.)

## Kontroller

| Tuş | İşlev |
| --- | --- |
| W A S D / ok tuşları | Yürü |
| Shift | Koş |
| Boşluk | Zıpla (basılı tutunca sürekli) |
| Ctrl | Eğil / kalk (aç-kapa) |
| Sol tık (basılı tut) | Eldekini kullan: kazma = maden, kürek = toprak kaz, toprak = yere koy |
| TAB | Envanter (aç / kapat); eşyalar sürükle bırak ile taşınır |
| 1 – 5 | Hızlı erişim çubuğundan seç |
| M | Harita |
| E | Uçağa bin / in (inmek için uçak yerde durmalı) |
| W / S | Uçak: gaz artır / azalt |
| A / D | Uçak: dümen, sola / sağa dön (yerde direksiyon) |
| ↑ / ↓ | Uçak: burun aşağı / yukarı (↓ burnu kaldırır) |
| ← / → | Uçak: sola / sağa yatış |
| Boşluk | Uçak: fren (yerde) |
| G | Uçak: tekerlekleri aç / kapat (kapalıyken inmek kaza) |
| Fare (uçarken) | Etrafa bak; 2,5 sn dokunmazsan kamera arkaya döner |
| Fare | Kamerayı döndür (önce ekrana tıkla) |
| Tekerlek | Yakınlaş / uzaklaş |
| T (basılı) | Zamanı hızlandır |
| Esc | Menü (kamera: sağ / sol omuz, ses seviyesi) |

## Kod yapısı

| Dosya | Görev |
| --- | --- |
| `src/main.js` | Başlatma, oyun döngüsü, HUD |
| `src/planet.js` | Gezegen geometrisi, biyom renkleri, okyanus, yüzey yüksekliği sorgusu, engeller |
| `src/vegetation.js` | Çam / yapraklı ağaç, çalı yerleşimi (InstancedMesh) |
| `src/mining.js` | Kazılabilir madenler (kaya, bakır, demir, kristal), hedefleme, vuruş, kırıntı ve ganimet efektleri, yeniden doğma |
| `src/inventory.js` | Kaynak tanımları ve envanter |
| `src/ui.js` | Envanter paneli, hedef bilgisi, "+3 Bakır" bildirimleri |
| `src/audio.js` | WebAudio ile üretilen ses efektleri |
| `src/geo-utils.js` | Ortak geometri yardımcıları (kaya şekli vb.) |
| `src/sky.js` | Gökyüzü, güneş, gün/gece döngüsü, yıldızlar, bulutlar |
| `src/player.js` | Karakter modeli, animasyon, küresel yerçekimi ile hareket |
| `src/camera.js` | Üçüncü şahıs kamera |
| `src/input.js` | Klavye / fare |
| `src/noise.js` | Tohumlu simplex gürültü |

Gezegenin şekli `main.js` içindeki `SEED` değerinden üretilir; değiştirirsen bambaşka bir dünya çıkar.

## Madenler

| Maden | Nerede | Vuruş | Verdiği |
| --- | --- | --- | --- |
| Kaya | Her yerde, dağlarda sık | boyuta göre 2+ | Taş |
| Bakır Damarı | Çayır ve ormanlar | 4 | Bakır, Taş |
| Demir Damarı | Yamaçlar ve dağlar | 6 | Demir, Taş |
| Kristal Kümesi | Yüksek zirveler (gece parlar) | 8 | Kristal |

100 m'nin üstündeki zirveler karlıdır; yükseklik 100 m'yi geçince kar yağar (yürürken ve uçarken).

Kırılan madenler 4 dakika sonra (oyuncu uzaktayken) yeniden çıkar. Sayılar `src/mining.js` başındaki `NODE_TYPES` tablosundan ayarlanır.

Hata ayıklama: tarayıcı konsolunda `game` nesnesi var, ör. `game.inventory.counts`.
