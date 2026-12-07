# Odak dışındayken el takibi örneklemesi
El kontrolü açıkken başka bir pencereye geçmek bekleyen örnek zamanlayıcısını ve
video karesi geri çağrısını kaldırır. Kamera önizlemesi ve izinler değişmez.
Pencereye dönüldüğünde, hazır görüntü tekrar işlenmez; yeni bir kamera karesi
beklenir. O sırada bitmeyen bir çıkarım varsa ikinci bir çıkarım başlatılmaz,
önceki sonuç sahneye uygulanmaz. El kontrolü durdurulunca odak dinleyicileri de
kaldırılır.

Otomatik test üretim örnekleme döngüsünü sahte video, zamanlayıcı, çıkarım ve
odak olaylarıyla çalıştırır. Windows, gerçek kamera ve CPU kazancı ölçülmedi.
