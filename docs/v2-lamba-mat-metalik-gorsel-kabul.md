# ES-026: Aynı görünüşte mat ve metalik lamba

Aynı mavi masa lambasına **Lambanın dış yüzeyini mat yap** ve **Lambanın dış yüzeyini metalik yap** komutları ayrı ayrı uygulanır. Yerel tasarım ve GLB aktarımı kullanılır. Bağımsız GLB okuyucusu iki dosyada altı ağın köşelerini, normallerini, üçgen dizinlerini, dünya dönüşümlerini ve temel rengini karşılaştırır. Yalnız abajur, gövde ve tabandaki pürüzlülük/metalik çifti değişir: mat için 0,82/0; metalik için 0,26/0,83.

## İsteğe bağlı görsel doğrulama

Blender uygulamanın bir parçası değildir; AURA ve GitHub CI onu çalıştırmaz. Yalnız aşağıdaki komutların ürettiği yerel örnekleri kullan; kullanıcı dosyasını bu yordamla açma. Depodaki `aura-ui` dizininden:

```sh
export RDIR="$(mktemp -d)"
node --disable-warning=ExperimentalWarning --experimental-strip-types --input-type=module -e '
import {writeFile} from "node:fs/promises";
import {makeLampFinishPair} from "./benchmarks/lamp-finish-pair.mjs";
const {matte,metal}=await makeLampFinishPair();
for (const [variant,data] of [["matte",matte],["metal",metal]])
  await writeFile(process.env.RDIR+"/"+variant+".glb",new Uint8Array(data));
'
mkdir -p "$RDIR/config"
XDG_CONFIG_HOME="$RDIR/config" blender --background --factory-startup --disable-autoexec \
  --python-exit-code 1 --python benchmarks/lamp-finish-render.py -- "$RDIR"
```

Blender 4.3.2, Cycles CPU, 192 × 192, 32 örnek. İçe aktarılan malzeme gölgelendiricileri değiştirilmedi. Kamera, dünya, iki alan ışığı ve pozlama aynı. Saydam silüet birebir aynı ve model görüntü kenarına taşmıyor. 6.389 tam opak pikselin 5.103’ünde RGB kanallarından en az biri 0,04 eşiğinden fazla değişti. Bu, aynı kamera altında yerel GLB malzemelerinin görsel olarak ayrıldığını gösterir; fiziksel malzeme kalibrasyonu, AURA WebGL çıktısıyla eşdeğerlik, gerçek Windows/GPU ya da performans sonucu değildir.

Otomatik arayüz testi yalnız GLB verisini yeniden açar. İki bağımsız render ayrıca üretildiğinden, ES-026 Node kıyasının otomatik geçiş sayısına eklenmez.
