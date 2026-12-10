# Derin’in dil görünürlüğünü aynı karede karşılaştırma

Bu tanı tek, özgün Derin karakterinin ağız denemesine özeldir. Ağız çevresindeki her
renk farkı doğrudan dil değildir: Dil küçüldüğünde daha önce örtülü iç yüzey
görünür. Yalnızca daha az renkli alan olması, daha gerçekçi bir sonuç demek değildir.

## Girdi

Kamera ve ışık konumu, görüntü boyutu, poz, renk yönetimi ve sahne sabit tutulur.
Önden ve iki üç çeyrek açıdan; nötr, hafif açık, konuşma ve tam açık pozlar için
dört adet 850 × 890 Godot karesi alınır. Dil gizleme işlemi yalnız ayrı tanı
çekiminde yapılır, modele yazılmaz. Dosya adları örneğin
`quarter-speech-once-acik.png`, `quarter-speech-once-gizli.png`,
`quarter-speech-sonra-acik.png` ve `quarter-speech-sonra-gizli.png` olur.

Elle seçilmiş klasörde yalnız bu 48 PNG ve `derin-dil-kare-izleri.json` bulunur.
Liste `surum: 1`, `profil: "derin-dil-gorunurluk-kontrolu-1"`,
`karakter: "derin-kurgu"`, `once_glb_sha256`, `sonra_glb_sha256` ve
`kare_izleri` alanlarını taşır. `kare_izleri` tablosunda her `ACI-POZ`
için `once-acik`, `once-gizli`, `sonra-acik`, `sonra-gizli` adları ve
SHA-256 izleri bulunur. Bu profil önceki model olarak yalnız kaydı sabit
Derin cilt adayını kabul eder; sonraki modelin izi beyan edilir.

```text
python core/scripts/story_actor_derin_tongue_attribution.py --kareler SECILEN_KLASOR --liste-izi DENETLENEN_LISTENIN_SHA256_IZI
```

## Çıktının anlamı

- Dil gizliyken alttaki RGB pikseller birebir eşleşmiyorsa ölçüm iptal edilir.
- Dilin önceki ve sonraki kapsaması sabit iki kanal basamağı eşiğiyle ayrı ölçülür.
  Örtüşen alan, ilk defa açılan yüzey ve yeni örtülen yüzey birbirine karışmaz.
- Yeni açılan yüzeyin parlaklığı, gizli kontrol karesinden alınan göreli RGB
  parlaklığıdır; fiziksel aydınlık ölçümü veya yansıma/kusur teşhisi değildir.
- Nötr farkı bir piksel bile olsa ayrıca işaretlenir. Bu koşul ve dil alanı
  dışındaki ham farklar raporlanır; sonucun kabul edilmesi otomatik değildir.

Çıktı standart çıktıda JSON’dur. Nötr sonuç, görsel kalite, model ve kamera
kökeni ayrı kanıtlardır. Komut bir Blender/Godot süreci veya ağı başlatmaz,
modeli yüklemez ya da değiştirmez ve üretim izni vermez.
