# Birleşik AURA adayını Windows’ta ayrı deneme

Tam aday commit’ini D:\AURA altında yeni bir test klasöründe kullanın. D:\AURA\JAS, Docker verileri ve C: değişmez. Ana sürümün başlatıcılarını çalıştırmayın. 18132 (Core) ve 5192 (Vite) doluysa eski süreçleri kapatmayın.

Önce tam aday commit’ini ve sürüm kilidini doğrulayın. Bu adayda kilitli arayüz bağımlılıkları ve Python 3.13/Core/Piper 1.8 kullanılabilir olmalı. Var olan doğrulanmış Python ortamı salt okunur kullanılabilir; Python’a -B, PYTHONDONTWRITEBYTECODE=1 ve adayın core/src PYTHONPATH’i verin. Gereken bağımlılık eksikse kendiliğinden indirmeyin. Yerel Ollama 127.0.0.1:11434 üzerinde hazır olmalı.

Aşağıdaki ortam değişkenlerini yalnız yeni test oturumuna verin. Üretim .env dosyasını içe almayın. TEMP, TMP, APPDATA, LOCALAPPDATA, HF_HOME, XDG_CACHE_HOME, AURA_DATA_DIR, AURA_EVOLUTION_ROOT ve varsa görev/iş akışı/grafik SQLite yollarını test klasöründeki ayrı alt klasörlere bağlayın. HF_HUB_OFFLINE=1 ve TRANSFORMERS_OFFLINE=1 kullanın. Arka plan düşünme, otomatik keşif, otomatik evrim, Stage C, ekran erişimi, Docker terminali, komut ve uygulama denetimi kapalı kalır.

~~~text
AURA_STORAGE_MODE=local
AURA_DISABLE_EXTERNAL_PROVIDERS=1
AURA_RUNTIME=ollama
AURA_MODEL=qwen3:latest
AURA_BACKEND_ENDPOINT=http://127.0.0.1:11434
AURA_CORE_PORT=18132
AURA_UI_PORT=5192
AURA_CORS_ORIGINS=http://127.0.0.1:5192
AURA_API_PRINCIPAL_ID=local_owner
AURA_VOICE_MODE=offline
AURA_TTS_PROVIDER=piper
AURA_ISOLATED_PIPER_REPLY_ENABLED=1
AURA_STT_MODEL_PATH=D:\AURA\test-702\_speech-validation-state\whisper-small
AURA_PIPER_MODEL_PATH=D:\AURA\voices\piper\tr_TR-dfki-medium\tr_TR-dfki-medium.onnx
AURA_HAND_WORKER_ASSET_DIR=D:\AURA\test-702\_hand-assets
~~~

Model yolları örnektir; önceden doğrulanmış yerel dosyaları salt okunur kullanın. Bir kez 32 rastgele bayt üretip Base64 ya da hex biçiminde geçici AURA_API_BEARER_TOKEN olarak **iki çocuk sürecin ortamına** aktarın. Dosyaya, istemci JavaScript’ine veya çıktıya yazmayın. Aynı test oturumundan aşağıdaki komutları Core ve UI çalışma dizinlerinde başlatın:

~~~text
python -B -m uvicorn aura_core.main:app --host 127.0.0.1 --port 18132
node node_modules/vite/bin/vite.js --configLoader runner --host 127.0.0.1 --port 5192 --strictPort
~~~

Core sağlık yanıtı ve 18132/api/speech/health içinde yerel Piper hazır bilgisi gelmeden ses testine geçmeyin. Bu ayrı ses kipi tam çift yönlü mikrofon oturumunu açmaz. Windows tarayıcısında http://127.0.0.1:5192/ adresini doğrudan açın.

1. Görev / 3B bölümüne “Küçük modern mavi ev tasarla” yazın. Yerel sahne açılmalı; dış görev başlamamalı.
2. “Bir sarı oyuncak robot tasarla” deyin. “Tek oyuncak kolunu dışa aktar” yalnız bir kez görünmeli. Sol kolu X ekseninde 15° döndürmeyi önizleyin ve uygulayın. “Omuz bağlantılarını düzenle” içindeki “Son robot değişikliğini geri al” düğmesini kullanın; panel sayısı bir kalmalı.
3. Sohbet bölümüne kısa bir Türkçe mesaj yazın. Yanıt sesi açıkken gönderin; yanıt önce metin, sonra Türkçe ses olmalı. Daha önce geçen mikrofon testini tekrarlamak gerekmez.
4. Kamerayı bilerek açıp aynı sağ-sol el yolunda Normal ve Geniş dönüşü karşılaştırın. Ayna yönünü, akıcılığı, el kaybolunca durmayı ve yeniden yakalamada sıçrama olmamasını gözlemleyin. Bitince el kontrolünü ve kamerayı kapatın.

Her adımı tam aday commit’iyle geçti/kaldı/denenmedi olarak kaydedin. Bulut testi Windows kamerayı veya hoparlörü doğrulamaz. İş bitince yalnız bu testin Core ve Vite süreçlerini kapatın.
