# Tek karakter: dudak, alt diş ve dil hareketi

Bu çalışma tek özgün, kurgusal Derin modelinin mevcut `jawOpen`
biçimini düzeltir. Nötr duruş, kemikler, UV’ler, bağlı dokular, diğer
mimikler ve sahneye özel saç düzeni aynıdır. Düzeltme yalnız dudak
kenarını, alt çeneyi ve dili ağız açılırken birlikte taşır. Bir
üretim izni, üçüncü taraf hizmeti, yeni bağımlılık yüklemesi veya
yüz tanıma davranışı değildir. Uygulama özel karışımları kendiliğinden
başlatmaz; kaynak ve çıktı yerel olarak ayrı ayrı seçilir.

## Deneme kapsamı

- Blender’da yalnız düzenlenebilir üç `jawOpen` kanalı değişir:
  yüz 217, diş/diş eti 1.884, dil 211 kaynak noktası. Açıklığı kapalı
  ağız görünümünde ölçülen RGB farkı sıfırdır.
- Üç bakışta, üç ifade için aynı örnek ışınlar kullanıldığında görünen
  alt diş isabetleri 2.959’dan 1.872’ye düştü. Bunlar sayısal görüş
  örnekleridir; bir gerçekçilik puanı veya hasta verisi değildir.
- Örneklenen sekiz duruşta, beden/diş ve dil/diş temasları kötüleşmedi.
  Eşleşen yakın planlar ayrı saklanır. Diş eti ve arka ağız içinde
  temaslar bütünüyle ortadan kalkmadı; gerçekçilik onayı değildir.
- 4.419 hareketli üçgende tek `jawOpen` ağırlığının tüm 0–1
  aralığındaki alan ve yön sınırları tam rasyonel katsayılarla
  denetlendi. Başka mimiklerin sürekli bileşimi, yüzün her açıdaki
  görünüşü veya tüm yüzey çiftleri için temas yokluğu kanıtlanmadı.
- Godot, ayrı iki yerel GLB’yi ekransız gerçekten içe aktardı.
  Başlangıç verisi, dokular, 53 kemik, 9 ağ, 7 mimik ve altı
  değişebilen konum/normal alanı ayrıldı. Godot ekran çıktısı veya
  gerçek Windows kullanımı bu deneme için doğrulanmadı.

## Tek bir yerel örneği yeniden üretme

Girdi, doğrulanmış kaynak Derin paketinin birebir `karakter.blend`
ve `karakter.glb` dosyalarıdır. ZIP arşivi ve kullanıcı dosyaları
bu repoya eklenmez. Yalnız dosyaların saklanan izleri, boyutları ve
okunabilir yapısı eşleşirse bu deneme uygundur. Aynı adı taşıyan
başka bir yüzü açmaya çalışmaz.

1. Blender’ın mevcut yerel kurulumunu eklentisiz ve çevrimdışı
   çalıştır: `blender --background --factory-startup --disable-autoexec --offline-mode --python-exit-code 17 --python core/scripts/fit_derin_oral_refinement.py -- GIRDI/karakter.blend BOS_CIKTI`.
   Bu komut boş ve ayrı bir klasör ister. Önce özgün dosyanın
   denetlenen yerel kopyasını açar. Eski teslimi değiştirmez.
2. `verify_story_actor_oral_blender.py` ile özgün Blender dosyasını,
   yeni Blender dosyasını ve ayrı kanıt klasörünü sırayla seç.
   Aynı çevrimdışı Blender seçenekleri geçerlidir. Ayrı dosyada
   ağ, malzeme, bağlı iskelet ve mimik farklarını denetler.
3. Yerel sayısal Python ortamında
   `python core/scripts/derive_story_actor_oral_glb.py GIRDI/karakter.glb KANIT/morph-native.json BOS_GLB/karakter.glb`
   çalıştır. Var olan GLB üzerine yazmaz. Tam üretim kanıtı
   eşleşmedikçe yeni veriye geçmez. Çıktıda yalnız çene konumu ve
   normalinin ayrılmış altı alanı farklıdır.
4. `verify_story_actor_oral_continuity_blender.py` ile iki
   Blender dosyasını karşılaştır. Çıktı seçilen ayrı bir JSON
   yoludur. Herhangi bir örnek veya ispat aralığı çözülemezse
   başarısız say. Ek olarak `verify_story_actor_oral_godot.gd`
   ile iki yerel GLB’yi aynı Godot kurulumunda ekransız sınayabilirsin.
5. Bağımsız ifade karesi ayrı bir bildirim ve 64 basamaklı iz
   içerir: `aura-karakter-ifade-inceleme.json`, `ifade.png`.
   `story_actor_oral_revision_evidence.py --help` iki teslimin ve
   iki ifade bildiriminin kayıtlı izlerini ister. Sabit nötr görünüş
   korunur, farklı ifade kareleri kontrol edilir. Dosyalar yerel
   incelemede açılır; görüntülerin nasıl, hangi kamerayla üretildiğini
   veya yetkilendirmeyi bu kontrol söylemez.
