# Simetrik 3B düzenleme ve Astral sürükleme

Bu üretim adayı, Türkçe önizleme ve açık onayla bağımsız simetrik kopya ekler. Ayrı GLB çıktıları yeniden açıldığında kopyanın 50,1 mm merkezinden 6,25 mm referans düzlemine göre −37,6 mm'ye yerleştiği ve geri almanın özgün üç parçayı koruduğu doğrulandı. Astral sürüklemesini yalnız başlatan işaretçi tamamlar; hızlı bırakmada son konum uygulanır, odak kaybında son uygulanan konum korunur. Kontur ve yerel ses zaman aşımı deneyleri de aynı adayda çalışır.

Üretim dosyalarını yeniden denetlemek için `aura-ui` altında `npm run build -- --manifest`, `node benchmarks/check-hologram-startup.mjs` ve `node benchmarks/check-ui-production-assets.mjs` çalıştırılabilir. Son betik yalnız döngü adresinde bir Vite önizlemesi açar. Türkçe HTML'i, ana JavaScript'i ve iki isteğe bağlı parçayı HTTP ile alır ve alınan JavaScript'i derlenen dosyalarla karşılaştırır. Core, vekil sunucu ve hesap bağlantısı açılmaz.

Bu bir HTTP sunum doğrulamasıdır; tarayıcıda sayfayı açma denemesi yerel adres erişiminde tamamlanmadı. 3B çizim hızı, ilk görünme süresi, gerçek kamera/mikrofon ve fiziksel çoklu ekran doğrulanmadı.
