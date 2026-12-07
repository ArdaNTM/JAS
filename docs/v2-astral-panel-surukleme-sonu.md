# Astral paneli bıraktığında sürükleme biter

Astral yalnızca birincil işaretçiyi takip eder. Düğme bırakıldığında son konum uygulanır; pencere odağını kaybederse, işaretçi yakalaması sona ererse veya başlangıç penceresi kapanırsa panel son uygulanan konumda kalır. Yeniden sürüklemek için panel başlığını tekrar tut.

Bir ekranın geciken bırakma olayı yeni bir sürüklemeyi durduramaz. Bilgi paneli başka ekrana geçmiş olsa bile yalnız başlangıç penceresi ve o harekete ait işaret sürüklemeyi bitirebilir. Canlı 3B ve oyun panellerinin ekran sınırları değişmedi.

Otomatik Electron ve arayüz deneyleri geciken bırakmayı, başka pencereden gelen bırakmayı, odak ve çizici kaybını, ayrıca zamanlayıcıdan önce gelen bırakmanın son konumunu sınar. Fiziksel Windows ve farklı ölçeklerde çoklu ekran deneyimi ayrıca doğrulanmalıdır.
