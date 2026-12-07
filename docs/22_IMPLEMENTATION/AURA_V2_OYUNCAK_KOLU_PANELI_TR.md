# Oyuncak robot kolu araçları

Windows'taki ayrı #702 doğrulamasında “Tek oyuncak kolunu dışa aktar”
başlığı birden fazla kez göründü. #702 ve #704 kaynaklarında her aracın
yalnız bir tanımı vardı, ancak kol dışa aktarma ve hareket araçları React'te
aynı sahne anahtarına sahip iki kardeş öğe olarak ekleniyordu. Tekrarlanan
anahtarlar, sahne değişirken eski öğelerin temizlenmesini güvenilmez kılar.

İki araç artık tek, sahneye özel bir grup olarak yenilenir. Aktif oyuncak robotta
tek dışa aktarma bölümü, ayrı “Sol kol” ve “Sağ kol” GLB düğmeleri ve tek hareket
klibi bölümü kalır. Sahne kapanınca ya da başka bir model açılınca bu araçlar
gösterilmez. Geometri, ölçek ve dosya indirme izinleri değişmez.

Üretim sahnesinin sunucu tarafı görünümü ve kaynakta ortak anahtarın yapısı
otomatik olarak sınandı. Eski kaynak ortak anahtar denetiminden geçmedi.
Fiziksel Windows'ta tekrar eden satırların kaybolduğu henüz doğrulanmadı.
