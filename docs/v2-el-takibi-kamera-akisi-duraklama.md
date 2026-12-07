# Kamera akışının duraklamasında el kontrolü

Kamera video izi geçici olarak sessizleştiğinde tarayıcı video öğesi hâlâ hazır görünebilir. AURA, bu aralıkta kamera karesini el takibine göndermez ve geciken eski sonucu sahneye uygulamaz. Hazır video öğesinin zamanı ilerlese bile elde kalan son kareyle tutuş başlatılmaz; kamera akışı geri geldikten sonra yeni kare gerekir. Kamera iznini veya sahnenin fare kontrolünü değiştirmez.

Sentetik kabul gerçek izleme döngüsünü çalıştırdı: video hazır ve zamanı ilerlerken iz kesildi. Önceki sürüm iki senaryoda birer eski sonucu sahneye aktardı. Düzeltmeyle eski hareket ve kesinti sırasındaki ek kare kopyaları sıfır, yeni karede kabul edilen izleme bir oldu. Bu kanıt gerçek kamera, Windows, FPS veya ölçülmüş akıcılık testi değildir.
