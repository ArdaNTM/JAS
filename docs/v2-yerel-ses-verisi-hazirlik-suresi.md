# Yerel yanıt sesinin verisini hazırlama süresi

Yerel sohbet yanıtında gelen ses olayı önce tarayıcıda baytlara ve bir ses verisi nesnesine dönüştürülür. Bu süre artık oynatma kuyruğundan, Web Audio'nun tamponu çözmesinden ve oynatmayı kabul etmesinden ayrı gösterilir. Yalnızca gerçekten oynatmaya kabul edilen aynı parçanın ölçümü görünür. Bağlantı kesilirse ölçüm silinir; eski olaylar geri getiremez. Çalan ses sürerken bozuk bir sonraki yanıt mevcut ölçümü değiştirmez.

Gerçek ses kancasının sentetik deneyinde veri hazırlama 6 ms, kuyruk beklemesi 21 ms, tampon hazırlığı 8 ms ve zamanlama adımı 1 ms olarak ayrı tutuldu. Bu sayılar sentetik saat içindir; hoparlörden duyulan ilk sesi, uçtan uca gecikmeyi veya fiziksel Windows performansını göstermez.
