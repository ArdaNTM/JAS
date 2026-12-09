# Peron duvarı kaplaması

AURA'da **Görüntü stüdyosu → Öykü ve karakter kadrosu → Çok paketli proje kadrosu**
içinde gerçek Godot teslimini önce eşleştir. **Peron kaplamasını tasarla** ile o teslimdeki
bir giriş mekânını seç. Kesit (oyma ve kakma veya kabartma yiv), yüzey (çini, meşe veya
bazalt), genişlik, yükseklik ve göz sayısını düzenle. Çizim ölçülü bir ön görünüştür;
gerçek ışıklı render veya oyunun kendisi değildir. Ekrandaki taralı bölüm korunur.

**Kaplama dosyasını incele** ve ekrandaki iki izi kaydet. Onay kutusu yalnızca bu
plan dosyasının indirilmesine izin verir. Düzenleme veya başka mekân seçme eski
onayı geçersiz kılar. İndirilen planı aynı teslimde yeniden açabilirsin; eski onay
otomatik taşınmaz. Dosya tarayıcıdan gönderilmez ve Blender kendiliğinden açılmaz.

## Yerel üretim

Öykü paketi, tarayıcıda görülen **Paket dosyası**dır (örneğin `kadro-0001.json`);
ana proje öykü dosyasıyla karıştırılmamalıdır. Komutlar farklı iki SHA-256 kullanır:

```sh
python core/scripts/story_narrative_review.py goster --plan kadro-0001.json --peron-kaplama-plani peron-kaplama.json
python core/scripts/story_narrative_review.py uret --plan kadro-0001.json --onay OYKU_PAKETI_SHA --ayrintili-mekan --peron-kaplama-plani peron-kaplama.json --peron-kaplama-onayi KAPLAMA_SHA --cikti yeni-paket
```

Arkadaki özgün duvarı, gerçek kemeri, döşemeyi veya aktörlerin başlangıç noktasını
sökmeden tek mekânda düzenlenebilir Blender parçaları üretir: içi açık çerçeve,
girinti tabanı, bordür, ayrı kakmalar veya ayrı yükseltilmiş yivler ve dört
fiziksel yüzey değeri. Godot aynı meshleri ayrı parçalar olarak açar. Üretim
var olan paketin üzerine yazmaz. Yeni paketle yeni bir Godot teslimi ve rota
onayı gerekir; eski rota onayı kendiliğinden taşınmaz.

## Doğrulama

`core/tests/verify_story_station_trim.py` üç yerel Blender/Godot paketini
karşılaştırır: ayrıntılı kaynak oda, tarayıcıdan indirilmiş çini/oyma ve
meşe/yivli sürümler (`--fixture`, `--browser`, `--cikti`;
`--render` aynı kamera ve ışıkla görsel kanıt yazar). Gerçek oyun rotasının
iki dalı da yürütülür. Bu sürüm tek giriş duvarını kapsar; serbest sahne
düzenleyicisi veya canlı Windows kabulü değildir.
