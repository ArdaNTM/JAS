# AURA V2: ayrı test adaylarının birleşim denetimi

6 Aralık 2026 03:34 UTC. Aşağıdaki kayıt seçili yedi adayla sınırlıdır; açık PR envanterinin tamamı değildir. Ana dal `7cede3faff6f3950ae93efed70a1b391e2f8a148` (#286) değişmedi. Uçlar uzak dal başlıklarıyla okunup eşlendi. Ana dalın kendisi burada yeniden çalıştırılmadı.

| Aday | Ana dala göre toplam farklı dosya | Bu uçtan bağımsız kabul |
|---|---:|---|
| [#447 el + ses](https://github.com/ArdaNTM/JAS/pull/447) | 208 | Kesin uç 13/13 CI; aynı çekirdek ve arayüzle ayrı D: kopyasında gerçek el/kamera ve ses bekliyor. |
| [#449 Türkçe Piper ölçüleri](https://github.com/ArdaNTM/JAS/pull/449) | 211 | Kesin uç 13/13; #447’yi içerir. Hoparlörde Türkçe telaffuz bekliyor. |
| [#451 Astral klavye taşıma](https://github.com/ArdaNTM/JAS/pull/451) | 211 | Kesin uç 12/12; #447’yi içerir ama #449’u içermez. Canlı Windows ve karma ekran ölçeği bekliyor. |
| [#452 fotoğraf doygunluğu](https://github.com/ArdaNTM/JAS/pull/452) | 147 | Kesin uç 10/10; aşağıdaki alanların toplu sürümü değildir. Yerel PNG indirmesi canlı tarayıcıda denenmedi. |
| [#455 gelişim incelemesi](https://github.com/ArdaNTM/JAS/pull/455) | 148 | Kesin uç 10/10; salt okunur sınır, kullanma/çalıştırma/sahip yetkisi kanıtı değildir. |
| [#456 Türkçe montaj komutu](https://github.com/ArdaNTM/JAS/pull/456) | 175 | Kesin uç 12/12; gerçek GLB ve otomatik 28/71 vaka. Kalan 43 çalıştırılmadı; fiziksel veya sesle kabul yok. |
| [#457 yerel takvim boşlukları](https://github.com/ArdaNTM/JAS/pull/457) | 213 | Kesin uç 10/10; yalnızca dosya girdisi. Gerçek takvim uygunluğunu veya kayıt yazmayı kanıtlamaz. |

#447 iki ayrı ebeveyni birleştiren izole donanım adayıdır; bu listedeki diğer adayları bir araya getirmez. #449 ve #451’in ortak tabanından sonra iki tarafta bir dosya değişmiş. #447 ile #456 arasında üç, #447 ile #457 arasında bir ortak dosya değişmiş. Bunlar inceleme sinyalleridir; gerçek birleşim çakışması veya birleştirme izni değildir. Dosya sayıları PR farkı değil, her adayın ana dala göre toplamıdır.

## Tekrar çalıştırma

Yetkili ayrı test kopyasında listedeki uzak dalları yerel `origin/<dal>` izleme kayıtlarına normal Git iş akışıyla önceden al. Sonra:

```sh
python core/scripts/audit_v2_candidate_graph.py docs/22_IMPLEMENTATION/AURA_V2_INTEGRATION_CANDIDATES.json
```

Araç ağ isteği yapmaz; eksik veya değişmiş yerel uçla sonuç vermez. Sığ depoda kanıtlanmayan üstsoy kesin sonuç sayılmaz. Aynı tabandan değişen dosyaları sayar, birleşim/kurulum/CI çalıştırmaz. İlk fiziksel kabul için #447’yi ayrı tutmak daha küçük tanı kapsamı verir. Diğer adaylar gerekiyorsa alan bazında ayrıca yeniden doğrulanmalı; izin veya ana dala birleştirme bu kayıttan çıkmaz.
