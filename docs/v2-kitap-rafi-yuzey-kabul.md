# Kitap rafının düz ve dokulu yüzeyi

Görüntü panelinde **Kutulu kitap rafı parçalarını düzenle** bölümünü aç ve **Aynı görünüşte iki yüzeyi karşılaştır** seçeneğini işaretle. İki çizim aynı montajı, ön görünüşü ve ölçeği kullanır. Düz yüzey varsayılandır. **GLB yüzeyi** seçimi yalnızca bir sonraki açık dışa aktarma işlemini etkiler. Karşılaştırma kendiliğinden dosya indirmez. Gizlenen veya kapanan panelde bekleyen indirme iptal edilir.

Yerel, özgün 16 × 2 RGBA damar deseni GLB içine tek PNG olarak gömülür; ağ erişimi veya ek varlık gerektirmez. İki çıktı aynı parça kimliklerini, dönüşümleri, üçgen dizinlerini, köşe konumlarını ve doku koordinatlarını taşır. Otomatik test bunu altı parçalı ilk montajda ve orta rafın çıkarıldığı beş parçalı montajda ayrı ayrı doğrular. Testte yalnızca tarayıcının PNG kodlayıcısı taklit edilir.

## ES-029 görsel kanıtı (ayrı, isteğe bağlı)

Aşağıdaki yerel sınama yalnızca bu depodaki özgün maket için tasarlandı. AURA veya GitHub CI Blender başlatmaz; uygulamanın Blender gereksinimi yoktur. Depodaki `aura-ui` dizininden:

```sh
export RDIR="$(mktemp -d)"
node --disable-warning=ExperimentalWarning --experimental-strip-types --input-type=module -e '
import {writeFile} from "node:fs/promises";
import {checkBookshelfSurfacePair} from "./benchmarks/bookshelf-surface-evidence.mjs";
const {flat,grain}=await checkBookshelfSurfacePair();
for (const [variant,data] of [["flat",flat],["grain",grain]])
  await writeFile(process.env.RDIR+"/"+variant+".glb",new Uint8Array(data));
'
mkdir -p "$RDIR/config"
XDG_CONFIG_HOME="$RDIR/config" blender --background --factory-startup --disable-autoexec \
  --python-exit-code 1 --python benchmarks/bookshelf-surface-render.py -- "$RDIR"
```

Blender 4.3.2 ile her iki GLB yeniden açılıp aynı önden kamera pozunda 192 × 192 temel renk görüntüsü alındı. Saydam silüet pikselleri birebir aynı; 6.083 opak pikselin 5.880’inde renk farkı eşiği aşıldı. AURA içindeki iki ön görünüş açıklayıcı çizimdir, fiziksel aydınlatma veya tarayıcı GPU doğrulaması değildir. Görsel kanıt, Node kıyasındaki otomatik sayaçtan ayrı tutulur. Gerçek Windows tarayıcısında önizleme ve GLB indirme bekliyor.
