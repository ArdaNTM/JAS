# Öykü paketini Godot'ta açma

Bu araç, AURA'nın yerelde hazırlanmış Blender öykü paketinden **düzenlenebilir**
bir Godot projesi çıkarır. On karakter ve bu karakterlerin çalıştığı mekânlar,
birbirine bağlı ayrı Godot sahneleridir. Blender kaynaklarının üzerine yazılmaz.
Sahne açıldığında kendi başına oynanan bir oyun değil, konumu ve klipleri
inceleme ekranı gelir.

## Aktar

Önce onaylı öyküyü Blender'da hazırla. Depodaki özgün deneme yayımı için:

```sh
blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/scripts/build_story_game_assets_blender.py -- --brief core/tests/fixtures/son-seferin-isigi.json --output aura-oyku --ayrintili-mekan
python -B core/scripts/story_godot_export.py --paket aura-oyku --cikti aura-godot
```

Godot PATH'te yoksa var olan yerel çalıştırıcıyı `--godot` ile ver. Araç indirme
ya da hesap açma yapmaz. Yalnız yeni bir çıktı klasörü kabul eder; kaynak paketi
ve mevcut Godot projelerini değiştirmez. Bu akış yalnız kendi AURA çıktıları
içindir; bilinmeyen kaynaktan gelen paketi içe aktarma aracı değildir.

Godot proje yöneticisinde `aura-godot/project.godot` dosyasını aç. **Çalıştır**
düğmesi ile mekân değiştir veya karakter listesinden bir kişiye yaklaş.
**Adım**, **Selamlama** ve **Bekleme** kliplerini seçili karakterde (ya da
tüm mekânda) başlatabilirsin. **Duraklat** ile durdur; sürgüyü veya ok
tuşlarını kullanarak bir poza git. Sürgü konumu inceleme içindir, kaynak
animasyon değiştirilmez. **Sürdür** ile seçilen yerden oynatmaya dön. `mekanlar/` içindeki `.tscn` sahneleri ve
`karakterler/` içindeki yeniden kullanılabilir varlıklar ayrıca düzenlenebilir.
İstersen başlangıç düğümünün veya içindeki karakter örneğinin konumunu değiştir.
Karakteri kendi sahnesinde değiştirmek o karakterin sahne örneklerine yansır.

Blender üretim komutuna `--eklemli-eller` eklenirse yeni 36 kemikli iskelet
ve **Kavrama** klibi gelir. Bu seçenek verilmezse önceki 16 kemikli ve üç
klipli paket açılmaya devam eder. Kavrama bir karakter animasyonudur;
nesne tutma etkileşimi, çarpışma veya fizik çözümü değildir.

## Doğrulamanın kapsamı

- Adı, boyutu ve SHA-256 özeti manifestle birebir eşleşen, dokuları gömülü GLB'ler
  alınır. Harici kaynak ve betik alanları kabul edilmez. `.blend` kaynakları
  Godot'a verilmez.
- Godot, kemikleri, üç klibi, deri ağırlıklı aksesuarı, düzenlenebilir yüz
  şekil hedefini ve doku yüzeylerini içe aktarır. Karakterleri mekâna AURA'nın
  başlangıç işaretleriyle birbirine bağlar.
- İkinci motor süreci kaynak GLB'ler olmadan `.tscn` dosyalarını yeniden açar;
  selamlama ve varsa kavrama klibinde gerçek kemik yönü değişimini, yüz ağırlığı ayarını, gömülü
  dokuları ve yerleşim bağlarını kontrol eder. Gerçek inceleme ekranının mekân,
  kamera, karakter seçimi, tek kişiye animasyon, sürgü ve sürdür denetimleri de başsız testte kullanılır.
- `godot-aktarim.json` ürünün Godot sürümünü, kaynak özetlerini, kliplerini ve
  geometri/doku sayılarını gösterir. Rapor fizik, oyun mantığı, fotogerçekçilik,
  bütçe/LOD optimizasyonu, grafik performansı veya Windows donanım testi değildir.
  Kumaş, iskelet tarafından taşınır; gerçek kumaş fiziği yoktur.

Önceki içe aktarma yolu 4.4.1 ve 4.7.2, bu sürümdeki eklemli eller
ve karakter inceleyicisi Linux Godot 4.7.2 üzerinde doğrulandı. Motor API'si:
[Godot GLTFDocument](https://docs.godotengine.org/en/4.4/classes/class_gltfdocument.html).
