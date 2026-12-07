# AURA V2 · Oyuncak robot ön görünümü (ES-027)

Bu isteğe bağlı görsel kabul, AURA’nın Türkçe “Bir mavi oyuncak robot tasarla” komutundan üretilen
özgün örneğin gerçek GLB çıktısını bağımsız olarak Blender’a alır. AURA WebGL ekranı,
gerçek Windows/GPU performansı ve kullanıcı dosyaları bu ölçümün kapsamında değildir.
Node varsayılan çalıştırıcısında ES-027 hâlâ ayrı bir üretim-girişi denemesidir;
aşağıdaki görsel sonuçlar otomatik Node görev sayısına eklenmez.

## Üretilen kanıt

Blender 4.3.2 Cycles CPU, 192 × 192, 32 örnek, tohum 27. Dik kameranın hedefi
(0, 0, 0,38), konumu (0, −5, 0,38), ölçeği 3,2 model birimi. Gerçek GLB’den
yeniden açılan 22 ağın beş ana parçası da kadraj içinde kaldı. Görüntüde en
dar dikey kenar boşluğu %9,7; 2,0 birime daraltılan kontrol kadrajı aynı
ağları kırptı. Her iki ışık koşulunda silüet aynıydı (4.947 tam opak piksel).

| Parça | Yalnızken kapsadığı merkez | Önde kalan merkez | Ana ışık merkezi örtülen | Dolguyla aydınlanan |
| --- | ---: | ---: | ---: | ---: |
| Baş | 1.509 | 1.509 | 160 | 160 |
| Gövde | 2.430 | 2.364 | 189 | 187 |
| Bacaklar | 978 | 978 | 0 | 0 |
| Sol kol | 449 | 444 | 12 | 11 |
| Sağ kol | 449 | 444 | 136 | 136 |

İlk iki sütun 192 × 192 piksel merkezlerinden gönderilen geometrik ışınlardır;
aralarındaki 76 örnek başka bir parçanın arkasında kalır. Son iki sütun yalnız
öne düşen ve iki görüntüde tam opak olan örneklerde ölçülür. Ana ışığın
merkezine giden ışını geometri kesiyorsa örnek örtülü sayılır; bu, alan ışığının
tamamının engellendiği iddiası değildir. Dolgu açık görüntüde parlaklığı 0,035’ten
fazla artan bu tür 494 örnek saptandı. Ana ışık 220 W, disk boyutu 0,75;
dolgu 0 veya 100 W, disk boyutu 1,25; dünya ışık şiddeti 0,03.
Bu karşılaştırma ışıkla aydınlanan ayrıntıları, kameradan geometrik olarak
örtülen ayrıntılardan ayırır. Kamera ve tüm ışık konumları JSON raporuna yazılır.

## Yerelde yeniden çalıştırma

Aşağıdaki komutlar `aura-ui` dizininden çalıştırılır. Blender 4.3.2 isteğe
bağlıdır, AURA’nın çalışma zamanına eklenmez ve kendiliğinden başlatılmaz.
Yalnız yardımcı betiğin yepyeni geçici dizinde ürettiği yerel GLB’yi kullanın.

```bash
output=$(node --disable-warning=ExperimentalWarning --experimental-strip-types   benchmarks/toy-front-view-fixture.mjs)
XDG_CONFIG_HOME="$(mktemp -d)" blender --background --factory-startup --disable-autoexec   --python-exit-code 1 --python benchmarks/toy-front-view-render.py -- "$output"
printf '%s\n' "$output"
```

Dizin, gerçek GLB’yi, iki PNG’yi ve `es027-sonuc.json` ölçüm kaydını içerir.
PNG’ler ve JSON repoya eklenmez; gözlem örneğe ve belirtilen renderer’a aittir.
