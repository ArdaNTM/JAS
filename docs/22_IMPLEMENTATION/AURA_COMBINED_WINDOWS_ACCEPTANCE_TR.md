# AURA birleşik Windows kabul kontrolü

Bu belge kurulum izni veya canlı test sonucu değildir. Öncelik, aday sürümü çalışan kuruluma dokunmadan D: üzerindeki ayrı ve yazılabilir bir klasörde doğrulamaktır.

1. **Aday sürüm:** GitHub’daki doğrulama adayının tam commit’ini ve sürüm kilidini kontrol et. Gerekli dosyaları yalnızca D: üzerindeki ayrı kopyaya al. Mevcut AURA kurulumu, yerel ayarlar, model dosyaları ve Docker/PostgreSQL/MinIO verileri yerlerinde kalır.
2. **Otomatik ön kontrol:** Aday kopyadaki tek tık doğrulayıcıyı çalıştır. Sürüm bütünlüğü ve arayüz testi geçmeli. Bu ön kontrol kamera ve mikrofonu açmaz; başarılı olması canlı donanım testinin yerine geçmez.
3. **Arayüz ve sahne:** 3B sahneyi aç, dar ve geniş pencerede kontrolleri dene. Parçaları ayır ve birleştir. Kamera kapalıyken sahne kontrolleri çalışmalı; durum okunur ve kamera işlemleri ayrı görünmeli.
4. **El takibi:** Yalnızca test sırasında kamerayı aç. El kontrolünü ayrı başlat. Önce “el algılandı”, sonra tutuş durumu görünmeli. Başparmak ve işaret parmağını birleştirip yana hareket ettir; model dönmeli. El kaybolduğunda hareket durmalı. İki elle yakınlaştırmayı ayrı dene. Kontrolü kapattıktan sonra gecikmiş kare modeli oynatmamalı.
5. **Konuşma, görev ve uyandırma:** [Ses kabul listesi](AURA_VOICE_WINDOWS_ACCEPTANCE_TR.md). Soğuk ve sıcak ölçümü ayır, yanıtı kesmeyi ve hoparlör yankısını dene. Sohbette bir görev cümlesi kendiliğinden görev oluşturmaz. “Hey AURA”yı ayrı, izinli oturumda dene. İşin sonunda mikrofon ve kamerayı kapat.
6. **Çevrimdışı ışık:** Kişisel olmayan bir örnek görsel seç. Bölgesel ışığı ayarla, önce/sonra görünümünü ve sıfırlamayı dene. Orijinal dosya değişmemeli. PNG yalnızca indirme düğmesine basıldığında oluşmalı.
7. **Evrim:** Araştırma ve hareket azaltma denemelerinin testte geçmesi, canlı otomatik evrim demek değildir. Mevcut uzak depolamayı veya izin kurallarını değiştirme; izinsiz zamanlayıcı, ağ erişimi veya arka plan kurulumunu açma.

Kabulden sonra yalnızca doğrulanmış aday aktarılır. Her başarısız kontrolde hangi adımın durduğu ve önceki kurulumun değişip değişmediği yazılır.
