# El takibinde bekleyen kare sınırı

Kamera boyutu değişirse veya görüntü saati model yanıtı beklenirken geriye dönerse, eski el noktaları modele uygulanmaz. AURA bekleyen hareketi temizler ve yeni görüntü karesinden takibe başlar. Aynı görüntü tekrar işlenmez. Normal kare ilerlemesi kesinti değildir. Kamera önizlemesi ve izinler değişmez.

Üretim döngüsü geciktirilmiş sentetik model yanıtıyla sınandı: normal örnek işlendi, yeniden boyutlandırmadan önceki sonuç reddedildi, yeni kareyle takip devam etti, saat geri döndüğünde eski sonuç reddedildi. Sonuç kabulü ölçümünde bu iki kaynak kesintisi başarılı örnek sayılmaz. Gerçek kamera, Windows ve el hareketi akıcılığı doğrulanmadı.
