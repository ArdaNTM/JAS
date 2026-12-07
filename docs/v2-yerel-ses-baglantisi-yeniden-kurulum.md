# Yerel ses bağlantısı kesilirse

Yerel ses olay akışı kesilirse tarayıcı, başlamış yanıt sesini ve sıradaki sesleri bırakır. Bu arada verilen seslendirme istekleri gönderilmez; bağlantı geri geldiğinde yalnız yeni istekler oynatılabilir. Eski istek kimlikleri ve hazırlanan tarayıcı sesleri artık geçerli değildir. Yanıt metni, mikrofon ve mevcut yerel ses oturumu açık kalır. Çekirdeğin başlamış sentezi durdurduğu varsayılmaz.

Olay akışı bağlanamıyorsa ses paneli bunu Türkçe gösterir. Kurulu ses oturumunda bağlantı döndüğünde kullanıcıdan oturumu yeniden başlatması istenmez. Eski ses kendiliğinden çalınmaz; gerekirse yanıt metni okunabilir veya kullanıcı kendi seçimiyle tekrar isteyebilir.

Otomatik deneme gerçek ses oturumu yordamına sentetik olay akışı, ağ yanıtı ve tarayıcı ses kuyruğu verir. Kopmada oynatılan/bekleyen ses, geç sentez onayı, tekrarlanan kopma, oturum kapanmadan yeni istek ve sökülmüş akışın geç olayları denetlenir. Gerçek Windows tarayıcısı, fiziksel mikrofon, duyulabilir çıkış ve yerel çekirdekteki sentezin durumu ayrı doğrulanmalıdır.
