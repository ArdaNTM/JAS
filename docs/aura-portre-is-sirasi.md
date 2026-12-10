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


### Büyük öyküden tek portre

**Yerel portre iş sırası** ve toplu sahne paketi yukarıdaki paket
sınırlarını korur. Yalnız bir karakter üreteceksen **Portre Atölyesi →
Portre öyküsü dosyası seç** yolunda tam öyküyü aç; öyküyü karakter veya
mekân sayısına göre bölmen gerekmez. Öykü dosyasının 32 KiB sınırı ile
karakter ve mekân kimliği kontrolleri değişmedi. Geniş öyküde tüm
karakterler seçim kutusunda kalır. Seçtiğin karakter için planı hazırla
ve **İzinli üretim seçimini aç**; öyküden yalnız o karakter ve mekânı
Blender'a gider. Taslak dosyası ve ayrı onay bir toplu üretim başlatmaz.

Onay tam öykünün izine bağlı kalır: Seçilmeyen bir karakteri bile
değiştirirsen eski onay yeni dosyaya taşınmaz. Bir sonraki karakter için
yeni tek kullanımlık onay gerekir. Bu yol yapılandırılmış yerel Linux
üreticisi içindir; bulut veya Windows üretimini açmaz.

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

AURA'da **Görüntü stüdyosu → Portre Atölyesi → Yerel portre iş
sırası** yolunu aç. `aura-portre-isleri.json`, hazırlarken not ettiğin
SHA-256 izi ve aynı paketteki `oyku.json` dosyasını seç. İnceleme
yalnız tarayıcıda, ağ isteği olmadan gerçekleşir. Bu üç girdi
eşleşmeden karakter listesi açılmaz.

Listeden tek karakter seç ve yalnız o satırdaki `portre-<karakter>.json`
dosyasını aç. AURA karakteri, bağlı mekânı, tam öyküyü ve o tek portreyi
doğrular. Üretim ayrıntıları ve çıktı adı sabittir; değiştirmek için
iş sırasını yeniden hazırla veya eski tek portre düzenleyicisini
kullan. İstekte iş sırasının kendisi, başka karakterin portresi, başka
dizin ya da teslim raporu gönderilmez. Ayrı yetkili inceleme isteği
sohbetten veya dosya seçiminden kendiliğinden yapılmaz.

Her işin Gateway incelemesi ayrı kalır. Karakter değiştirince önceki
karakterin ekrandaki yetkisi taşınmaz. Aynı tam seçim için önceki
inceleme kimliğini elle bağlayabilirsin; bu, yeni bir izin vermez.
Klavyeyle üretim seçimini hazırladığında odak kesin seçim özetine geçer.
İnceleme isteği veya elle bağlama doğrulanınca odak onay durumu
özetine geçer. Beklerken başka bir denetime geçtiysen odak orada kalır;
özeti okumak veya Tab ile ilerlemek üretimi başlatmaz.
Yerel üretici çalışmaya başladıysa ekrandan çıkmak onu durdurmayabilir.
Üretim yanıtı kaybolduysa aynı ekrandaki **Bu üretimin sonucunu yeniden
doğrula** düğmesi kesin incelemenin durumunu okur. Tek kullanımlık onay
tüketildiyse var olan makbuzu denetler. Üretimi yeniden çalıştırmaz veya
yeni onay istemez. Makbuz hazır değilse aynı doğrulamayı daha sonra
tekrarlayabilirsin. Ekranı daha önce kapattıysan aynı inceleme kimliğini
elle bağla ve mevcut makbuzu doğrula.

AURA incelemenin süresinin dolduğunu doğruladıysa, incelemeyi bırakıp
kesin seçimi koruyabilirsin. Bu yalnız ekrandaki eski incelemeyi temizler.
Aynı seçim için yeni inceleme ayrı bir işlem ve ayrı bir yetkili kararıdır.
Reddedilmiş, geri alınmış veya kullanılmış incelemeler bu yolla sıfırlanmaz.

