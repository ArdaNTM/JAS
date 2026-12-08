# Yerel karakter iskeleti ve Cycles kabulü

Bu iş akışı Blender içinde düzenlenebilen bir deformasyon iskeleti, üç animasyon ve yerel ışık/malzeme önizlemesi üretir. Dört dirsek/diz bölgesinin yüzeyi iki komşu kemiğe ağırlıklandırılır; yalnızca birleştirilmiş sert kollar değildir. Bu, bir stilize mankenin parametrik üretimidir; metinden organik karakter, retopoloji, Rigify uyumluluğu veya AAA kalite iddiası değildir.

## Çalıştırma

Blender 4.x, güvenilir yerel çalışma kopyası. Komut yeni bir çıktı dizini ister; var olan dizine yazmaz:

    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/scripts/create_deformable_character_blender.py -- --output aura-karakter-deneme --render

.blend iskeleti, ağırlıkları, düzenlenebilir materyalleri, kamerayı ve üç ışığı korur. GLB geometri, deformasyon iskeleti ve animasyon kliplerini taşır; Blender'a özel SSS'nin GLB'de yeniden davranacağı iddia edilmez. PNG isteğe bağlı Cycles CPU önizlemesidir. Denoise kapalıdır; böylece OIDN içermeyen Blender derlemelerinde de çalışır. Blender otomatik betik çalıştırma kapalı başlatılır; ağ, eklenti, token veya dış dosya girişi yoktur.

    blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python core/tests/verify_deformable_character_blender.py -- aura-karakter-deneme

Doğrulama önce gerçek .blend'i açar, sonra GLB'yi yeni sahneye alır. Kemikleri, iki etkili bölge ağırlıklarının toplamını ve animasyonla gerçek tepe noktalarının hareketini ölçer.

