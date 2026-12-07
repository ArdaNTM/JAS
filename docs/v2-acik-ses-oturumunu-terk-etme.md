# Açık ses oturumundan çıkma

Arayüz açık bir yerel ses oturumundan ayrıldığında eski oturum kimliği, kayıt kapatılmadan önce geçersiz olur. Daha önce yerel tanımaya gönderilen sesin geç sonucu konuşmaya veya komut taslağına yazılmaz. Kayıt olayları ayrılır; kamera değil, yalnız bu ses oturumunun mikrofon akışı, ses bağlamı ve varsa PCM işleyicisi bırakılır. Yerel Çekirdeğe yalnız eski oturum kimliği için kapatma isteği gönderilir; ağ yanıtı veya sunucu tarafındaki çalışmanın kesileceği garanti edilmez.

Sentetik kabul gerçek ses kancasında, tanıma isteği gönderildikten sonra görünümün kapanmasını ve yarım kalan kaydın sökülmesini sınar. Fiziksel mikrofon, hoparlör ve Windows doğrulaması yapılmadı.