Doğrulanan pakette **Bu makbuzu daha sonra yeniden aç** bölümünde kesin
inceleme kimliği ve çıktı adı görünür. Aynı öyküyü, portre taslağını ve
üretim ayrıntılarını kullanarak bu kimliği açıkça bağlayabilirsin.
Bölümü açmak yeni istek göndermez, onay vermez veya üretim başlatmaz.

İstersen doğrulanmış makbuzdan **Yeniden açma dosyasını kaydet** ile
`portre-yeniden-acma.json` dosyasını kendin alabilirsin. Bu ayrı dosya
tek karakteri, bağlı mekânı, tam öykü ve seçilen portre izlerini, aynı
çıktı adını, aynı üretim ayrıntılarını, önceki inceleme kimliğini ve
doğrulanmış paket izlerini taşır. Kaynak baytları ya da varlıklar,
dosya yolları, oturum erişimi ve onay yetkisi taşınmaz. Yerel inceleme
kimliği içerdiği için dosyayı kendinde tut. Bu, imzalı bir makbuz değildir.

1. Özgün öykü ve portre taslağıyla aynı kesin seçimi yeniden hazırla.
2. Kaydettiğin yerel yeniden açma dosyasını seç. Ekrandaki dosya, karakter,
   mekân, çıktı veya üretim seçimi farklıysa dosya kullanılmaz.
3. **Dosyadaki kimliği yalnız makbuz için seç** ile kimliği açıkça seç,
   sonra önceki incelemeyi bağla. Dosya seçimi kendiliğinden istek yapmaz.
4. Yalnız daha önce kullanılmış inceleme bu yolla bağlanır. Var olan
   makbuzu doğrulayınca yerel AURA yanıtı dosyadaki paket ve önizleme
   izleriyle de karşılaştırılır. Bu yol yeni üretim açamaz.

Dosya tarayıcı belleğinde yalnız açık seçime bağlanır; sonraki oturuma
kendiliğinden taşınmaz. Önceki kimliği elle yazma yolu değişmez.

Üretim ya da makbuz doğrulaması sürerken başka bir düğmeye geçebilirsin.
Sonuç hazır olunca seçtiğin odak yerinde kalır; tetikleyici üzerinde kalırsan
odak yeni makbuza taşınır. Bu davranış üretim isteğini veya paketi değiştirmez.

Doğrulanan makbuzdaki yerel dosyaları ayrı seçimlerde de karşılaştırabilirsin.
Her dosya adının yalnız son karşılaştırma sonucu bu makbuz açıkken tutulur;
yeniden seçilen bir dosya önceki sonucunu değiştirir. Tam eşleşme, dosyaların
seçildikleri andaki baytlarını gösterir, diskteki kopyaları izlemeye devam
etmez. Dosya baytları ya da yolları sonuçta saklanmaz. Temizleme, makbuz
değişimi veya ekranı kapatma sonuçları siler; yeni üretim başlatılmaz.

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

İsteğe bağlı: `durum` çıktısını ayrı bir JSON dosyasına yaz ve
dosyanın SHA-256 izini sakla. Arayüzde **Yalnız yerel teslim raporu aç**
ile bu dosyayı ve izini seç. AURA girdinin aynı iş sırasına, karakterlere
ve ayrıntılara ait olduğunu denetler; geçmiş makbuz ve paket bildirimi
izlerini gösterir. Tarayıcı bu aşamada üretim dizinini yeniden okumaz
ve yetkili onay durumunu sorgulamaz. Ayrı bir kalan listenin köken izi,
ilk listedeki görünmeyen karakterlerin teslim edildiğini tek başına
kanıtlamaz.

