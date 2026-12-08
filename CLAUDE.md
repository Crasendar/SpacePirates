# SpacePirates — Claude için proje talimatları

Bu dosya her oturumda otomatik okunur. **İşe başlamadan önce `docs/DEVIR_NOTU.md` dosyasını oku**: oyunun güncel durumu, mekaniklerin ayrıntıları, dosya haritası ve test yöntemi orada.

## Kurallar
- Kullanıcıyla her zaman **Türkçe** konuş. Kod yorumları ve oyun içi metinler de Türkçe.
- Her güncellemede ESC menüsündeki sürümü artır: `index.html` içinde `Prototip — sürüm X.Y`. Güncel sürüm devir notunda yazar.
- Her sürümden sonra yedek al: `git add -A`, `git commit -m "Sürüm X.Y: …"`, `git tag vX.Y`. Uzak depo: `origin` (https://github.com/Crasendar/SpacePirates.git, dal `main`). Kullanıcı isteyince `git push origin main --tags` ile gönder. Başka bilgisayardan da çalışıldığı için işe başlamadan `git pull` yap. Eski bir sürüme dönmeden önce kullanıcıya sor.
- Değişiklikten sonra oyunu test et (headless Chrome; yöntem devir notunda). Çalışan mekanikleri bozma.
- Sanat yönü: `docs/STYLE_GUIDE.md`. Low poly, düz gölgeleme (flatShading), **doku yok**. Renkler: krem `0xe9e3d3`, turuncu `0xdf6a2e`, arduvaz `0x3b3f46`, turkuaz `0x5fa8c8`.
- "Uçak" denince Gezgin (uzay gemisi) de dahildir.
- Var olan bir oyunun kopyasını yapma; tasarımlar özgün olsun.
- Kullanıcının istemediği şeyler: kargo/taşıma görevleri, otomatik kenetlenme, eliptik yörünge, maden kazma ve blok koyma (kaldırıldı, geri getirme).
- Kullanıcıyı ilgilendiren tasarım kararlarını (yörünge hızları, irtifa sınırları vb.) kendi başına değiştirme; değerler devir notunda.

## Çalıştırma
`start.bat` (Python gerekir) → `http://localhost:8000`. `index.html` doğrudan açılmaz (ES modülleri `file://` ile yüklenmez).

## Masaüstü uygulaması notu
Önceki bir masaüstü oturumunda yerleşik tarayıcı paneli gizliyken sayfa sürekli yeniden yüklendi ve oturum ağırlaştı. Test için panel yerine arka planda headless Chrome kullanmak (devir notundaki yöntem) daha sağlam çalıştı.
