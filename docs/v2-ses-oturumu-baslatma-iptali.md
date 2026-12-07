# Yerel ses oturumunu başlatma iptali

Hazırlık sırasında **Başlatmayı iptal et** seçeneği görünür. İptal edilen veya kapanan arayüzün başlatma isteği artık yeni bir mikrofon isteği gönderemez, oturumu açık olarak gösteremez veya bir sonraki oturumun durumunu değiştiremez.

Tarayıcının açtığı izin isteği fiziksel olarak kapatılamayabilir. İzin sonradan verilirse o isteğe ait mikrofon izleri hemen bırakılır; izin, yeni bir oturum veya kayıt başlatmaz. Hazırlıkta elde edilmiş ses bağlamı kapatılır. Çekirdekte açılan geçici oturum için yalnız kendi kimliğiyle kapatma isteği gönderilir; ağ hatasında sunucu temizliği garanti edilmez.

Yerel üretim kancasında hazırlık, sunucu yanıtı, izin ve ses işleyicisi beklemeleri yapay yanıtlarla sınandı. Fiziksel mikrofon, tarayıcı izin ekranı veya Windows ses gecikmesi ölçülmedi.
