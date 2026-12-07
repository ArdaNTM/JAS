# Yerel sohbet yanıtının ses isteği zaman aşımı

Karşılıklı sohbette AURA Çekirdeğinin bir ses isteğini doğrulaması en fazla 45 saniye beklenir. Bu sınır aşılırsa tarayıcı yalnızca bekleyen isteği iptal eder, o isteğe ait geç ses olayını oynatmaz ve yanıt metni açık kalır. Mikrofon oturumu açık kalır. Sonraki yanıt yeni istek kimliğiyle seslendirilebilir; geciken istek yeniden gönderilmez.

Yerel olay bağlantısı koptuğunda eski bekleyen istekler hemen sonlanır. Tarayıcı iptalini görmezden gelen sentetik bir sunucu ile gerçek sohbet kancası sınandı: eski istek sonucu oynatılmadı ve aynı oturum sonraki isteği oynatmaya aldı. Bu süre ilk duyulan ses ölçümü değildir; fiziksel Windows mikrofonu, Piper ve ses kartı denenmedi. Yerel yeniden dinleme ayrı bir akış olarak değişmedi.
