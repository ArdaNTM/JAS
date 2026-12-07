# Yerel ses yanıtlarında bozuk veri

AURA, oturumdaki yanıt kimliğiyle eşleşen bir ses olayını yalnız bir kez işler. Boş, geçersiz veya Çekirdeğin teslimat sınırını aşan ses verisi oynatma sırasına girmez. Aynı kimlikle gelen geç kopya yeniden oynatılmaz. O sırada başka bir yanıt oynuyorsa o ses ve zamanlama ölçümü korunur; okunamayan yanıtın metni açık kalır. Mikrofon oturumu değiştirilmez.

Gerçek tarayıcı ses kancası sentetik olay akışı ve ses kuyruğuyla sınandı. Geçersiz olay zarfları ve bozuk ses verileri, oynayan yanıtı kesmeden reddedildi. Aynı açık oturum sonraki geçerli sesi kabul etti. Gerçek Windows mikrofonu, hoparlör ve ilk duyulan ses ölçülmedi.
