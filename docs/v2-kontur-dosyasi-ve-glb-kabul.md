# Kontur dosyasını incele, uygula ve yeniden aç

Yerel kontur projesi yalnızca desteklenen geometriyi kabul eder. Ek alanlar Türkçe uyarıyla reddedilir. Dosya seçimi taslağa dokunmaz; geçerli geometri yalnız açık önizlemede, uygulama düğmesiyle alınır. Yeni dosya, kapatılan panel veya değişen taslak eski önizleme onayını geçersiz kılar.

Görsel sekmesinden çıkınca hazırlanan eski GLB indirmesi gerçekleşmez. Geri döndüğünde taslak korunur; geçerli taslaktan yeniden indirmeyi seçebilirsin. Aynı işlem beklerken ikinci bir indirme başlamaz. Yerel düzenlenebilir JSON ve GLB oluşturmak ağ veya cihaz erişimi gerektirmez.

ES-047, uygulama bileşeninin gerçek seçim, onay ve indirme yordamlarını sentetik arayüzle çalıştırır. İlk plakanın gerçek GLB çıktısı bekletildi; sekme gizlendi, geçerli üç köşeli rozet uygulandı ve yeni çıktı kaydedildi. Eski sonuç geç gelse bile yalnız bir kopya oluştu. Bağımsız GLB okuyucusu yeni ağın 45 × 24 × 6 mm boyutlarını doğruladı. Gerçek dosya seçici, Windows ve baskıya uygunluk doğrulanmadı.
