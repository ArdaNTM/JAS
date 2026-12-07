# Çizim durakladığında el hareketini biriktirme

El algılama devam ederken 3B çizim duraklayabilir. Yeni el kareleri çizimden bağımsız bekleme sınırını uzatmaz. Çizim 144 ms'den uzun süre beklediyse birikmiş eski dönüş atılır. Yeni el hareketi kendi kısa geçişini başlatabilir. Kare başına dönüş sınırı, el bırakılınca iptal ve fare önceliği değişmedi.

Gerçek yerel algılama, tutma ve çizim yordamlarının sentetik deneyinde, son dört hareket algılanırken çizim bekletildi. İlk çizim geri geldiğinde yalnız son geçerli hareket işlendi (0,09 radyan; önceki yordam aynı izde 0,26 radyan uyguluyordu). Ayrı deneyde yeni hareket gelmeden geciken çizim eski dönüşü hiç uygulamadı. Bu ölçüm gerçek kamera, ekran kartı veya fiziksel Windows akıcılığı değildir.
