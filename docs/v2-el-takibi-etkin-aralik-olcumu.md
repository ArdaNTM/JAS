# El takibinin etkin örnek aralıkları

Kamera ve el takibi ayrı ayrı açıldığında tanılama paneli, kare kopyalama ve geçerli sonuç aralıklarını gösterir. Pencere odağı kaybolduğunda veya kontrol fareye geçtiğinde verilen aranın tamamı artık el takibi gecikmesi sayılmaz. İlk yeni örnek aralık için yeni başlangıç olur, önceki geçerli ölçümler ve oturumun kare sayıları korunur. Kamera duraklaması veya takibin yavaşlaması gibi etkin takip sırasında oluşan aralıklar ölçülmeye devam eder. Videonun geri sıçraması yine ayrı kaydedilir.

Üretim örnekleme döngüsünü kullanan sentetik deney, birkaç saniyelik odak ve fare arasından sonra beş işlenmiş kareyi korudu. Etkin takipteki gerçek 200 ms boşluk; kare kopyalama, seçilen video zamanı ve sonuç aralıklarının p95 değerinde görünür kaldı. Aynı deneyde kare başına işlem 20 ms idi. Bu veri sentetiktir, gerçek kamera gecikmesi ya da akıcılık iyileşmesi değildir. Pencere, kamera ve el kontrolü ayrı, açık kullanıcı eylemi gerektirmeye devam eder.
