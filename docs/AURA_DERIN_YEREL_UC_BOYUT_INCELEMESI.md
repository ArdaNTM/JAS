# Derin’in yerel, etkileşimli 3B incelemesi

## AURA’da

1. Görüntü stüdyosunda Portre atölyesini aç, Derin’in doğrulanmış
   öyküsünü ve portre taslağını seç. Portre planını aç.
2. **Bir karakterin yerel teslimini incele** bölümünde bildirim ile
   ayrı kaydedilen SHA-256 izini karşılaştır. Sonra aynı teslimin
   `karakter.blend`, `karakter.glb`, `karakter.png` dosyalarını seç ve
   üç dosyayı karşılaştır. Bu adım cihaz veya üretim başlatmaz.
3. Yalnız denetlenmiş opak Derin tesliminde **Derin’i 3B olarak
   incele** görünür. Açtığında yerel GLB tekrar iz kontrolünden
   geçer. Yüz veya tüm karakteri seç; görüntüyü yatay sürükle veya
   çubukla döndür. Çene çubuğu %0–48 aralığındaki `jawOpen`
   mimiğini gösterir. Nötr görünüme dön, yüzü, açıyı ve çeneyi
   başlangıca alır.
4. Esc ya da kapat geri döndürür. Dosya seçiminde, panel kapanınca
   veya grafik bağlamı kaybolunca o çizim durur ve kaynakları
   bırakılır. Yerel sabit görüntüler kalır. Windows ve fiziksel
   grafik donanımı bu denemede sınanmadı.

Bu yol yalnız bağımsız olarak doğrulanmış tek opak Derin dosyası,
öykü ve teslim izi içindir. Başka dosyalar, eski Derin dahil, yerel
sabit görüntü olarak kalır. Dosya başka yere yüklenmez; Blender
ve üretim aracı açılmaz. Kaç tane karakter istendiğine sınır koyan
bir üretim değişikliği değildir. Dış kaynak, mikrofon ve kamera
kullanılmaz. Genel bir GLB çalıştırma veya üretim yetkisi verilmez.

## Sorun ve yeniden üretim

Eski Derin GLB’sinde cilt atlasının tamamı opak olmasına rağmen cilt
saydam olarak işleniyordu. Gerçek WebGL denemesinde göz ve ağız içi
ön yüzün üzerinden çıkıyor, bazı açılarda saç yüzün önünü kaplıyordu.
Yalnız cilt malzemesinin `alphaMode` alanı düzeltilir. Kaplamalar,
yüzeyler, iskelet, mimikler, başka malzemelerin saydamlığı ve tüm
gömülü ikili kısım aynı kalır. Yeni çıktı farklı dosyadır.

Bağımsız onaylı ağız denemesinin önceki GLB’sinden bu yerel çıktıyı
üretmek için boş ve ayrı bir klasör oluştur:

```sh
python core/scripts/derive_story_actor_opaque_skin.py   --onceki GIRDI/karakter.glb --cikti-klasoru BOS_CIKTI
```

Araç önce önceki GLB izini, gerçek atlası ve gömülü piksel akışını
kontrol eder. Köşe rengi/saydam katsayı varsa bu profili kabul etmez.
PNG’nin saydamlığı etkileyen veya tanınmayan alanları yok sayılmaz.
Yeni GLB’nin tam izi ve değişmemesi gereken bütün alanlar yazmadan
önce karşılaştırılır. Dosya üzerine yazılmaz. Bu araç genel bir
cilt düzenleyicisi değil; denetlenmiş tek örneğin yeniden üretimidir.

## Doğrulamanın kapsamı

Gerçek Chromium çiziminde dar ve geniş düzende seçili modelin
çenesi hareket eder, açı ve kadraj piksel çıktısını gerçekten
değiştirir, nötr görünüş aynı kareye döner. Bağlam kaybı, yeni
seçim ve geç gelen yerel okuma ayrıca sınanır. Kurulu grafik
donanımı, Windows, görüntü kalitesi kabulü ve gerçek zamanlı
ses performansı ayrıdır. Bu bir CGI kalite eşliği iddiası değil.
