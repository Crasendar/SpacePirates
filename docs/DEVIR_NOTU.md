# SpacePirates — Devir Notu (sürüm 2.20)

Yeni bir sohbette bu dosyayı okuyarak kaldığımız yerden devam et. Oyun Three.js r170 ile tarayıcıda çalışır, kurulum gerektirmez (`index.html` + `src/`).

Son güncelleme: 2026-12-06. Proje Cursor içindeki Claude Code'dan Claude masaüstüne taşınıyor. Kök klasördeki `CLAUDE.md` kısa kuralları içerir ve otomatik okunur; ayrıntıların hepsi bu dosyada.

## Çalışma kuralları
- Kullanıcıyla her zaman **Türkçe** konuş.
- Her güncellemede ESC menüsündeki **"sürüm X.Y"** değerini artır (`index.html`, `Prototip — sürüm …`). Şu an **2.20**, sıradaki **2.21**.
- Değişiklikten sonra oyunu tarayıcıda test et (gerekirse ekran görüntüsü al); çalışan mekanikleri bozma.
- Sanat yönü: `docs/STYLE_GUIDE.md`. Low poly, düz gölge (flatShading), **doku yok**. Renkler: krem `0xe9e3d3`, turuncu `0xdf6a2e`, arduvaz `0x3b3f46`, turkuaz `0x5fa8c8`.
- "Uçak" denince Gezgin (uzay gemisi) de dahildir.
- Var olan bir oyunun kopyasını yapma; özgün tasarım.
- Kod yorumları ve oyun içi metinler Türkçe.
- **Yedek (git, 2.17'den beri):** her sürüm sonunda `git add -A && git commit -m "Sürüm X.Y: …"` ve `git tag vX.Y`. Uzak depo: GitHub `Crasendar/SpacePirates` (dal `main`); işe başlamadan `git pull`, kullanıcı isteyince `git push origin main --tags`. Eski sürüme bakmak: `git log --oneline`, geri dönmek için kullanıcıya sor.

## Dosya haritası (önemliler)
| Dosya | Ne yapar |
|---|---|
| `src/main.js` | Her şeyin bağlandığı ana döngü: araçlar, kamera, HUD, menüler, ışınlanma, hedef seçimi, kenetlenme akışı |
| `src/orbit.js` | Yörünge kuralı (`orbitStep`), cisim sabitleri (`HOME_BODY`, `MOON_BODY`), yörünge çizgisi, `SpaceState` |
| `src/spaceship.js` | Gezgin (uzay gemisi): uzayda Z ana motor, W/S/A/D kayma, Q/E dönüş, Boşluk/Shift dikey |
| `src/rocket.js`, `src/airplane.js` | Roket ve jetler (uzayda da `orbitStep` kullanır) |
| `src/station.js` | **Ares Uydusu**: 2250 m'de dairesel yörünge, hız 550 km/sa (sabit), altında yörünge topu |
| `src/station-interior.js` | Uydunun iç mekânı + `StationWalk` (genel içeride yürüme; `setPlace` ile yer değiştirir) |
| `src/docking.js` | Mıknatıslı elle kenetlenme (otomatik kenetlenme YOK; K yalnızca ayrılır) |
| `src/orbital-cannon.js` | Yörünge topu: uydudaki bilgisayarda E → dürbün, fare nişan, sol tık ateş, krater |
| `src/moon.js` | Ay (yarıçap 220 m, `MOON_POS` sabit) |
| `src/moonbase.js` | **Selene Üssü**: ayın gezegene bakan yüzünde; kubbeler, sera, dış yapılar, ışınlanma platformu |
| `src/map.js` | M haritası; `WorldMap(planet)` gezegen, `WorldMap(moon, {moon:true})` ay haritası |
| `src/inventory*.js`, `src/player.js` | Envanter (Tab), hızlı erişim çubuğu, karakter; jetpack giyilebilir |
| `src/airfield.js`, `src/runway.js`, `src/yards.js` | Havalimanı: hangarlar, kule, rampa, pist zemini ve boyaları, gece ışıkları (`setNight`) |
| `src/missiles.js`, `src/explosion.js` | Jet füzeleri ve patlamalar |
| `src/bend.js` | Görsel kavis (alçakta dünya daha düz çizilir) |
| `src/sky.js`, `src/postfx.js` | Gökyüzü, gün-gece, güneş ve sis; bloom ve renk derecelendirmesi |
| `src/character-skin.js` | Karakterin görünümü: kemikli FBX iskeletine takılan **astronot giysisi** (`buildSuit`: kubbe kask, körüklü dirsek/diz, ay botları) ve sırttaki yaşam destek çantası (`buildLifePack`); jetpack çantanın arkasına (`PACK_DEPTH`) takılır |

## Dünya ölçüleri
- Gezegen yarıçapı 1000 m. Atmosfer 1500 m'de biter (1200–1500 arası sürtünme/ısınma efekti). Çekim alanı (SOI) 3400 m irtifaya kadar.
- Ay: yarıçap 220 m, gezegenden ~11 km uzakta, kendi çekim alanı 1900 m irtifa. Aya girince fizik ay merkezli çerçeveye geçer (`setFrame(true)`).

## Yörünge kuralı (kullanıcının tasarımı — eliptik yörünge YOK)
Uzayda (atmosfer üstü, çekim alanı içi) yörünge hep **dairesel**, hız irtifaya bağlı değil:
| Yatay hız (gezegen) | Sonuç |
|---|---|
| < 400 km/sa | Alçalır; hız gelince bulunduğu irtifada yeniden dairesel döner |
| 400 – 900 km/sa | Kararlı yörünge; gaz vermek irtifayı değiştirmez |
| ≥ 900 km/sa | Yörüngeden çıkar, o doğrultuda düz gider (hız 900'ün altına inene kadar) |
- İrtifayı değiştirmenin tek yolu **radyal itki**: burnu gezegenden dışarı çevirip itmek ya da Boşluk/Shift. İtki kesilince dikey hız ~0.6 sn'de söner.
- Ay için aynı kural: 300 / 700 km/sa (2.09). Ay'da 0–500 m normal uçuş, 500–1900 m yörünge (2.13; `MOON_BODY.top: 500`, `low: 475` → inerken kuralın bittiği irtifa, `ATMO_LOW`). Ay yüzey çekimi 6.5 m/s² (2.14'te 3.4'ten artırıldı). Yörüngede alçalma hızı cisme göre: `FALL_MIN + FALL_K × (FALL_V − hız)`, en çok `FALL_MAX` (gezegen 0 / 0.5 / sınırsız; Ay `fallMin 10`, `fallK 1.2`, `fallMax 40` m/s → 1900→475 m: 290 km/sa ~107 sn, 250 km/sa ~54 sn, 200 ve altı ~36 sn).
- Sabitler `orbit.js` başında: `FALL_V`, `ESC_V`, cisimlerde `fallKmh`, `escKmh`.
- J: hedefle yörünge düzlemini eşleyen otomatik pilot. Yalnızca düzlemi eşler, irtifa ve hız korunur.

## Uzay kontrolleri (Gezgin)
- Z ana motor; W/S ileri-geri kayma (1.5 m/s²); A/D yana kayma; Q/E dönüş; Boşluk/Shift yukarı-aşağı. Shift her yerde (uzay, atmosfer, Ay) üst iticileri sabit güçle (10 m/s²) çalıştırıp gemiyi gövdenin altı yönüne iter; yumuşak iniş YOK (kullanıcı isteği, 2.11).
- Y hedef seç (Ares Uydusu / Ay); J düzlem eşle; V yörünge görünümü; T zaman hızlandırma.
- Kenetlenme: hızı ve irtifayı uyduyla eşitle, kapıya yavaşça gir; mıknatıs yakalar. Kenetliyken E ile uyduya girilir; içeride hava kilidinde E ile gemiye dönülür; K ile ayrılınır. Kenetliyken iticiler kilitli.

## Işınlanma (ESC → Işınlan)
- **Havalimanı**: karakter havalimanı bilgisayarının yanına iner.
- **Ares Uydusu**: uydunun içinde, top bilgisayarının önüne.
- **Selene Üssü**: ay üssündeki platformun üstüne (ay çerçevesine geçer).
- Yalnızca karakter taşınır. Uzaydaki araç pilotsuz yörüngesinde kalır; atmosferde uçan araç pilotsuz düşer.
- Selene Üssü'nde platformun üstünde E → ışınlanma menüsü açılır.
- Gemisiz ışınlanınca uydudaki hava kilidi: kenetli gemi varsa ona binilir, yoksa uyarı verir.

## Selene Üssü yapısı (`moonbase.js`)
- Yerel eksen: +Y yukarı, zemin y = 0. Merkez kubbe (r 9) ortada ışınlanma platformu, konsollar, uyku kapsülleri, tanklar, gezegen hologramı, gezegene dönük teleskop.
- Doğu tüneli → sera kubbesi (r 6.5); güney tüneli → hava kilidi. Hava kilidinde E → ay yüzeyine çıkış; dışarıda kapının önünde E → içeri giriş.
- Dışarıda: iniş pisti, güneş panelleri, iletişim kulesi, dönen radar, rover, yakıt tankları, maden sondajı.
- Ay çekimi: içeride ve dışarıda zıplama ~2 m (havada ~1.9 sn).
- Dış zemin: altıgen platform, güneyden iniş pistine inen rampa, iniş pisti (`floorY` / `floorAt`, oyuncuda `player.extraFloor`).
- Araç çarpışması: üs yapıları ay engeli olarak eklenir ama **yükseklikli** (`o.top`) — ağaç gibi değil; pist engel değil, Gezgin pistte durabilir.
- Yürünebilir alan `inside()` / tavan `ceilAt()` ile tanımlı; engeller `blocks` listesinde (`[x0, x1, z0, z1, üst]`).

## Havalimanı ışıkları (2.15)
- `airfield.js` `buildRunwayLights`: iki pistin kenarlarında 10 m arayla beyaz, kalkış ucunda yeşil, bitiş ucunda kırmızı ışıklar (InstancedMesh, yalnızca görsel; çarpışma yok).
- Orta çizgi: 15 m arayla alçak gömme lambalar.
- Tüm pist lambaları `LAMP_OFFSET` (polygonOffset −8/−16) kullanır: beton zemin −4/−8 ile öne çekildiğinden uzaktan (Ares Uydusu dürbünü) apron üstündeki lambaları örtüyordu (2.17'de düzeltildi).
- Hangar lambaları (`lampMat`, avlu lambaları dahil), hangar içi PointLight'lar (2.16: hangar başına iki tane, güç `HANGAR_LIGHT` 25, menzil 10.5 m → duvar dışına sızmaz) ve avlu PointLight'ları da gece ışığı (`userData.base`).
- `airfield.setNight(k)`: `main.js`'te `sky.update`'ten sonra havalimanındaki güneş yüksekliğine göre (0.12 → −0.05 arası yumuşak geçiş) çağrılır; gündüz sönük.

## Görsel kavis (bend.js)
- Alçakta dünya daha düz çizilir (`bendScene`, `main.js` başında). Sonradan kurulan nesneler eğilmezse uzakta yanlış yerde görünür: 2.18'de füzeler, dumanları ve patlamalar `bendObjects` ile eğildi (füze yere değmeden/içine dalarak patlıyor gibi görünüyordu). Yeni görsel nesne eklerken `bendScene`'den sonra kuruluyorsa `bendObjects([...])` çağır.

## Performans optimizasyonları (2.19)
- **Parça eleme (chunk culling):** Gezegen arazisi 24 parçaya (`planet.terrainChunks`, ortak GPU tamponu + `setDrawRange`), ağaçlar (`vegetation.js`) ve bulutlar (`clouds.js`) 6 küp yüzüne bölündü; görünmeyen arka yüzler çizilmiyor. Gezegen arazisi `castShadow = false`, okyanus detayı 64 → 42.
- **Havaalanı rampa birleştirme:** `airfield.js` `buildLaunchPad` ~115+ ayrı mesh yerine `mergeGeometries` ile 4 çizim çağrısına indirildi.
- **PostFX ve Gölgeler:** `ESC → Ayarlar → Grafik` içine **Gölgeler (Kapalı / Düşük / Yüksek)** eklendi. `Düşük` profilde `EffectComposer` tamamen atlanır (doğrudan `renderer.render`), gölge ve çimen kapatılır; `Orta` profilde `BasicShadowMap` (1024) kullanılır.
- **Bağımsız grafik ayarları (2.20):** `Grafik profili` (Düşük / Orta / Yüksek) artık yalnızca alt ayarların ön tanımlarını (preset) uygular; **Çözünürlük** (`%75` / `%100` / `Yüksek`), **Efektler** (`Kapalı` / `Renk` / `Tam`), **Gölgeler**, **Çimen yoğunluğu** ve **Görüş mesafesi** her biri bağımsız değiştirilebilir. `Düşük` profilde çözünürlük `%100` (net görüntü) korunur.
- **CPU temizlikleri:** `grass.js` yoğunluk 0 iken erken çıkar ve hızlı/yüksek uçuşta yeniden üretilmez; `contact.js` gizli araçlarda `surfaceRadius` çağırmaz; `orbital-cannon.js` kapalıyken `updateMatrixWorld(true)` çağırmaz.

## Kaldırılanlar (geri getirme)
- Kazma, kürek, maden cevherleri, kazma/blok koyma, sağ üstteki kaynak paneli (1.93'te kaldırıldı). Dünyadaki kayalar manzara olarak duruyor (`mining.js` yalnızca taş kaya üretir).
- Eski eliptik yörünge, otomatik yakalama, otomatik kenetlenme.

## Henüz yapılmayanlar / olası sonraki adımlar
Kullanıcıya önerilen ama henüz seçilmeyenler:
- Ay'da rover: Selene Üssü önündeki araç sürülebilir olsun.
- Gezgin'e iniş farları (gece ve Ay'ın karanlık yüzü için).
- Yörünge topuna gezegende vurulacak hedefler.
- Hızlı erişim çubuğu boş (aletler kaldırıldı): fener, dürbün, fotoğraf modu ya da çubuğu kaldırmak.
- Bilinen açık konu: atmosferde Boşluk/Shift bırakılınca Gezgin irtifada asılı kalmıyor, düşüyor (eski irtifa tutma kodu devre dışı). Kullanıcıya soruldu, karar verilmedi.
- **Kargo görevleri önerme** (kullanıcı istemiyor).

## Test yöntemi (önceki oturumlarda kullanılan)
Eski test betikleri geçici klasördeydi, taşınmadı; gerektiğinde aşağıdaki yöntemle yeniden yaz.
1. `src` klasörünü geçici bir klasöre kopyala, `index.html`'e test betiği (`<script type="module" src="testNNN.js">`) ve hata yakalayıcı ekle.
2. Basit bir Python sunucusuyla yayınla; Chrome'u headless (`--headless=new --use-angle=swiftshader --enable-unsafe-swiftshader --virtual-time-budget=…`) `--dump-dom` ya da `--screenshot` ile çalıştır, konsol çıktısını `--enable-logging=stderr` ile oku.
3. Test betiğinde: `THREE.Clock.prototype.getDelta = () => 1/60`, `g.renderer.setAnimationLoop(null)`, kareleri `window.game.frame()` ile ilerlet; tuşlar `g.input.down` üzerine yazılarak ya da `KeyboardEvent` ile basılır.
4. `window.game` hata ayıklama nesnesi: `teleport`, `moonbase`, `station`, `dock`, `walk`, `cannon`, `ship`, `jets`, `missiles`, `explosions`, `airfield`, `runway`, `sky`, `planet`, `moon`, `setFrame`, `isMoon`, `boardPlane`, `getVeh` vb.
5. Ekran görüntüsü için: test betiğinde kamerayı `g.post.render`'ı sarmalayarak ayarla, sonra `g.renderer.setAnimationLoop(() => g.frame())` ile döngüyü yeniden başlat; `--screenshot` ile çek. Döngüyü durdurursan görüntü boş çıkar.
6. Tuzaklar: aracı park hâlinden doğrudan yörüngeye koyan testlerde `onGround` açık kalabilir (2.13'te uzayda otomatik kapatıldı). Dönüş matrislerini `makeBasis(fwd × up, up, −fwd)` ile kur (aynalı matris yanlış sonuç verir).

## Başka belgeler
- `docs/STYLE_GUIDE.md`: bu oyunun onaylı görsel stil kılavuzu.
- `docs/SANAT_STILI.md`: stili başka bir oyuna (Godot, ateşli silahlı) taşımak için yazılmış rehber. Kullanıcı dosyayı çalışma klasöründen kaldırdı (muhtemelen yeni projeye taşıdı); git geçmişinde duruyor: `git show 5f2fea5:docs/SANAT_STILI.md`.

## Ekran görüntüleri
`docs/` altında: `moonbase-out-2.02.png`, `moonbase-hub-2.02.png`, `moonbase-greenhouse-2.02.png`, `moon-map-2.05.png`, `astronaut-2.06.png`, `astronaut-jetpack-2.06.png`, `moon-surface-2.08.png`, `runway-night-2.15.png`, `runway-hangar-night-2.16.png`, `orbital-shell-2.00.png`, `orbital-cannon-1.91.png`, `station-interior-1.87.png`.
