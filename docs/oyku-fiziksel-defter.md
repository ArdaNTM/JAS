# Fiziksel gözlem defteri

Sürüm 4–7 ayrı paket rotalarında, yerel gözlem olarak onaylanmış **Defter**
noktalarına düzenlenebilir bir sehpa ve menteşeli defter eklenebilir. Bu
seçim gözlemin yerini, kişisini, metnini, sırasını veya rota kararını
değiştirmez. Numaralar tam paket dilimine bağlıdır; aynı odanın başka
paketteki kopyası ayrı bir noktadır.

1. Öykü stüdyosunda Godot teslim makbuzunu ve asıl teslim izini doğrula.
2. Ayrı rotayı incele, indir ve saklanan rota izini not al.
3. **Fiziksel defter dekoru** alanında mevcut defterleri seç. Kaplama
   olarak ceviz, meşe veya petrol rengini; kapak için 35–80 derece
   aralığında tam açıyı seç. Ayrı dekor dosyasını inceleyip indir.
4. Kurulu yerel Blender ve Godot ile aynı teslimde ayrı bir deneme
   klasörü hazırla. İndirmek Blender’ı veya Godot’u başlatmaz.

```text
python core/scripts/story_project_connector.py goster --calisma PROJE --teslim-onayi TESLIM_IZI --plan ROTA.json --defter-dekoru DEKOR.json
python core/scripts/story_project_connector.py uret --calisma PROJE --teslim-onayi TESLIM_IZI --plan ROTA.json --onay ROTA_IZI --defter-dekoru DEKOR.json --dekor-onayi DEKOR_IZI --cikti YENI_KLASOR
```

Her seçili fiziksel defter için yeni projenin `dekor-kaynaklari`
klasöründe ayrı bir Blender dosyası ve kapalı pozda GLB; `dekorlar`
klasöründe ayrı bir Godot PackedScene kaynağı bulunur. Blender’da 1. kare
kapalı, 20. kare gözden geçirilmiş açık kapaktır; sayfalar kendi
parçaları olarak düzenlenebilir. Oyun onaylı ve sınırlandırılmış GLB
baytlarını kullanır, Blender dosyasını çalıştırmaz. Düzenlenmiş bir
çıktıyı eski onayla oyuna döndürmeye çalışmak yerine yeni üretim
gerekir.

Godot’ta **E** yalnız sıradaki onaylı gözleme ulaştığında defteri açar.
Kapak o ziyarette açık kalır, başka pakete taşınmaz ve odaya yeniden
girildiğinde kapalı başlar. Fiziksel dekorlu çıktı aynı asıl rota için
dekor onayı olmayan eski oyunun yerel varış kaydını devralmaz. Bu
özellik yeni bir rota türü, yeni bir karar ya da genel 3B dosyası
yükleyicisi değildir.
