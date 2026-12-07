# Astral HUD: sürüklenen paneli yalnızca ilgili ekranlarda güncelle

Panel aynı çalışma alanı konumunda kaldığında (imleç durduğunda veya
panele ayrılan alanın sınırı aşılmaya çalışıldığında) Electron katmanı
yeni sahne kopyası göndermez. Panel aynı ekranda hareket ederse yalnızca
o ekrana gönderir. Başka bir ekrana geçtiğinde eski ekrandan kaldırmak ve
yeni ekrana eklemek için iki ekrana gönderir. Panel dışındaki sahne
olaylarının yayını, sürükleme örnek aralığı ve izinler değişmez.

Üretim Electron ana işlemi sahte ekranlarla üç pencerede çalıştırıldı.
Arka arkaya 32 durgun ve 32 sınırda kalan örneğin her birinde gönderim
sıfırdı; tek ekran hareketinde bir, ekranlar arası harekette iki gönderim
izlendi. İlgisiz ekran güncellenmedi ve panele yeni ekranda ulaşıldı.
Ekran çıkarma, çalışma alanı ve klavye denetimleri de sınandı. Yeni
kullanıcı metni yok. Fiziksel ekranlarla akıcılık ve FPS ölçülmedi.
