# Derin’in iki yerel ifadesini karşılaştırma

Ağız hareketi değişebilir ama nötr portre aynı kalabilir. Bu yüzden
nötr portreyi değiştirmeden önceki ve yeni ifade karesini karşılaştır.
Tek özgün Derin rolü ve aynı seçili öyküyle sınırlıdır. Yeni bir
karakter üretmez veya bağımsız GLB’yi çalıştırmaz.

## AURA’da

1. Portre atölyesinde **Bir karakterin yerel teslimini incele**
   bölümünden seçili yeni Derin teslimini doğrula. AURA önce
   Blender/GLB/PNG dosyalarının kayıtlı izini denetler.
2. **Önceki ve yeni ifadeyi karşılaştır** bölümünde ayrı kaydedilen
   `aura-derin-ifade-karsilastirma.json` dosyasını ve izini seç.
3. Karşılaştırma paketindeki üç PNG’yi ayrı yerlerine koy:
   `onceki/karakter.png`, `onceki/ifade.png`,
   `sonraki/ifade.png`. Nötr görüntünün seçili teslimdeki nötr
   piksellerle aynı, iki ifade karesinin de hem nötrden hem
   birbirinden farklı olması gerekir. Dosyalar eşsiz izlerle denetlenir.
4. Birini veya ikisini göster. Yakınlaştırma ve iki eksendeki
   kaydırma iki kareye birlikte uygulanır. Çift tıklama bir noktaya
   yaklaştırır; kadraj odaktayken yön tuşları kaydırır.
   Eş kadraj, aydınlatma, kamera veya ifade açısı garantisi yoktur.

Bu bölüm dosya yüklemez, kamera/mikrofon açmaz ve 3B model
üretmez. İfade seçimi değiştiğinde önceki yakın plan ve geç kalan
okumalar kapanır. Görüntülerin izi, telif veya üretim onayı değildir.

## Ayrı yerel hazırlama

Her teslimden gelen `ifade.png` için sabit ifade bildirimini,
seçili yerel teslimin izini ve ayrıca kaydedilen ifade PNG izini
kullanarak `core/scripts/story_actor_expression_pair_receipt.py ifade --help`
ile hazırla. Bildirimi ayrı boş bir klasöre yazar; dosyayı açmak
yerine piksel ve SHA-256 kapsamını ölçer.

`core/scripts/story_actor_expression_pair_receipt.py karsilastir --help`
iki teslim, iki ifade bildirimi ve aynı öykü için bir sabit
karşılaştırma bildirimi yazar. `denetle` aynı kaynakları yeniden
okuyup bu bağı sınar. `paket` önceki nötr ve iki ifade PNG’sini,
sabit bildirimi ve izini birlikte ayrı bir ZIP’e kopyalar. Önceki
ve yeni Blender/GLB dosyalarını arşive koymaz. Kaynakların üzerine
yazmaz; son okumada değişmiş bir dosyadan paket hazırlamaz.

## Gerçek dosyalarla yazılım doğrulaması

Özgün kurgusal Derin’in nötr pikselleri iki teslimde aynı;
yerel Blender ifade kareleri farklı. Chromium’da gerçek PNG’ler
iki ekran boyutunda çözülür. Kaynak değişimi, aynı piksellerin
başka PNG baytlarıyla tekrar seçilmesi, yanlış rol/iz ve geç
dosya okuması ayrıca sınanır. Bu test gerçek cihaz, kalite
kabulü ya da aynı kamera ispatı değildir.
