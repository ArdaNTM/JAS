# Derin’in ayrık Godot incelemesinde mimik denetimi

Bu, AURA'dan kendiliğinden açılan bir iş değildir. Yalnız kesin olarak
incelenmiş Derin tesliminde **elle** açılır. Çalışan örnek Linux'ta
kurulu Godot ile doğrulandı. Kullanıcının ekranındaki görüntü, Windows ve
grafik sürücüleri bu başsız sınamada doğrulanmadı.

## Başlat

Önce üç dosyalı ayrık incelemeyi
[`story_actor_godot_preview.py`](../core/scripts/story_actor_godot_preview.py)
ile hazırla. Bu klasörü Godot düzenleyicisine proje olarak eklemeye gerek
yok. Aynı inceleme planının SHA-256 izini ve kullanılacak yerel Godot
resmî kurulu ikilisinin SHA-256 izini ayrı doğrula. İki iz farklı dosyalara aittir.

    python -B core/scripts/story_actor_review_launch.py \
      --ayrik AYRIK_INCELEME_KLASORU --onay INCELEME_PLANI_SHA256 \
      --godot MUTLAK_GODOT_IKILISI --motor-onayi GODOT_IKILISI_SHA256

Godot komut yolu bir bağlantıysa kurulu gerçek ikiliyi seç. Bu komut
Godot indirmez veya kurmaz, düzenleyici ya da mevcut oyunu açmaz ve onay
kimliği üretmez. Onaylı klasör üç etkisiz dosyasıyla aynı kalır. Geçici
inceleme kökü ve yerel motor ayarları kaynak klasörden ayrıdır; işlem
bitince kaldırılır. İlk taraf inceleme betiğinin tam izi de çalıştırmadan önce kontrol edilir. Ses aygıtı açılmaz.

## İncele

Önden veya sol üç çeyrek bakışı seç. Sol/sağ yanak kısma, sol/sağ göz
kırpma, çene açma ve sol/sağ gülümseme değerleri birbirinden bağımsızdır.
Yedi değerin her biri yüzde 0–45 aralığındadır. **Nötr mimiğe dön**,
geçici ağırlıkların tamamını ilk konuma getirir. Açıyı değiştirmek
değerleri değiştirmez. Kapatmak, bir dosya yazmadan geçici incelemeyi
bitirir. Bu araç yeni bir yüz, kemik, animasyon klibi veya oynanabilir
sahne üretmez.

Aynı komuta `--kanit` eklenirse pencere yerine başsız yerel Godot
denetimi çalışır. Denetim gerçek yedi kaydırıcının sinyallerini, ayrı
sağ/sol köşe bölgelerini, nötre dönüşü ve iki kamera açısından gerçek
yüz bölgesinin izdüşümünü ölçer. Bu ölçüm, görsel beğeni veya fiziksel
ekran doğrulaması değildir.

## İki ifadeyi aynı kadrajda karşılaştır

Mimikleri ayarla ve **A’ya al** ile ilk ifadeyi sakla. Yeni ifadeyi
**B’ye al** ile ikinci yuvaya koy. Her yuva yedi ağırlığı birlikte
hatırlar; birini uygulamak tek bir geri alma adımıdır. **Karışımı
geçici göster** açıya dokunmadan iki ifade arasında bakmanı sağlar.
Sol uç A, sağ uç B’dir. Geçici karşılaştırmayı kapatınca son uygulanan
ifadeye dönersin. Geçmişe yalnız **Bu karışımı uygula** seçilince bir
adım eklenir.

**Geri al** ve **Yinele** son 24 mimik değişikliğini tutar. Bir
kaydırıcıyı baştan sona bir kez sürüklemek tek değişikliktir. Yeni bir
mimik düzenlemesi eski yineleme dalını kaldırır. Bir yuvayı unutmak,
geçmişi değiştirmez. Yuvalar ve geçmiş yalnız bu pencerenin belleğindedir,
dosyaya yazılmaz ve bir sonraki açılışta geri gelmez.

Yerel `--kanit` denetimi, iki ayrı bileşim arasındaki orta pozun
gerçek Godot köşelerini karşılaştırır; geçici önizleme, geri alma ve
yineleme sırasında aynı köşelerin doğru ifadeye döndüğünü test eder.

## Aynı ifadeyi iki yakın açıdan gör

**Yan yana iki açı göster** seçildiğinde Derin’in aynı yerel modeli
hem önden hem sol üç çeyrekten görünür. **Yüz**, **Gözler** ve
**Ağız** kadrajları iki görünüm için birlikte ayarlanır.
Yakınlık, ağız ve göz küreleri dahil mevcut modeldeki işlenmiş
bölgelerden ölçülür. İki görünüm aynı modeli ve aynı ışıkları kullanır.

**Düzenlenen ifade**, **Nötr**, **A’daki ifade** veya **B’deki ifade**
seçimi yalnız bu iki görünümü değiştirir. Kaydırıcılar ve geçmiş
düzenlediğin ifadede kalır. Boş A veya B yuvası seçilemez.
İki açıyı kapatınca ilk tek kamera ve düzenlediğin ifade geri gelir;
varsa geri alma ve yineleme adımın durduğu yerde kalır.

Çene açılırken modeldeki mevcut diş ve dil biçimleri de çeneyi
izler; göz kırpma, aynı taraftaki mevcut kirpik biçimini çalıştırır.
Bunun için yeni model, kemik veya animasyon oluşturulmaz. İnceleme
bir görsel, oyun sahnesi ya da model dosyası dışa aktarmaz.
Başsız yerel denetim iki gerçek kamera izdüşümünü, bağlı ağız ve
kirpik köşelerini ve düzenlenen ifadeye dönüşü ölçer; fiziksel ekranda
görsel kalite onayı vermez.

### İsteğe bağlı göz malzemesi karşılaştırması

Ayrı hazırlanmış `derin-goz-denemesi.glb` dosyasını, mevcut açma komutuna
`--optik-deneme AYRI_KLASOR/derin-goz-denemesi.glb` ekleyerek seçebilirsin.
Bu dosyayı üç yapraklı ayrık inceleme paketine kopyalama. Tam SHA-256 izi
ve boyutu doğrulanmayan dosya motor açılmadan reddedilir. Dosya belirtilmezse
önceki inceleme aynen açılır ve göz menüsü görünmez.

Dosyayı seçsen bile açılışta **Özgün göz** gösterilir. Ayrı kahverengi iris
denemesini yalnız **Göz malzemesini karşılaştır** menüsünden seçebilirsin.
Özgün modele geri dönmek aynı göz ağına döner; kamera konumu, ışık,
açık mimikler, ikinci görünen açı, geri alma ve kayıt yuvaları değişmez.
Kornea deneme sırasında pasiftir, özel bir gölgelendirici etkinleşmez.
Bu adım model, AURA varsayılanı veya oyun dosyalarına yazmaz.
