# Yerel ses gecikmesini karşılaştırma

AURA'da **Ayarlar ve araçlar → Sesli sohbet** bölümünü aç. Başarıyla tamamlanan
yerel akustik yanıttan sonra **Son sesli sohbet yanıtının süreleri → Yerel ses
ölçümünü indir** seçeneği bir JSON dosyası verir. Ölçüm dosyası yalnız süreleri
içerir; ses, yanıt metni veya oturum kimliği içermez.

**Kayıtlı ses ölçümlerini karşılaştır** bölümünde önceki ve yeni dosyayı ayrı
ayrı seç. Dosyalar yalnız tarayıcıda okunur; bölüm kapatıldığında seçimler
unutulur. Yeni dosya geçersizse eski bir sonucun güncelmiş gibi kalması yerine
neden okunamadığı gösterilir.

- Aynı makine, ses modeli, yerel hizmetler ve deneme koşullarını kullan. Dosya
  bu koşulları, bağımsız tekrarları veya gerçek donanım çıktısını kanıtlamaz.
- Sessizlik eşiği ve son ses paketinin tarayıcıya aktarımının dahil olup
  olmadığı aynı değilse değerler görünür ama fark hesaplanmaz. Bir dosyada
  bulunmayan isteğe bağlı ölçüm sıfır sayılmaz.
- Son sesli blok ile tarayıcının oynatma kabulü arasındaki toplam bir yazılım
  tahminidir. Sunucu doğrulaması, ilk dosyadaki belirgin sinyal, kesin dijital
  sessizlik atlama ve ses saati teslimi ayrı ölçümlerdir; toplama eklenmez.
- Tarayıcının oynatmayı kabul etmesi, ilk yanıtı gerçekten duyduğun an değildir.
  Bir saniye hedefini doğrulamak için gerçek mikrofon, hoparlör ve kullanıcı
  koşullarında uçtan uca deneme gerekir.

## Tek tek yanıtlardan tekrar grubuna

Aynı ekrandaki **Tekrarlı ses denemelerini incele** bölümünde her grup için
2–20 yerel dosya seç. Soğuk ve sıcak etiketlerini sen verirsin. Karşılaştırma
ancak aynı sessizlik eşiği ve aynı paket aktarım dayanağıyla yapılır. Gruptaki
aynı temel süreler başka bir gözlem sayılmaz; iki grupta da bulunursa ortanca
farkları gösterilmez. İsteğe bağlı bir aşama bazı denemelerde ölçülmediyse o
aşamanın kapsamı belirtilir ve gruplar arası farkı hesaplanmaz.

Her aşama için ortanca ve gözlenen aralığı görürsün. Bir aşamada 20 ölçüm
varsa gözlemsel P95 de görünür; bu sayı fiziksel gecikme sözünü doğrulamaz.
Temel aşamaların hangisinin en uzun olduğuna her deneme için ayrı bakılır.
Birbirinin üstüne binen süreler bu sayıma katılmaz. **Tekrar özetini indir**
yalnız toplu sayıları kaydeder, dosya adlarını veya tek tek girdileri içermez.
