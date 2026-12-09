# AURA: Aynı portreyi altı karede incele

Bu araç **üretim değil, yerel inceleme** yapar. Oyun öyküsünden daha önce
ürettiğin tek bir düzenlenebilir karakteri seçer. Fotoğraf kişisinden yüz
çıkarmaz, pozları kaydetmez, karaktere yeni ayrıntı eklemez.

## Hangi dosyalar?

- Daha önce hazırlanan Blender paket klasörü.
- Üretimden sonra kaydedilmiş **orijinal `manifest.json` SHA-256 izi**.
- Paketin kendi onaylı öyküsü; klasörde yoksa `--oyku` ile aynısını seç.
- Paket listesinde geçen bir karakter kimliği, örneğin `ipek`.
- Kurulu yerel Blender ve paket klasörünün dışında yeni, boş bir hedef adı.

Önce seçili girdileri denetle:

```text
python -B core/scripts/story_portrait_review_sheets.py goster --paket PAKET --karakter ipek --bildirim-onayi SHA256 --oyku OYKU.json
```

Ardından yalnız aynı girdilerle çalışma karelerini oluştur:

```text
python -B core/scripts/story_portrait_review_sheets.py uret --paket PAKET --karakter ipek --bildirim-onayi SHA256 --oyku OYKU.json --cikti YENI_KLASOR
```

Sabit ön, iki üç çeyrek, iki profil ve ön biçim ışığı karelerine
`portre-inceleme.html` veya `portre-levhasi.png` ile bak. İlk ve son kare
aynı kadraj: ışık değişir, yüz şekli veya kamera seçimi değişmez. Sağ ve sol
dosyaları ön kareye bakan kişinin yönüne göredir. (Kareler sakladığın **aynı**
GLB'nin görünümüdür; saç çizgisini, yüzün yandan çıkıntısını ve bağlı
parçaları kontrol etmek için geliştirme kanıtı, nihai oyun grafiği değildir.)

Çıktıyı taşımak için altı PNG, levha, HTML ve makbuzu birlikte sakla. Aracın
ekrana yazdığı inceleme makbuzu izine göre, Blender açmadan doğrula:

```text
python -B core/scripts/story_portrait_review_sheets.py dogrula --inceleme YENI_KLASOR --makbuz-onayi INCELEME_SHA256
```

## Sınırlar

- Kaynak pakete, ona bağlı .blend dosyasına veya öyküye yazılmaz. .blend
  dosyası baytlarıyla doğrulanır ama otomatik açılmaz; yalnız aynı bildirime
  bağlı, sınırlı, bağımsız GLB temiz Blender oturumuna aktarılır.
- Kendi ağ/malzeme verisini kullanan yerel AURA karakterleri desteklenir.
  Harici dosya veya doku isteyen, aşırı büyük ya da farklı kişi kimliğine
  bağlı varlıklar bu incelemeye alınmaz.
- Sabit 320×320 boyutta altı yerel kare; CPU ile en fazla 150 saniye.
  Uygulama ağ bağlantısı, bulut, aygıt, model kurulumu veya izin istemez.
- Makbuz eşleşmesi dosyanın değiştirilmediğini gösterir; portre kalitesini
  otomatik olarak onaylamaz. Düzenlemeyi asıl projedeki .blend üzerinde yap.

## Üretimden önce birden çok yüze ayrıntı seç

Öykü portre atölyesinde **Ayrıntılı yüz işçiliği** listesini aç. Burada
yalnız Sürüm 2 planına gerçekten eklenen portreler görünür. İstersen ad,
rol veya mekânla ara. Toplu değişiklik önce etkilediği adları gösterir;
onayladığında yalnız bu adlar taslağa eklenir veya çıkarılır. Aramayı
değiştirmek bekleyen toplu seçimi iptal eder. Daha büyük kadrolarda aynı
işlemi ayrı inceleme paketleri için yap; bir pakette en çok 25 özgün
karakter var diye toplam kadron kısaltılmaz.

Önce **Portre planını incele** ve ardından portre planı ile **Sürüm 3
üretim seçeneklerini** ayrı ayrı indir. Üç izi, öykü, portre ve üretim
seçenekleri için kaydet. Bu dosyaları indirmek Blender’ı başlatmaz ve
AURA’ya farklı karakterleri kendiliğinden üretme izni vermez.

```text
python -B core/scripts/story_narrative_review.py goster --plan OYKU.json --portre-plani PORTRE.json --portre-secenekleri SECENEK.json
```

Listelenen kişi ve izler doğruysa, aynı dosyaları ve üç tam onay izini
yerel üretimde birlikte kullan:

```text
python -B core/scripts/story_narrative_review.py uret --plan OYKU.json --onay OYKU_SHA256 --portre-plani PORTRE.json --portre-onayi PORTRE_SHA256 --portre-secenekleri SECENEK.json --portre-secenek-onayi SECENEK_SHA256 --cikti YENI_PAKET
```

Sürüm 3'ü aynı çağrıda eski tek kişilik `--yuz-isciligi` bayrağı ile
birleştirme. Bir seçeneği daha sonra değiştirmek için önce aynı yerel
öyküyü ve portre planını aç, portreyi incele ve **Yerel üretim
seçeneklerini taslağa aç**. Dosyanın izleri farklı bir planı gösteriyorsa
seçimler yüklenmez. Gerçek görsel sonuca Godot ve çalışma kareleriyle bak;
makbuzun eşleşmesi tek başına görsel kabul değildir.
