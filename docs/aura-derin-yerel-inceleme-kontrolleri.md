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
