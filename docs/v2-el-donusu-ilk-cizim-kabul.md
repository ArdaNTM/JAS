# İlk çizime ulaşmayan el dönüşleri

3B sahnenin çizim ölçümünde **10 saniye ölç** komutunu kullan. El dönüşünün kabulünden ilk çizim çağrısına kadar geçen süre, yalnız gerçekten çizilen gruplardan hesaplanır. Kabul edildiği hâlde ilk çizime ulaşmadan süresi dolan gruplar ve (örneğin fareye geçişle) sıfırlanan gruplar ayrı sayılır. Aynı grubun birden çok el örneği ayrı kayıp sayılmaz; ilk çizimi yapılmış bir grubun sonradan sıfırlanması da bu sayılara girmez. Pencere bittiğinde hâlâ bekleyen grup sonuçlanmış kabul edilmez.

Sentetik zaman çizelgesi, geciken bir çizimde süresi dolan bir grup, açık sıfırlanan bir grup ve ilk çizime 16 ms'de ulaşan yeni bir grup üretti. Fare ölçümü ayrı kaldı. Bunlar kamera, ekran gecikmesi, GPU süresi veya gerçek Windows akıcılığı ölçümü değildir; el hareketi ya da kamera izin davranışı değişmez.
