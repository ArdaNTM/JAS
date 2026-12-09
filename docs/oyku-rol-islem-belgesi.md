# Türkçe kurgu başlangıcından incelenebilir rol ve kadro taslağı

Görüntü stüdyosunda **Öykü ve karakter kadrosu** bölümünü aç. Türkçe özgün kurgu başlangıcını yaz,
**Önce öyküye göre rolleri incele** seçeneğini işaretle ve kaynağın izini hesapla. Başlangıç
dosyasını indir. AURA sayıyı öyküye göre önerebilir veya tam sayıyı sen belirleyebilirsin.
Tek öneri dosyası 60 rol ile sınırlıdır; bu oyun/proje sınırı değildir.

1. **Rol önerisi isteğini incele** ile kaynak izini ve sayı tercihini gör. İşlem dosyasını
   indirirken tam onay izini kaydet. Bu dosya yerel sağlayıcıyı kendiliğinden çağırmaz.
2. **Yerel çalışma komutunu göster** seçeneğinde yer alan komutta
   `KURULU_MODEL:ETIKET` yerine kendi sistemindeki gerçekten kurulu yerel modeli yaz. Kaynak
   ve plan dosyası adlarını kendi çalışma klasörüne göre düzenleyebilirsin.
   Yerel yardımcı, kaynak ve işlem dosyalarının tam izlerini **önce** doğrular.
   Ollama'da bulutun devre dışı olduğunu ve seçilen modelin yerel metin üretebildiğini
   doğrulamadan öyküyü modele vermez. Tarayıcı hiç sağlayıcı çağrısı yapmaz.
3. Sonuçta çıkan `rol-onerisi.json` dosyasını aç. AURA bütün rol listesini gösterir. İstersen
   **Önerilen rolleri düzenle** ile rol adı, amacı, gerekçesi ve genel kadro gerekçesini değiştir.
   Kimlikleri veya sıralamayı değiştirme. Bitmemiş düzenlemeyi ayrı bir yerel taslak olarak
   saklayıp aynı özgün rol dosyasına geri açabilirsin; önceki onaylar geri yüklenmez.
   Farkları incele ve mevcut role aktar; bu düğme rol seçim onayı değildir.
4. **Rolleri kadro taslağı için seç**, tam rol dosyasını indir, sonra **Kadro hazırlama isteğini
   incele**. Bu işlem, başlangıç ve seçilen rol dosyalarını iki ayrı tam izle bağlar.
   Yerel komut sabit işlemi çalıştırır fakat 3B üretim yapmaz; üretilen kadro taslağını
   tarayıcıda tekrar kontrol et.
5. Gerçek Blender ve Godot üretimi üçüncü ayrı aşamadır. Bu paketi ayrıca inceleyip kendi
   üretim onayını ver; birden fazla pakette çalışma sırası korunur.

Eski komut satırı bayrakları değişmedi. Yeni yol mevcut yardımcıya
`--islem-belgesi` ve `--islem-onayi`, kadro hazırlığında ayrıca
`--rol-dosyasi` verir. İşlem dosyası model seçemez, ağ adresi taşıyamaz,
uygulama açamaz ve çıktı yolu belirleyemez. İndirilen belgeleri aynı adla
değiştirirsen önce yeni izleri ayrı ayrı incele.

Doğrulamada Chromium, yerel yardımcıya gerçek bir loopback test sağlayıcısı üzerinden
30 ve 37 rollük özgün sentetik veri gönderir; bu kurulu modelin yaratıcılık ölçümü
veya bir Windows cihazı testi değildir. Native doğrulayıcı:
`python -B core/tests/verify_story_role_handoff_native.py --browser KANIT_DIZINI --cikti YENI_DIZIN`.
