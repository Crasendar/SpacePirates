# Sanat Stili Rehberi — "Sıcak Düz Yüzey" (Low Poly, Dokusuz)

Bu belge, SpacePirates prototipinde (Three.js) oturan görsel stili başka bir oyuna taşımak için yazıldı. Hedef oyun: **Godot 4**, uzay yolculuğu yok, **ateşli silahlar** var. Belge kendi başına okunabilir. Bir yapay zekâya ya da bir sanatçıya "bu stilde üret" demek için yeterli bilgiyi içerir.

Örnek görüntüler: bu dosyayla aynı klasördeki `style-game-1.68.png`, `style-character-1.69.png`, `moonbase-out-2.02.png`, `moonbase-hub-2.02.png`, `station-interior-1.87.png`, `runway-hangar-night-2.16.png`, `astronaut-2.06.png`. Yeni projeye bunları da kopyala; tarif ile görüntü birlikte en iyi sonucu verir.

---

## 1. Tek cümlede stil

**Az kenarlı, düz gölgeli (flat shaded), dokusuz; geniş krem ve nötr yüzeyler üstünde küçük turuncu vurgular; tıknaz, okunur silüetler; yumuşak güneş ışığı, hafif sis ve sıcak renk derecelendirmesi.**

"Oyuncak gibi ama ciddi" bir his. Sevimli değil, mühendislik ürünü gibi duran ama sade, temiz ve el yapımı görünen bir dünya.

## 2. Temel ilkeler (pazarlıksız)

1. **Doku yok.** Fotoğraf dokusu, gürültü, kir, çizik, normal map, PBR doku seti yok. Renk ya köşe rengidir (vertex color) ya da tek renkli malzemedir.
2. **Her şey düz gölgeli.** Her üçgen tek düz tonla görünür. Biçimi ışık anlatır: yüzeyler güneşe göre açık ya da koyu düşer. Pürüzsüz (smooth) gölgeleme yok.
3. **Ayrıntı = ayrı küçük parça.** Ayrıntı yüzeye boyanmaz, geometriyle eklenir: panel şeridi, cıvata halkası, kabza kaplaması, havalandırma ızgarası birer küçük kutu, prizma ya da halkadır.
4. **Az kenar, ama kaba değil.** Silindirler 6–10 kenar, küreler 8×6 bölüm, ikosahedron 0–1 alt bölme. Yuvarlak şeyler hâlâ yuvarlak okunmalı; bilinçli olarak çirkin veya köşeli "PS1" görünümü hedeflenmez.
5. **Tıknaz oranlar.** Gövdeler kalın, ayak tabanları iri, tutamaklar dolgun, kafalar ve kasklar biraz büyük. Uzaktan okunan güçlü silüet, ince ayrıntıdan önemlidir.
6. **Renk oranı kuralı:** yüzeyin yaklaşık %70'i geniş nötr alan, %20'si işlevsel koyu parçalar, en çok %10'u doygun vurgu.
7. **Eşit ayrıntı düzeyi.** Çevre, karakter ve silah aynı oyunun parçası gibi durmalı. Hiçbir nesne diğerlerinden belirgin biçimde daha gerçekçi ya da daha ayrıntılı olmamalı. Ölçü: bir çevre nesnesi, en çok karakterin bir parçası (ör. botu) kadar ayrıntılı olur.

## 3. Palet

### Ana palet (her şeyin temeli)

