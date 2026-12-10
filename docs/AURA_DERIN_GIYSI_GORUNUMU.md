# Derin’in iki giysi yüzeyi: yerel GLB düzeltmesi

Derin’in önceki GLB’sinde ayakkabı ve giysi, tamamen opak renk atlaslarına
rağmen saydam yüzey gibi sıralanıyordu. Önden çekilen testte ayakkabının
bilek yanında görünür boşluk kalıyordu; giysinin etek kenarında da yer yer
yanlış katman görülüyordu. Bu düzenleme yalnız o iki bilinen malzemenin
`BLEND` kipini `OPAQUE` yapar. Saç, cilt, göz, dil, diş, kirpik, doku,
geometri, ağırlık, mimik ve ışık aynı kalır. Dil için sınanan opak çizim
alternatifi ayrı pembe katmanı büyüttüğü için bu değişikliğe dahil edilmedi.

## Ayrı yerel çıktı

Sabit kaynak Derin paketinin bulunduğu dizini kullan. Farklı ve boş bir
çıktı dizinini kendin oluştur. Komut eski dosyaları değiştirmez:

```text
python core/scripts/derive_derin_opaque_clothing.py --onceki /kaynak/karakter.glb --onceki-inceleme /kaynak/aura-karakter-yerel-inceleme.json --cikti-klasoru /ayri-bos-klasor
```

`--onceki-inceleme` verilirse eski bildirimin gerçek izi denetlenir ve
yalnız yeni GLB’nin boyutu ile izi değiştirilerek ayrı bir bildirim
üretilir. Kaynak Blender dosyası, öykü ve nötr portre aynıdır. Eski
açı/ifade bildirimleri eski teslimi işaret etmeye devam eder; bunlara
kendiliğinden yeni bir kapsam verilmez.

AURA’da Görüntü Stüdyosu → Portre Atölyesi → Derin → Yerel teslim akışında
çıktı bildirimini ve komutun gösterdiği tam izi seç. Önceki paketin
`karakter.blend`, `karakter.png` ile yeni `karakter.glb` dosyasını
doğrula. **Derin’i 3B olarak incele** ve ardından **Tüm karakter** seç.
Önceki onaylı GLB hâlâ kendi bildirimiyle açılabilir. İki teslimin
bildirim ve model izleri birbirine karıştırılamaz. AURA başka uygulama açmaz,
yüklemez, kaydetmez veya Blender’ı çalıştırmaz; önizleme bellekte kalır.

## Motor doğrulaması

```text
godot --headless --path core/scripts/story_actor_clothing --script verify_import.gd -- /kaynak/karakter.glb /ayri-bos-klasor/karakter.glb
```

Godot iki sabit GLB’nin aynı doğrulanmış baytlarını bellekten içe alır.
53 kemik ve 9 ağ, iskelet bağlantıları, yüzey dizileri, mimik dizileri,
doku ve diğer malzeme değerleri eşleşmeli. Sadece iki çizim kipi
değişebilir. Bu, Godot’ta donanım üzerinde çizim veya hız ölçümü değildir.
Ayrıca Chromium yazılım çizicisinde ön, üç çeyrek ve tam beden kareleri
kontrol edildi. Değişen çizim komutu/üçgen sayısı gerçek donanımda süre
ölçümü sayılmaz.

Bu onarım portreye yüz anatomisi veya cilt ayrıntısı eklemez. Tek başına
hedeflenen karakter gerçekçiliğini, daha hızlı sesi veya üretim yetkisini
doğrulamaz.
