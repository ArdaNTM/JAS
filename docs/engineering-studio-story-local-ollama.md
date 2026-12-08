# Serbest Türkçe öyküden yerel modelle 3B taslak

Bu komut UTF-8 öykü metninden (en çok 8 KiB) düzenlenebilir bir JSON taslağı
oluşturur. Metinde etiket şartı yok. Metinde bulunmayan ölçüler, renk ve
aksesuarlar model önerisidir; üretmeden önce gözden geçir. Taslak doğrudan
Blender çalıştırmaz. Model hata verirse hazır örnek kullanılmaz.

Kurulu bir yerel metin modeli ve `/api/status` durumunu sunan bir Ollama
sürümü gerekir. Ollama sunucusunda bulut özelliklerini kapat
(`OLLAMA_NO_CLOUD=1` veya `disable_ollama_cloud: true`) ve sunucuyu yeniden
başlat. Yerel mod doğrulanamıyorsa öykü Ollama'ya gönderilmez. Model adını
yerelde kurulu `ad:etiket` biçiminde ver. Komut bir model indirmez veya
yapılandırmayı değiştirmez. Güncel sunucu davranışı için
[Ollama bulut ayarı](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features)
ve [şemalı çıktı](https://docs.ollama.com/capabilities/structured-outputs)
belgelerine bak. Bu komut yalnızca güvendiğin yerel Ollama içindir. Başka
bilgisayar, ağ geçidi veya kendini Ollama olarak tanıtan uygulama kullanma.

```sh
python core/scripts/story_narrative_ollama.py --oyku oyku.txt --plan plan.json --model qwen3:4b
python core/scripts/story_narrative_review.py goster --plan plan.json
python core/scripts/story_narrative_review.py uret --plan plan.json --onay INCELEDIGIN_SHA256 --cikti yeni-oyku-paketi
```

`qwen3:4b` örnek etikettir; bu değişiklikte model kalitesi ölçülmedi. Model
yeni veya yanlış ayrıntı önerebilir. Gerekirse JSON'u düzelt, yeniden göster ve
yeniden onayla. Şemadaki mevcut karakter ve mekân şablonları kullanılır; serbest
biçimli geometri, yeni organik varlık veya tamamlanmış oyunu kapsamaz.

```sh
python -m unittest discover -s core/tests -p test_story_narrative_ollama.py -v
```

Test, yerel HTTP adresinde Ollama sözleşmesini taklit eder. Eksik/uzak sunucu
durumu, yönlendirme, yarım ve bozuk çıktı engellerini sınar; Blender bulunduğunda
aynı taslağı gerçek Blender'a verip 3B dosyaları üretir. Bu test gerçek Ollama
modeli çalıştırmaz.
