# Gözlemle değişen sahne ışığı

Sürüm 4–7 ayrı paket rotalarında, **Sahne ışığı** ile bir mekânın
önceki ve sonraki ışığını yaz. En çok üç kesin mekândan her birine
bir veya iki nokta ışığı yerleştir. Bir yerel gözlem, ışıkların geçişini
başlatır. Başka mekânın aynı adlı dilimi veya önceki gözlem, bunu başlatmaz.

Her ışığın kimliği, yatay konumu, derinliği, yüksekliği ve menzili iki
durumda da aynı kalır. Renk ve gücü ayrı seç; iki durumda da aynı
değerleri bırakma. Işık aralığı, mekânın zemini, çarpışma geometrisi,
oyuncusu, rota seçenekleri ve eşikleri değişmez. Tarayıcı planı gösterir
ve indirir; Godot ya da Blender çalıştırmaz.

```text
python core/scripts/story_project_connector.py goster --calisma PROJE --teslim-onayi TESLIM_IZI --plan ROTA.json --sahne-isigi ISIK.json
python core/scripts/story_project_connector.py uret --calisma PROJE --teslim-onayi TESLIM_IZI --plan ROTA.json --onay ROTA_IZI --sahne-isigi ISIK.json --isik-onayi ISIK_IZI --cikti YENI_KLASOR
```

- Çıktıda `isik-kaynaklari` altında ayrı Blender ışık düzeni bulunur.
  İlk kare başlangıç, 31. kare ise gözlemden sonraki renk ve güçtür.
  Düzen, odanın asıl Blender modelini veya dokularını içermez; ortak
  koordinatları korunarak gözden geçirilmiş özgün mekâna eklenebilir.
- Normal glTF nokta ışıkları iki ayrı dosyaya alınır. `isiklar` altında
  Godot’ta düzenlenebilen bağımsız `OmniLight3D` sahneleri de vardır.
  Blender değerleri watt cinsindedir. Taşınabilir Godot incelemesindeki
  uyumluluk çizicisinde fiziksel lümen ölçümü hedeflenmez; sabit bir ölçekle
  renk ve ışık gücü oranı korunur.
- Oyun yalnız doğrulanmış, dış kaynağa bağlı olmayan normal ışıkları kullanır. E ile
  doğru gözlem incelendiğinde 600 ms boyunca ikinci duruma geçer.
  Çıkış sonrası açılma durumu taşınmaz; sonraki ziyarette ışık yeniden
  başlangıç değerindedir. Aynı rota için farklı dekor veya ışık
  onayı eski yerel varış kaydını devralmaz.
