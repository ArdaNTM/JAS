# Seçili GLB yerleşiminin ayrı üçgen kopyası

Çevrimdışı GLB önizlemesinde sahnedeki tek bir yerleşimi seç ve ayrı GLB indirmeyi açıkça başlat. Kaynak dosya ve diğer yerleşimler değişmez. Dosya, seçimin kullanılan tüm üçgen köşelerini içerir; tel kafes örneklemesi dışa aktarma geometrisini azaltmaz. Girdi sınırları korunur; ayrı kopya en fazla 60 bin üçgen veya 4 MB olabilir. Başka seçim, gizli panel ve eski düğme bağı bu kopyayı başlatamaz.

Üst düğümlerin birleşik doğrusal dönüşümü köşelere işlenir ve sahnedeki başlangıç noktası yeni düğümün ötelemesi olarak saklanır. Kaynağın düğüm hiyerarşisi geri yazılmaz; köşeler GLB'nin standart 32 bit kayan nokta biçiminde saklanır. Bu yalnız üçgen geometrisidir. Kaynak malzemeler, dokular, animasyonlar, yerel dosya adı ve özel meta veriler aktarılmaz.

Üretim paneli sentetik dosya ve tıklama olaylarıyla çalıştırılır; yeni ikili dosya GLTFLoader ile bağımsız yeniden açılıp köşe ve yerleşim koordinatları doğrulanır. Windows veya GPU üzerinde performans, CAD uyumluluğu ve üretim/baskı uygunluğu ölçülmemiştir.
