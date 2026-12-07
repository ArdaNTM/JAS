# 3B araçlar açıldığında yüklenir

Ana ekran ve Astral, bir sahne açılmadan 3B çizim kodunu istemez. Yerel sahne türü ve Türkçe komut çözümleme başlangıçta kullanılabilir. Yatay lamba kesiti yalnız lamba sahnesinde, Astral oyun çizimi yalnız oyun panelinde yüklenir. Bu araçlar yüklenirken Türkçe durum gösterilir; seçili panelin kapatma denetimi ve diğer AURA alanları açık kalır. Yüklemenin tamamlanması kapatılan bir paneli geri açmaz. Kamera ve el takibi ayrı, açık kullanıcı eylemi gerektirir.

Aynı bağımlılıklar ve TypeScript/Vite üretim derlemesiyle #658 tabanı ile bu taslak karşılaştırıldı. Manifestte `index.html` girdisinin statik JavaScript bağımlılıklarına bakıldı; her dosya bir kez sayıldı ve ayrı gzip boyutları toplandı. Başlangıç grafiği 356.134 bayttan 230.010 bayta indi (126.124 bayt, %35,4). Ana JavaScript 504.172 bayttan 383.954 bayta indi. Başlangıçta bir ortak Three modülü hâlâ yüklenir; tüm kitaplıkların ayrıldığı, gerçek açılış süresinin veya kare hızının ölçüldüğü anlamına gelmez.

Tekrar denetlemek için `aura-ui` altında `npm run build -- --manifest` ve ardından `node benchmarks/check-hologram-startup.mjs` çalıştır. Üretim sahne bileşeni ve sentetik geç yükleme deneyi Türkçe bekleme, açılan ilk model, kapatma ve kamera izin sınırlarını doğrular. Fiziksel Windows, GPU ve kamera ayrıca doğrulanmalıdır.
