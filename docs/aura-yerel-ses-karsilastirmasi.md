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
