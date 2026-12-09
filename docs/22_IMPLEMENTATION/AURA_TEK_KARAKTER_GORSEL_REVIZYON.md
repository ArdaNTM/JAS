# AURA: tek karakterin görsel düzeltmesini kıyaslama

Bu akış ayrı bir karakter üretmez. Aynı seçili öyküde, aynı karakterin iki
yerel teslimi arasında önizleme değiştirir. Dar stüdyo çekmecesinde ilk
açılışta tek açı görünür. İki açıyı yan yana incelemek için yer varsa otomatik
yerleşim ikisini gösterir; elle seçim her zaman mümkündür.

## Yerel stüdyo

1. **Görüntü stüdyosu → Portre atölyesi** içinde ilgili öyküyü ve karakteri seç.
2. **Bir karakterin yerel teslimini incele** bölümünde önceki teslimi doğrula.
   Önceki bildirim için ayrı kaydettiğin SHA-256 izini ve bildirimin tarif ettiği
   üç yerel dosyayı kullan.
3. Kameranın başka bir açısından bakmak için **Ön ve üç çeyrek açıyı karşılaştır**.
   Açı düğmeleri görüntünün hemen üstünde kalır. Yakınlaştırılmış kareyi
   sürükleyebilir veya konum çubuklarıyla gezebilirsin; bir ayrıntıya çift
   tıklamak o konuma göre yakınlaştırır. Açı seçimi yakınlaştırmayı sıfırlamaz.
4. Bir **düzeltmeyi** aynı görüntü çerçevesinde görmek için **Görsel düzeltmeyi
   kıyasla** bölümünü aç. Sonraki teslimin yerel bildirimini, ayrıca kaydedilmiş
   izini ve PNG’sini seç. **Önceki** ve **Sonraki** düğmeleri kadrajı büyütmeden
   veya konumunu değiştirmeden seçilen görüntüyü değiştirir.

Görsel sürüm karşılaştırması yeni Blender veya GLB dosyalarını yüklemez ya da
açmaz. İkinci PNG aynı rol ve ham öykü izine bağlı olmalı. Yalnızca farklı
PNG kodlamasına sahip aynı pikseller yeni görünüm sayılmaz. Düzenleme,
dosya kökeni, kamera ve ışığın aynı olması, sanatsal kalite veya üretim
izni bu karşılaştırmayla doğrulanmaz. Gösterim geçicidir; panel kapanınca
önizlemeler bırakılır. Bu akış dosyaları değiştirmez ve ağa göndermez.

## İsteğe bağlı: Derin saç kökü düzeltmesinin ayrık GLB kanıtı

Sabit **Derin** pilotu için komut, iki ayrı teslim ağacında açıkça seçilen
dosyaları kendi bildirimi ve aynı öykü iziyle doğrular. Bir GLB’de yalnız
önceden var olan saç ağının tek konum dizisi ve ona ait sınırlar değişmişse
konum farkını raporlar. Tüm diğer ikili alanlar birebir aynı kalır. Bu denetim
başka bakım türlerini (örneğin cilt dokusu ya da malzeme değişikliği) doğrulamaz.

Aşağıdaki değişkenlere daha önce ayrı kaydettiğin izleri ver:

```sh
python -B core/scripts/story_actor_hair_revision_evidence.py \
  --onceki /yerel/onceki-teslim --sonraki /yerel/sonraki-teslim \
  --onceki-iz "$ONCEKI_IZ" \
  --sonraki-iz "$SONRAKI_IZ" \
  --oyku-iz "$OYKU_IZ"
```

Her teslimde `oyku.json`, `aura-karakter-yerel-inceleme.json`,
`karakter.blend`, `karakter.glb` ve `karakter.png` bulunur. Komut sabit dosya
adlarını okur ve çıktıyı yalnız standart çıktıya yazar. Blender dosyasının
izini ve yerel dosya başlığını doğrular; Blender sahne içeriğini karşılaştırmaz.
GLB’nin dışındaki sanat kalitesi değerlendirmesi için iki sabit renderı
karşılaştır ve iskelet ile mimikleri Blender/Godot’ta ayrıca dene.

Tarayıcı için `AURA_NATIVE_CHARACTER_REVISION` ortam değişkeni, cihaz
kullanmayan yerel Chromium kabul betiğinde ikinci **mevcut, ayrı** teslim
klasörünü seçer. Kabul betiği görüntülerin gerçek dosyalarından okunduğunu,
dar ve geniş pencere davranışını, aykırı izlerin reddini ve kapatılan panelde
bekleyen bir okumanın görüntüyü yeniden açmadığını sınar.
