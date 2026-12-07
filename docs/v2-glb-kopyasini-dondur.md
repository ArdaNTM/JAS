# Seçili GLB yerleşiminin ayrı kopyasını döndür

Görüntü sekmesinde desteklenen yerel GLB’yi açıkça aç ve sahnede bir
yerleşim seç. “Ayrı kopyayı başlangıç noktasında döndür” bölümünden
sahnenin X, Y ya da Z eksenini ve sıfırdan farklı, −180° ile +180°
arasında bir açı gir. Ondalık virgül kullanılabilir. Sağ el kuralıyla
pozitif açı seçilen eksen etrafında pozitif dönüş anlamına gelir.
“Dönüşü önizle” sabit başlangıç noktasını ve döndürülmüş üçgenlerin
sahne sınırlarını gösterir; tel kafes ve kaynak dosya değişmez.
“Döndürülmüş kopyayı GLB olarak indir” ayrı bir dosya oluşturur.

Dönüş, yalnız seçilen yerleşimin sahne uzayındaki geometrisini kendi
düğüm başlangıç noktası etrafında döndürür; kaynağı yeniden yazmaz,
başka yerleşim taşımaz ve kullanıcı açıkça indirmeden çıktı oluşturmaz.
Eski dosya, seçim, açı veya kapatılan paneldeki inceleme kullanılamaz.
Desteklenen statik konum ve üçgenler (en çok 60 bin) dışında malzeme,
doku, normal öznitelikleri, hiyerarşi veya animasyon korunmaz.

Gerçek üretim paneli kullanılan sentetik testte, iç içe dönüştürülmüş
statik bir yerleşimin Z ekseninde −30° kopyası ayrı GLTFLoader ile
yeniden açıldı. Tek üçgenin tüm köşeleri bağımsız trigonometrik
beklentiyle eşleşti; başlangıç noktası 10 / 3 / 0 m olarak kaldı. Aynı
GLB’yi kullanan komşu örnek kopyaya girmedi ve kaynak baytları korundu.
Sınır önizlemesi dışa verilen 32 bit konumlarla hesaplanır. Gerçek
Windows, tarayıcı, GPU veya imalata uygunluk doğrulaması değildir.
