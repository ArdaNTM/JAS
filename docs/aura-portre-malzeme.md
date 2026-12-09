# Portre Atölyesi: bağımsız malzeme karşılaştırması

Ortak kadrajdaki görüntülerin değişmesi, pigmentin değiştiği anlamına
gelmez. Yüz biçimi, ışık gölgesi, saç örtmesi veya yeni bir poz da aynı
görüntüyü değiştirebilir. Bu yerel araç o ayrımı açık bırakır: iki
onaylanmış sürümün kendi GLB malzemelerini Blender'a getirir ve aynı
nötr numune küresinde işler. Ayrı derinlik, siluet ve ortak portre
makbuzları değişmez.

## Kullanım

Önce cift-uret ile aynı özgün karakter ve aynı öykünün iki sürümüne ait
[ortak kadraj makbuzunu](aura-portre-ortak-kadraj.md) al. İki kaynak
paketini ve öykünün tam dosyasını sakla.

    python core/scripts/story_portrait_review_sheets.py malzeme-uret \
      --cift ortak-portre --cift-onayi ORTAK_PORTRE_SHA256 \
      --once-paket onceki-natif-paket --sonra-paket sonraki-natif-paket \
      --oyku onayli-oyku.json --cikti yeni-malzeme-raporu

Makbuzun yazdırılan SHA-256 izini sakla. Yerel malzeme-inceleme.html
dosyası tarayıcıda açılabilir. Çevrimdışı doğrulama Blender açmadan
onaylı çift ve aynı kaynak GLB'ler üzerinden çalışır:

    python core/scripts/story_portrait_review_sheets.py malzeme-dogrula \
      --cift ortak-portre --cift-onayi ORTAK_PORTRE_SHA256 \
      --once-paket onceki-natif-paket --sonra-paket sonraki-natif-paket \
      --oyku onayli-oyku.json --inceleme yeni-malzeme-raporu \
      --rapor-onayi MALZEME_RAPORU_SHA256

## Hangi sonucu okuyorum?

- Yüz teni, ana saç yüzeyi, kaş, göz kapağı, iris pigmenti, iki dudak ve
  kulak içi için yalnızca karaktere bağlı, tek opak sabit GLB PBR
  malzemesi desteklenir. Işık/saydamlık/doku ya da birden fazla malzeme
  bulunduğunda araç onu başarı gibi göstermez. Saç tutamları ve gömülü
  olmayan veya Blender'a özel malzemeler inceleme kapsamında değildir.
- Birinci kanıt taşınabilir GLB'nin doğrusal taban renk, pürüzlülük ve
  metaliklik katsayılarıdır. Üretimde Blender bu değerleri bağımsız
  olarak gerçekten içe aktarılan bağlı materyalden okur ve izlerini
  karşılaştırır. Renk ve katsayılar 1/1.000.000 birimde sabitlenir.
- İkinci kanıt aynı 16 örnekli CPU ışık düzeneğinde alınan 16 gerçek
  Blender PNG karesidir. Merkezde 64×64 pikseller karşılaştırılır. Kanal
  farkı 8 bit RGB'dir, algısal renk farkı, mikron, fotoğraf doğruluğu
  veya gerçek kişiye/oyun kalitesine eşdeğerlik değildir.
- Ayrı SHA-256 ile onaylı rapor ve her görüntü yeniden okunur. Görüntü
  sayaçları rapora güvenmeden PNG'lerden tekrar hesaplanır; taşınabilir
  katsayılar gerçek onaylı GLB kaynaklarından yeniden çıkarılır. Bu
  çevrimdışı denetim ışık sahnesini tekrar işlemez ve imzalı otorite
  sertifikası değildir.
- En çok 16 sabit 128×128 RGB görüntü, her dosya için 96.000 bayt
  sınırı, Blender için 150 saniye sınırı. Bir ürün hesabı, ağ bağlantısı,
  ses/kamera, model sağlayıcısı, içe aktarılan betik veya kullanıcıya özel
  eklenti gerektirmez. Özgün düzenlenebilir Blender dosyaları açılmaz ve
  kaynaklar/çift değiştirilmez.

Natif bütünleşik kontrolü ayrıca çalıştırmak için:

    AURA_RUN_PORTRE_MALZEME_BLENDER=1 python -m pytest -q \
      core/tests/test_story_portrait_review_sheets_material.py