Bu oturumda Gateway üzerinden gerçekten oluşmuş ya da yeniden
doğrulanmış makbuzlar **Bu oturumdaki teslim seçimi** altında belirir.
Yalnız denetlemek istediklerini işaretle, dosyayı yerelde hazırla ve
istersen indir. İnen `portre-teslim-secimi.json`, yukarıdaki CLI teslim
seçiminin aynısıdır. Arayüzde gösterilen SHA-256 izini `--teslim-onayi`
olarak kullan. Dosyada yetki kimliği, çalışma alanının konumu, gerçek
model dosyaları ya da onay bilgisi yoktur. Bir iş sırası için hazırlanan
teslim dosyasını başka bir iş sırasına kullanma; kalan iş sırasının da
kendi tam izi vardır. Arayüzü kapatmak, oturumda seçtiğin makbuzları
unutur; yerel Blender paketini veya yetkili inceleme kaydını silmez.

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

**Kaydedilecek makbuz dosyası için fiziksel kopyalar.** Çekirdeğin doğruladığı izler ile
tarayıcıda seçtiğin dosyaların izleri ayrı kanıtlardır. Yeniden açma dosyasını kaydetmek için
makbuzdaki beş özgün dosyayı aynı seçimde karşılaştır. Sonuçları önceki ayrı seçimlerden
biriktirmek inceleme için işe yarar, fakat kaydetme düğmesini açmaz. Başka seçim yapmak
veya seçimi temizlemek önceki birlikte karşılaştırmayı geçersiz kılar. Kaydedilen dosya
daha sonra değişiklik yapılmadığını, dosyaların özgün yollarını veya görsel kaliteyi kanıtlamaz.
Yeniden açtığında kopyaları tekrar seçmen gerekir. Dosyadaki izler çekirdeğin doğruladığı
makbuzla uyuşmuyorsa bir makbuz gösterilmez; dosyayı bırakıp aynı üretim seçimiyle doğru
dosyayı veya daha önce bildiğin kesin inceleme kimliğini kendin seçebilirsin.

**Ayrı teknik ağ incelemesi.** Üretim yetkilisi onay verdikten, gerçek yerel paket hazır
olduktan ve beş kopya tek seçimde eşleştikten sonra tarayıcıda seçili karakterin GLB ağını
ayrıca açabilirsin. Makbuzdaki tam dosya adına sahip gerçek karakter GLB’sini yeniden seç.
Adı değiştirilmiş bir mekân veya başka karakter GLB’si doğru izi vermez. Üçgen, köşe kaydı,
bildirilmiş iskelet noktası sayısı ve örneklenmiş ağ çizgileri gösterilir. Bu görünümde malzeme
ve animasyon çalıştırılmaz, başka dosya veya URL açılmaz, çıktı değişmez. Tarayıcıda yönü ve
yakınlığı değiştirip tekrar ön görünüme dönebilirsin. Paketi kısmen yeniden karşılaştırmak,
seçimi temizlemek veya incelemeyi kapatmak açık ağı bırakır. Bu teknik kontrol, ayrı gerçek
Blender/Godot görsel ve ifade kabulünün yerine geçmez.

**Ağda kayıtlı yüzey değerleri.** Desteklenen opak, dokusuz GLB’lerde aynı yerel inceleme
içinden **Yüzey taban renkleri** görünümünü seç. Bu görünüm dosyada kayıtlı renklerin nötr
ağa nasıl dağıldığını ve bir yüzey seçtiğinde diğerleri solukken nerede kaldığını gösterir.
Listede her yüzeyin örneklenen ve kaynak üçgen sayısı, doğrusal RGB, pürüzlülük ve metalik katsayıları okunabilir; son iki değer ışık hesabına
uygulanmaz. Desteklenen RGB köşe renkleri taban renkle birleştirilir. Doku, desteklenmeyen köşe rengi,
saydamlık veya desteklenmeyen malzeme varsa sahte bir renk
önizlemesi açılmaz. Tel kafes kullanılabilir. CPU çizim sınırını aşarsan uzaklaştır.
Hiçbir kaynak dosya, malzeme veya üretim onayı değişmez. Doğal cilt, saç, kaplama ve görsel
kalite yine ayrı Blender/Godot incelemesinde değerlendirilir.
