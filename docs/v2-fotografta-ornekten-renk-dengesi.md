# Yerel fotoğraf: örnekten renk dengesi

Özgün önizlemede gri veya beyaz olması gereken 3 × 3 piksellik bir bölge işaretlenir veya konumu klavyeyle yazılır. Ayrı “Renk dengesini uygula” denetimi, seçili örneğin kırmızı, yeşil ve mavi ortalamalarını birbirine yaklaştıran sınırlı bir düzeltmeyi önizlemeye yansıtır. Kenar, doygun, karanlık, saydam veya kanallar arasında keskin farklılık gösteren örnekler reddedilir. Kullanıcı yalnız bu işlemi kaldırabilir; parlaklık, kontrast ve ışık ayarları korunur.

Bu, kullanıcı tarafından seçilen bir referansa dayalı yerel RGB düzeltmesidir. Kalibre edilmiş renk yönetimi, ham fotoğraf geliştirme ya da sahne aydınlatması ölçümü değildir. İşlem stüdyonun yerel önizleme çözünürlüğünü kullanır; yalnız açık indirme isteğiyle ayrı bir PNG üretir. Özgün dosya ve piksel saydamlığı değişmez. Başka dosya seçildiğinde eski kaynakta kalan örnekleme, uygulama ve indirme denetimleri artık işlem yapamaz.

Üretim paneli sentetik tarayıcı tuvali ile sınandı. 120/100/80 örneği ayrı açılan PNG’de 100/100/100 oldu; önizleme kaynağı ve özgün dosyanın baytları korundu. Gerçek tarayıcı veya Windows renk yönetimi ölçülmedi.
