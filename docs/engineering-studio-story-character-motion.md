# Öykü karakterine kendi hareketini yaz

Mevcut öykü karakterlerinden birinin **Selamlama**, **Bekleme** veya **Adım**
klibini düzenleyebilirsin. Örnek dosya
core/tests/fixtures/ipek-selamlama-hareketi.json: İpek taşıdığı saksı
çantasını indirmeden boş eliyle selam verir. Hareket yalnız İpek'e ve
seçilen klibe yazılır.

Plana karakter kimliğini, klip adını ve 3–12 ana kareyi yaz. Kareler 1'den
başlar ve 144'e kadar artar; zaman ölçeği saniyede 24 karedir. Her kare aynı
kemik listesini ve her kemik için X, Y, Z açılarını derece olarak içermeli.
İlk ve son kare nötr (0, 0, 0) olmalı. Yalnız mevcut gövde/uzuv kemikleri ve
bunların sınırlı açıları kabul edilir. Komutlar, yol adları veya dış varlıklar
hareket planına eklenmez.

    python core/scripts/story_narrative_review.py goster --plan plan.json --hareket-plani hareket.json
    python core/scripts/story_narrative_review.py uret --plan plan.json --onay OYKU_IZI --cikti kendi-sahnem --hareket-plani hareket.json --hareket-onayi HAREKET_IZI

Öykü ve hareket aynı dosya değildir; ayrı ayrı incele, iki SHA-256 izini ayrı
gir. Biri değişirse eski izle üretim başlamaz. Blender'da ana kare numaraları
ve düzenlenebilir eğriler korunur. GLB/Godot'ta hedef karakterin klipleri
sıfır saniyeden başlar; ana kare 1, saniye 0'dır. Aynı karakterin diğer
kliplerinde yalnızca başlangıç zamanı sıfırlanır; pozlar ve örnekler arası
süreler korunur. Diğer karakterlerin geometrisi, iskelet ağırlıkları ve
animasyon örnekleri değişmez; Blender aynı veri tamponlarını farklı sırada
birleştirebilir. Yeni paket hareketin
onay izini kaydeder. Hareket planı verilmezse önceki akış değişmez.

Bu, mevcut iskelet için sınırlı sayısal animasyon yazarlığıdır. Yüz
yakalama, sesle otomatik jest, ayak sabitleme, taşıma fiziği, çarpışma çözümü
veya keyfî Blender komutu değildir.

## Doğrulama

    python -m unittest discover -s core/tests -p test_story_motion_plan.py -v
    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_story_motion_plan_blender.py -- kendi-sahnem core/tests/fixtures/ipek-selamlama-hareketi.json hareket-kareleri
    python -B core/scripts/story_godot_export.py --paket kendi-sahnem --cikti kendi-godot
    godot --headless --path kendi-godot --script /tam/yol/verify_story_motion_plan_godot.gd -- /tam/yol/ipek-selamlama-hareketi.json

Blender testi, örnek İpek sahnesindeki izleri, ana kareleri, taşınan kol
ağını, diğer kolun sabit kaldığını ve nötr poza dönüşü ölçer; istenirse
iki CPU render karesi alır. Godot testi gerçek düzenlenebilir sahnede
aynı beş zamanda kemik açılarını ve klip süresini yeniden ölçer. Hareket
planı vermeden aynı öyküyü ayrı bir klasöre üretirsen, şu komut iki çıktıyı
da karşılaştırır:

    python core/tests/verify_story_motion_scope.py temel-paket kendi-sahnem
