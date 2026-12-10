# Derin’in iki cilt bileşenini ayrı ayrı inceleme

Derin’in değiştirilebilir yapısı, mimikleri ve aksesuarları aynı kalırken
bölgesel renk ve pürüz haritalarının etkisini aynı görüntüde ayırabilirsin.
Bu işlem yeni bir karakter üretmez, Blender’ı açmaz ve dosya yazmaz.

1. Görüntü Stüdyosu → Portre Atölyesi’nde Derin’i seç. Bölgesel cilt denemesinin
   yerel bildirimi, kayıtlı izi, Blender, GLB ve PNG dosyalarıyla normal
   yerel teslimi doğrula. Ardından **Derin’i 3B olarak incele**.
2. **Derin’in cilt malzemesi denemesi** alanında önceki, ayakkabı ve giysinin
   çizimi düzeltilmiş Derin paketindeki `karakter.glb` dosyasını ayrıca seç.
   **Önceki cildin iki dokusunu doğrula** düğmesi yalnız bu kesin kaynağı açar.
3. **Önceki malzeme**, **Yalnız renk**, **Yalnız pürüz** ve **Renk ve pürüz**
   seçenekleri aynı 3B tuvalde çalışır. Bakış açısı, çene açıklığı, ışık,
   geometri ve diğer malzemeler sabit kalır. **Yalnız renk**, yeni renk
   haritasını eski pürüzle; **Yalnız pürüz**, yeni pürüzü eski renkle gösterir.
4. **Önceki cildi kaldır**, seçili açıyı ve pozu koruyup yeni malzemeyi geri
   getirir. İncelemeyi kapatmak veya dosyaları değiştirmek yerel kaynakları
   serbest bırakır. Görüntü denetimi başarısız olursa PNG incelemesi korunur.

Sadece açıkça seçilen iki gömülü PNG (renk 2.048 × 2.048, pürüz 1.024 × 1.024) kullanılır. Önceki dosya
için bir 3B sahne veya ikinci WebGL bağlamı açılmaz. Bu deney, yüz
gerçekçiliğinin kabulü, sahnenin yazarlığı, üretim yetkisi veya donanım
performansı ölçümü değildir.

Geliştirici ölçümü için gerçek aynı-poz karşılaştırması:
`AURA_NATIVE_SINGLE_CHARACTER` cilt denemesi klasörünü,
`AURA_DERIN_SKIN_REFERENCE_GLB` eski kesin GLB’yi göstermeli.
`aura-ui/scripts/verify-single-character-local-artifact.mjs` mevcut yerel
Chromium önizlemesini kullanır ve yeni dosya yazmaz.