| Rol | Hex | Godot `Color` | Nerede |
|---|---|---|---|
| Krem (ana gövde) | `#e9e3d3` | `Color("e9e3d3")` | Bina dış yüzleri, araç ve silah gövdeleri, giysi |
| Krem gölge tonu | `#d4cdbb` | `Color("d4cdbb")` | Aynı nesnenin ikincil yüzleri, iç yüzler |
| Turuncu (vurgu) | `#df6a2e` | `Color("df6a2e")` | Şeritler, uyarı parçaları, kollar, tetik muhafazası, arma (%10'u geçme) |
| Arduvaz (işlevsel koyu) | `#3b3f46` | `Color("3b3f46")` | Namlu, mekanizma, ayaklar, motorlar, ızgaralar, direkler |
| Turkuaz (özel) | `#5fa8c8` | `Color("5fa8c8")` | Cam, vizör, ekran, nişangâh camı; tek "özel" renk |

### Doğa paleti (hafif desatüre)

| Rol | Hex |
|---|---|
| Çimen açık / koyu | `#8fae6a` / `#6f9152` |
| Kum, patika | `#d9c9a3` |
| Toprak | `#a98a64` |
| Kaya açık / ana / koyu | `#a3a39c` / `#7d7f80` / `#55585c` |
| Ağaç gövdesi | `#5b4636` |
| Yaprak (çam / yuvarlak / sonbahar) | `#56784a` / `#7d9c55` / `#df8a3e` |
| Asfalt | `#4a4d52` |
| Beton | `#b8b4aa` |
| Sarı yol çizgisi | `#c9a23a` |

### Işık ve gökyüzü renkleri

| Rol | Hex |
|---|---|
| Gündüz zenit / ufuk | `#3f7cc4` / `#c3d3da` |
| Alacakaranlık zenit / ufuk | `#46507a` / `#f08a4b` |
| Gece zenit / ufuk | `#050914` / `#111b30` |
| Güneş (gün / akşam) | `#ffdca0` / `#ff9a5a` |
| Gök ışığı (hemisphere) üst gün / gece | `#a9c8ff` / `#4a5a99` |
| Gök ışığı alt (yer yansıması) gün / gece | `#6a5a3a` / `#15161c` |
| Sis (gündüz) | `#c3d3da` (her an ufuk rengine eşitlenir) |
| Lamba ışığı (sıcak) | `#ffe6c4`, parlayan yüz `#fff1d6` |
| Uyarı / işaret ışığı | kırmızı `#ff4a3a`, yeşil `#5cff8a`, turkuaz ekran `#58c8dc` |

**Kural:** Yeni bir renk gerekiyorsa önce bu tablodan seç. Gerçekten yeni bir renk eklenecekse desatüre (gri karışımlı) olsun ve vurgu rengiyle (turuncu) yarışmasın.

## 4. Malzemeler

Tek bir küçük malzeme ailesi var. Parlak plastik ya da krom görünüm yok; her şey mat ya da saten.

| Malzeme | Roughness | Metalness | Not |
|---|---|---|---|
| Boyalı gövde (krem, turuncu) | 0.55–0.7 | 0.15 | Ana malzeme |
| Koyu mekanik (arduvaz) | 0.6–0.8 | 0.3–0.4 | Namlu, mekanizma, motor |
| Doğa (çimen, kaya, ağaç) | 0.8–0.9 | 0 | Biraz daha mat |
| Cam / vizör / nişangâh | 0.15–0.3 | 0.6 | Turkuaz, hafif kendinden ışıklı olabilir |
| Parlayan (lamba, ekran, LED) | — | — | Emissive; yalnızca küçük yüzeylerde, bloom ile parlar |

Godot 4 karşılığı: `StandardMaterial3D` kullan. Ayarlar:
- `albedo_color`: tablodaki renk. Köşe rengi kullanıyorsan `vertex_color_use_as_albedo = true`, albedo beyaz.
- `roughness` ve `metallic` tablodaki gibi.
- Doku slotlarının hepsi boş.
- Parlayanlar için `emission_enabled = true`, `emission_energy_multiplier` 1–3.

## 5. Düz gölgeleme (flat shading) nasıl yapılır

- **Blender'da modelliyorsan:** Nesneye *Shade Flat* uygula ya da tüm kenarları keskin işaretle (Edge Split). Dışa aktarımda normaller bölünmüş gelsin. Godot düz görünümü korur.
- **Godot'da kodla üretiyorsan** (`SurfaceTool`, `ArrayMesh`): her üçgene kendi köşelerini ver (köşe paylaşma) ve `generate_normals()` çağırma ya da üçgen normalini elle yaz.
- **Kısa yol (her mesh için):** Malzemeye küçük bir shader ekle:
  ```glsl
  shader_type spatial;
  uniform vec4 albedo : source_color = vec4(0.914, 0.89, 0.827, 1.0);
  uniform float roughness = 0.6;
  uniform float metallic = 0.15;
  void fragment() {
      NORMAL = normalize(cross(dFdx(VERTEX), dFdy(VERTEX))); // düz yüz normali
      ALBEDO = albedo.rgb * COLOR.rgb;                         // köşe rengiyle çarp
      ROUGHNESS = roughness;
      METALLIC = metallic;
  }
  ```

## 6. Biçim dili (modelleme kuralları)

- **Kitbash yapım:** Nesneler 3–15 basit ilkel parçanın üst üste oturmasıyla kurulur: altıgen veya sekizgen tüp, kalınlığı olan düz plaka, kutu, koni, yarım küre. Parçalar birbirinin içine hafifçe gömülebilir; dikiş gizlemeye gerek yok.
- **Pah ve kenar yumuşatma yok** (bevel yok). Kenarlar keskin. Yuvarlaklık kenar sayısıyla gelir.
- **El yapımı kayma:** Doğal nesnelerde (kaya, ağaç, arazi) köşeleri rastgele biraz kaydır. Yapay nesnelerde (bina, silah) düzgün geometri kullan.
- **Kubbeler ve kemerler:** 8–12 bölümlü. Dikkat çeken yapıların silüetinde yay ve kubbe kullanılır (hangar kemeri, ay üssü kubbesi).
- **Arazi:** büyük üçgenlerden oluşan, düz gölgeli yüzey. Yamaç ve sırtlar ışıkla ayrışır. Komşu yüzeyler arası çok küçük ton oynaması (±%4) serbest.
- **Ağaçlar:** kalın gövdeli; çamlar üst üste 3–4 koni katmanı, yapraklı ağaçlar 1–3 ikosahedron topak.
- **Kayalar:** geniş düz yüzlü; üst yüzde açık renk bir "taç" parçası.
- **Yazılar ve tabelalar:** tek istisna. Tabela yazısı küçük bir doku olabilir (ör. "HANGAR 01"). Sade, kalın, büyük harf, krem zemin üstünde koyu yazı.

## 7. Karakterler

- Tıknaz, hafif abartılı oranlar: iri kafa veya kask, kalın uzuvlar, büyük botlar ve eldivenler.
- Giysi parçalardan kurulur: göğüs plakası, omuz bantları, dirsek ve diz halkaları (koyu, körüklü), turuncu bilek manşetleri, kolda küçük bir arma.
- Yüz ayrıntısı yok ya da çok az: vizör veya basit, büyük şekiller. Gerçekçi yüz yok.
- Renk düzeni ana paletle aynı: krem giysi + arduvaz eklemler + turuncu bantlar + turkuaz vizör veya cam.
- Animasyon iskeleti gerçekçi olabilir; görünüm parçaları kemiklere takılır.

## 8. Ateşli silahlar (yeni oyun için uyarlama)

Silahlar araçlarla aynı tasarım dilini kullanır. Özgün tasarla; gerçek bir markanın veya modelin kopyası olmasın.

**Yapım:**
- Gövde (receiver): tek kalın kutu ya da altıgen prizma. Krem veya krem gölge tonu.
- Namlu: 6–8 kenarlı tüp, arduvaz. Uçta biraz daha kalın namlu ağzı halkası.
- Kabza ve dipçik: kalın, köşeli plakalar. Arduvaz ya da krem.
- Şarjör: kutu, arduvaz. Altında turuncu bir taban plakası olabilir.
- Nişangâh: küçük kutu üstünde turkuaz cam yüzey. Kırmızı nokta yerine küçük, parlayan turkuaz bir nokta.
- Vurgu: tek turuncu öge (tetik muhafazası, emniyet kolu ya da gövdede bir şerit). Silahın %10'undan azı.

**Oran:** Gerçek silahtan biraz kısa ve kalın; birinci şahıs görünümünde ekranın alt köşesinde güçlü, okunur bir silüet.

**Silah ailesi:** Her silah türüne bir silüet özelliği ver: tabanca kısa ve küt, tüfek uzun namlu ve belirgin dipçik, pompalı geniş namlu, keskin nişancı uzun nişangâh tüpü. Renk düzeni hepsinde aynı kalsın.

**Ayrıntı seviyesi (tüfek için):** 10–20 parça, toplam 300–1200 üçgen. Birinci şahıs modeli biraz daha ayrıntılı olabilir (en çok 2.000 üçgen), ama yine dokusuz ve düz gölgeli.

## 9. Efektler (dokusuz)

Tüm efektler düşük kenarlı geometriyle yapılır. Parçacık dokusu, sprite sheet ya da duman dokusu yok.

| Efekt | Nasıl |
|---|---|
| Namlu alevi | 2–3 katmanlı, toplamalı (additive) karışımlı, düşük kenarlı koni. İç katman açık krem `#fff4d6`, dış katman turuncu. 2–3 kare yanar. Yanında çok kısa ömürlü bir nokta ışık. |
| Mermi izi (tracer) | İnce, uzun, kendinden ışıklı bir kutu veya koni. Sıcak krem-turuncu. Bloom ile parlar. |
| İsabet | Yüzeyden fırlayan 4–8 küçük düz gölgeli parça (yüzeyin rengiyle), küçük bir toz topağı (gri ikosahedron, büyüyüp solar). Kurşun deliği dokusu yok; istenirse yüzeye oturan küçük koyu altıgen. |
| Patlama | Alev: farklı tonlarda (açık sarıdan koyu turuncuya) toplamalı ikosahedronlar. Duman: büyüyüp yükselen, saydamlığı azalan gri ikosahedronlar. Parçalar: düz gölgeli küçük kutular. Yere yayılan açık renk halka. Kısa süreli turuncu nokta ışık. |
| Duman izi | Arkada kalan, büyüyüp solan gri-krem ikosahedron parçaları. |
| Kovan | Küçük altıgen tüp, sarımsı pirinç `#c9a23a`, düz gölgeli. |

## 10. Işık ve atmosfer

- **Güneş:** tek yönlü ışık, sıcak ton, yumuşak gölgeler (PCF). Gölgeler okunur ama sert ve koyu değil.
- **Gök ışığı:** üstten serin mavi, alttan sıcak toprak rengi (hemisphere). Gölgedeki yüzeyler griye değil, hafif maviye kayar.
- **Sis:** üstel (exponential), hafif. Uzak nesneler ufuk rengine karışır; derinlik hissi verir, görüşü kapatmaz. Sis rengi her an gökyüzünün ufuk rengine eşit.
- **Gün döngüsü:** gündüz mavi gök + sıcak güneş; akşam turuncu ufuk; gece çok koyu lacivert, yıldızlar.
- **Gece ışıkları:** yalnızca karanlıkta yanar (sokak, pist, hangar lambaları). Lambanın kendisi parlayan küçük bir yüzeydir; etrafını kısa menzilli nokta ışık aydınlatır. Işık duvarların içinden dışarı sızmasın: menzili odayla sınırlı tut.
- **Parlayan yüzeyler** (ekran, LED, lamba) küçük olmalı; bloom ile hafifçe ışık saçarlar.

**Godot 4 `WorldEnvironment` başlangıç ayarları:**
- Tonemap: ACES, exposure yaklaşık 0.95 (beyazlar göz almasın).
- Glow (bloom): açık, hafif. Intensity yaklaşık 0.3, yalnızca parlak yüzeyler parlasın.
- Fog: açık. Exponential, density düşük (yaklaşık 0.002–0.003), rengi ufuk rengi.
- Ambient light: gökyüzünden.
- SSAO: kapalı ya da çok hafif (düz gölgeleme zaten biçimi anlatır).
- `DirectionalLight3D`: gölgeler açık, soft shadows.

## 11. Renk derecelendirmesi (son işlem)

SpacePirates'te sahne en sonda şu ince ayardan geçer. Godot'da `Environment` → Adjustments ya da tam ekran bir shader ile yapılır.

| Ayar | Değer | Etki |
|---|---|---|
| Doygunluk | ×1.08 | Canlı ama abartısız doğa renkleri |
| Kontrast | ×1.06 | Işık ve gölge ayrımı belirgin |
| Kazanç (açık tonlar) | R 1.05, G 1.01, B 0.93 | Güneşli yüzler sıcak, altın tonlu |
| Kaldırma (koyu tonlar) | R 0, G +0.016, B +0.05 | Gölgeler serin mavi |
| Vinyet | çok hafif (0.35) | Fark edilmeyecek kadar |
| Kenar yumuşatma | MSAA 4× | Keskin ama tırtıksız kenarlar |

Formül (tam ekran shader için):
```glsl
float l = dot(c, vec3(0.299, 0.587, 0.114));
c = mix(vec3(l), c, 1.08);
c = (c - 0.5) * 1.06 + 0.5;
c = c * vec3(1.05, 1.01, 0.93) + vec3(0.0, 0.016, 0.05) * (1.0 - c);
```

**Kapalı olanlar:** motion blur, renk sapması (chromatic aberration), film grain, piksel efekti, dithering, lens kiri, aşırı vinyet.

## 12. Arayüz (HUD) dili

- Yarı saydam koyu paneller (siyaha yakın, %60–75 opak), yuvarlatılmış köşeler (6–10 px), ince açık kenar çizgisi.
- Yazı: sade sans-serif, krem-beyaz. Önemli sayılar kalın.
- Tuş ipuçları: küçük, köşeli "tuş rozeti" kutuları (koyu zemin, açık kenar).
- Durum renkleri: iyi = yeşilimsi, uyarı = turuncu `#df6a2e`, tehlike = kırmızı `#ff4a3a`, bilgi = turkuaz `#5fa8c8`.
- Nişangâh: ince, açık renkli, ortada küçük nokta; ateş edince hafifçe açılır.

## 13. Yapılmayacaklar listesi

- Fotoğraf veya el çizimi dokular, PBR doku setleri, normal map.
- Pürüzsüz (smooth) gölgeleme, bevel, yüksek poligonlu modeller.
- Voxel / blok dünya, PS1 tarzı titreyen köşeler, piksel efekti.
- Çok doygun, "neon" renk paletleri (gece ışıkları hariç, onlar da küçük yüzeylerde).
- Vurgu renginin yüzeyin %10'unu geçmesi; aynı nesnede birden fazla vurgu rengi.
- Bir nesnenin diğerlerinden çok daha ayrıntılı ya da gerçekçi olması.
- Motion blur, film grain, renk sapması.
- Var olan bir oyunun karakterini, silahını ya da görünümünü kopyalamak.

## 14. Yapay zekâya verilecek kısa özet (kopyala-yapıştır)

> Görsel stil: dokusuz low poly, her şey düz gölgeli (flat shading). Nesneler 6–10 kenarlı tüp, kalın plaka, kutu, koni gibi basit parçaların birleşimiyle kurulur. Ayrıntı yüzeye boyanmaz, ayrı küçük parçalarla eklenir. Oranlar tıknaz ve okunur. Palet: krem `#e9e3d3` ana yüzey (%70), arduvaz `#3b3f46` işlevsel koyu parçalar (%20), turuncu `#df6a2e` vurgu (en çok %10), turkuaz `#5fa8c8` yalnızca cam, vizör ve ekranlarda. Doğa hafif desatüre: çimen `#8fae6a`, kaya `#7d7f80`, kum `#d9c9a3`. Malzemeler mat-saten (roughness 0.55–0.9, metalness 0–0.4), doku yok. Işık: sıcak güneş, yumuşak gölgeler, mavi-serin gök ışığı, hafif üstel sis, ACES tonemap, hafif bloom. Renk derecelendirmesi: açık tonlar sıcak, gölgeler serin mavi, doygunluk ×1.08. Motion blur, grain, renk sapması yok. Efektler (namlu alevi, duman, patlama) dokusuz, toplamalı karışımlı düşük kenarlı geometriyle yapılır. Godot 4: `StandardMaterial3D` + köşe rengi ya da flat shading shader, `WorldEnvironment` ile ACES, glow ve fog.
