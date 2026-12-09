# Bir öyküde ayrı ayrı onaylanacak portre işleri

Aynı oyunda birden fazla özgün karakter için Portre Atölyesi üretimine
hazırlık yapılabilir. Bu iş sırası **toplu üretim komutu değildir**.
Her karakter aynı gerçek AURA isteğini kullanır; kullanıcı onu arayüzde
tek tek seçer, aynı seçenekleri onaya yollar ve ancak ayrı yetkili
onayından sonra Blender çalışır.

Bir öykü paketinde mevcut üretim sınırı 1–25 karakter ve en fazla üç
mekândır. Daha büyük toplam kadrolar ayrı öykü paketleri
ile yürütülebilir; bu araç proje toplamını kısaltmaz veya 25'ten büyük
tek paketi sessizce parçalamaz. Seçilmeyen karakterlere görev üretmez.

## İlk iş sırası

Tam öykü ve sürüm 2 portre taslaklarının SHA-256 izlerini seçime yaz.
İşlerin listesi sıradır. Aynı özgün karakter veya aynı çıktı kısa adı
ikinci kez bulunamaz. Ayrıntılar her zaman açıkça listelenir; boş
liste eski tam tarif değil, yalnız temel üretimdir. Anahtar sırası
iris, bakis, kas, goz-acikligi, yuz.

    {
      "surum": 1,
      "oyku_sha256": "TAM_OYKU_SHA256",
      "portreler_sha256": "TAM_PORTRE_TASLAKLARI_SHA256",
      "isler": [
        {"karakter":"jale","cikti_adi":"jale-proje","secenekler":["iris","kas"]},
        {"karakter":"ipek","cikti_adi":"ipek-proje","secenekler":["bakis"]}
      ]
    }

Seçim dosyasının tam izini inceleme sonrası belirt:

    python core/scripts/story_portrait_roster_review.py hazirla \
      --oyku onayli-oyku.json --portreler butun-portreler.json \
      --secim onayli-isler.json --secim-onayi SECIM_SHA256 \
      --cikti yeni-is-sirasi

Yerel portre-isleri.html dosyasında sırayı gör. Dosya, tam öykünün bir
kopyasını ve her seçilen karakter için tek portre taslağını içerir;
seçilmeyen portreleri, varlıkları, onay kimliğini ya da yetki bilgilerini
taşımaz. Tam öykü, bilerek, paketteki diğer kurgusal karakterlerin öykü
bilgilerini de taşır çünkü AURA doğrulamadaki tam kaynak izini kullanır.
Bu dosyaları gönderme veya yükleme işlemi yoktur.

AURA Portre Atölyesi'nde oyku.json ve o işin portre dosyasını aç.
Karakteri seç; ayrıntıları tek tek seç kipinde, kısa adla ve
gösterilen ayrıntılarla yalnız o işi ayrı yetkili onayına gönder.
Aynı makbuz izleri arayüzle eşleşebilir; bir işin yetkisi öbürüne geçmez.

İş sırası başka klasöre taşındığında:

    python core/scripts/story_portrait_roster_review.py dogrula \
      --taslak tasinan-is-sirasi --taslak-onayi TASLAK_SHA256

İlk taslağın aynı üç özgün girdiden geldiğini de denetlemek için
dogrula yerine kaynak kullan ve yukarıdaki --oyku, --portreler,
--secim, --secim-onayi seçeneklerini ekle.

## Kısmi teslim ve kaldığı yerden sürdürme

Yalnız denetlemek istediğin bitmiş klasörlerin tam yerel makbuz
izlerini ayrıca seç. Bir rolü eklememek “başarısız” ya da “onayı yok”
anlamına gelmez; yalnız o teslim bu dosya denetimine alınmamıştır.

    {
      "surum": 1,
      "taslak_sha256": "TAM_TASLAK_SHA256",
      "teslimler": [{"karakter":"jale","makbuz_sha256":"TAM_JALE_MAKBUZ_SHA256"}]
    }

    python core/scripts/story_portrait_roster_review.py durum \
      --taslak yeni-is-sirasi --taslak-onayi TASLAK_SHA256 \
      --yerel-cikti-koku sahibine-ozel-uretim-dizini \
      --teslimler secilen-teslimler.json --teslim-onayi TESLIM_SECIMI_SHA256

Bu denetim yalnız seçilen, sahibine ait Linux üretim dizinlerini okur.
Makbuz ve gerçek dosyalar, seçilen tek karakter, mekân, kaynak izleri,
yerel çıktı adı ve ayrıntılarla karşılaştırılır. Gateway'in onay
durumunu, sahibinin kimliğini veya makbuzun hukuki imzasını kanıtlamaz.
Tam yetkili makbuz kurtarma yine AURA üzerinden yapılır.
Hatalı seçilen teslim sessizce yok sayılmaz.

Kalan işleri aynı dosya ve üretim izleriyle yeni bir dizine almak
için durum yerine kalan kullan ve --cikti kalan-isler ekle.
Yeni dizin eski onayı taşımaz ve Blender başlatmaz. Tüm işler
gösterilen kesin teslimlerle eşleştiyse yeni klasör oluşturulmaz.

Kalan dizini özgün sıraya ve seçilmiş teslimlere yeniden bağlamak için:

    python core/scripts/story_portrait_roster_review.py kalan-dogrula \
      --taslak kalan-isler --taslak-onayi KALAN_SHA256 \
      --ilk-taslak yeni-is-sirasi --ilk-taslak-onayi TASLAK_SHA256 \
      --yerel-cikti-koku sahibine-ozel-uretim-dizini \
      --teslimler secilen-teslimler.json --teslim-onayi TESLIM_SECIMI_SHA256
