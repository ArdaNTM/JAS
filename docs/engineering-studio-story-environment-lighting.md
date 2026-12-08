# Öykü mekânlarında düzenlenebilir ışık ve iki kamera

Ayrıntılı mekâna gündüz, akşam veya gece ışığı eklenebilir. Dış mekânlarda
yönlü ışık, iç atölyede kapıdan gelen geniş ışık kullanılır. Her yerde konumu
düzenlenebilir iki görünür lamba vardır. Işık profili, kamera konumunu
değiştirmez: aynı planı farklı ışıkta karşılaştırabilirsin. Kamera ve
lambaların tamamı Blender çalışma dosyasında düzenlenebilir.

Her mekân için genel ve ayrıntı kamerasından iki 720×480 PNG çıkar.
Genel kare mekânın tamamını, ayrıntı karesi avluda duyuru panosunu,
atölyede tezgâhı ve çatıda bitkileri inceler. Karelerin dosya adı, kamerası,
boyutu ve SHA-256 izi manifest.json içindeki local_scene_review alanında.
Oyun için olan GLB geometriyi, gömülü dokuları ve karakter başlangıç
konumlarını korur; inceleme lambaları ve kameraları GLB'ye eklenmez.
PNG'deki ışık Godot sahnesine kendiliğinden aktarılmaz.

    python core/scripts/story_narrative_review.py uret --plan plan.json --onay INCELEDIGIN_SHA256 --cikti gece-sahnesi --ayrintili-mekan --sahne-isigi gece

Diğer seçenekler gunduz ve aksam. Işık bayrağı verilmezse önceki
çıktı korunur ve PNG oluşturulmaz. İşlem yerel Blender CPU render'ı yapar;
birkaç mekânda kısa bir derlemeden daha uzun sürebilir. Başarısız bir
çalışma eksik klasör bırakabilir. Manifest yazılmadan biten klasör,
tamamlanmış paket değildir.

İki profil aynı onaylı planla üretildikten sonra:

    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_story_environment_lighting.py -- gunduz-sahnesi gece-sahnesi

Test, Blender dosyalarını yeniden açar; düzenlenebilir lambaları ve iki
kamerayı, PNG boyutları ve izlerini, iki kameranın farklı görüntülerini
ve ölçülebilir gündüz/gece farkını doğrular. İki profil arasında GLB içeriği
ve başlangıç noktaları birebir aynı kalır. Bu, yerel sanat önizlemesidir;
fotogerçekçilik, oyun içi hazır ışık veya donanım performansı iddiası değildir.
