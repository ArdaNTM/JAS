# Öyküden 3B oyun paketi: ilk yerel kabul

Örnek **Son Seferin Işığı**, bu prototip için yazılmış kurgusal bir gece istasyonu gizemidir; kullanıcının kendi öyküsü veya gerçek kişilere ilişkin veri değildir. Gönderilen 3B önerisinin animasyonlu karakter ve düzenlenebilir çalışma dosyası hedeflerini mevcut yerel Blender iş akışında doğrular.

## Ne üretir?

- 10 ayrı rol, amaç, mekân, vücut ölçüleri ve işe uygun aksesuar. Ortak parametrik manken tabanından türetilir; birbirinden farklı aksesuar geometrileri ilgili kemiğe bağlıdır. 16 kemik ve üç düzenlenebilir animasyon klibi.
- Üç ayrı düzenlenebilir mekân taslağı: istasyon avlusu, sinyal bakım atölyesi, çatı bahçesi. Her birinde öyküye bağlı karakter başlangıç konumları vardır.
- Her karakter/mekân için hem .blend hem GLB. Kaynak JSON ve her çıktının SHA-256 özeti manifestte; bağlantılar dosyalarda kararlı kimliklerle taşınır.

Bu aşamada serbest metni kendiliğinden yapay zekâyla ayrıştırmaz. Önce isim, amaç, mekân ve parametreleri taşıyan gözden geçirilebilir JSON gerekir. Ortak stilize geometri kullanılır; gerçekçi organik model, kayıpsız otomatik retopoloji, ses/müzik, dinamik oyun mekaniği veya nihai AAA seviye tasarımı değildir. Üç mekân düzey geometrisi taslağıdır, navigasyon/çarpışma testi yapılmadı. GLB Blender’a özgü Cycles/SSS davranışını taşıyor sayılmaz.

## Önizleme üret ve doğrula

Yeni bir çıktı dizini seç. Sistem Blender 4.x kullanır; ağ, dış paket veya token istemez:

    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/scripts/build_story_game_assets_blender.py -- --brief core/tests/fixtures/son-seferin-isigi.json --output son-sefer-paketi

    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_story_game_assets.py -- son-sefer-paketi --blender-reopen

Doğrulama tüm 13 GLB’yi gerçek Blender içe aktarıcısıyla kontrol eder. GLB ve .blend başına dosya özeti, öykü bağlantıları, farklı konum/ağ geometrileri, kemikler ve animasyon klipleri ayrıca denetlenir. Kaynak 32 KiB ile sınırlı; bilinmeyen alanlar, kimlik tekrarları, yol imleri ve desteklenmeyen aksesuarlar reddedilir.

## AURA içinde iskeleti incele

**Diğer paneller → Görüntü stüdyosu → İskeletli karakter önizlemesi** bölümünde ses veya kamera izni gerekmez. Örnek ancak düğmeye bastığında yüklenir; üç animasyondan birini seçebilir, oynatabilir, duraklatabilir ve karakteri döndürebilirsin. İndirme, önizlemede doğrulanan GLB baytlarını değiştirmeden verir. Bu panel yalnız paketlenmiş örneği açar; başka GLB dosyalarını otomatik olarak yüklemez ve Blender üretim betiğini tarayıcıdan çalıştırmaz. Mevcut statik GLB inceleme alanının doğrulaması ayrı ve değişmeden kalır.

Paketlenmiş örnek yerel karakter üreticisiyle oluşturulmuştur. Gerçek Three.js yükleyicisine ve animasyon karıştırıcısına giren örneğin ağırlıklı kol tepe noktaları selamlama sırasında hareket eder. Sistem ayrıca ilk yüklemede ek kaynak bulunmadığını ve dosya özetinin beklenen örnekle eşleştiğini kontrol eder. Görünüm kapanınca animasyon durur ve WebGL kaynakları serbest bırakılır.
