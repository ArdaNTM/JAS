extends SceneTree
# Loaded only by the explicit launcher fixture in the first-party temp root.
const Model=preload("res://pose_memory.gd")
const ZERO:=[0,0,0,0,0,0,0]
const FIVE:=[0,0,0,0,5,0,0]

func _initialize()->void:
    call_deferred("_start")

func _start()->void:
    if references_and_limits() and drag_transactions() and bounded_history() and exact_a_b():
        print("AURA_DERIN_POSE_MEMORY_OK: kesin A/B, 24 adım, sınır ve sürükleme")
        quit()
    else:
        quit(2)

func deny(message:String)->bool:
    printerr(message)
    return false

func references_and_limits()->bool:
    var model:=Model.new()
    var copy:=model.values()
    copy[0]=29
    if model.values()!=PackedInt32Array(ZERO):
        return deny("Dışta değiştirilen dizi nötr pozu değiştirdi.")
    if model.commit(PackedInt32Array([0])) or model.commit(PackedInt32Array([0,0,0,0,0,0,0,0])):
        return deny("Eksik veya fazladan alanlı poz tanındı.")
    if model.commit(PackedInt32Array([0,46,0,0,0,0,0])) or model.commit(PackedInt32Array([0,-1,0,0,0,0,0])):
        return deny("Sınır dışı poz geçerli sayıldı.")
    if model.set_tick(-1,15) or model.set_tick(7,15) or model.set_tick(0,46) or model.set_tick(6,-1):
        return deny("Sınır ve mimik kimliği denetimi uygulanmadı.")
    if model.clear_slot("x") or model.capture("x") or model.apply("x") or model.has_slot("x"):
        return deny("Desteklenmeyen karşılaştırma yuvası açıldı.")
    if model.undo() or model.redo() or model.neutral() or model.undo_depth()!=0:
        return deny("Nötr geçmişte olmayan bir değişiklik gösterildi.")
    return true

func drag_transactions()->bool:
    var model:=Model.new()
    if not model.set_tick(4,5) or not model.begin() or model.begin():
        return deny("Sürükleme başlangıcı yalnız bir kez olmalı.")
    if not model.set_tick(4,10) or not model.set_tick(4,20) or not model.set_tick(4,30):
        return deny("Ara mimikler gerçekleşmedi.")
    if model.undo_depth()!=1 or model.redo_depth()!=0 or model.undo() or model.redo():
        return deny("Ara sürükleme yeni geçmiş adımı açtı.")
    if model.capture("A") or model.apply("A") or model.neutral() or model.commit(PackedInt32Array(ZERO)):
        return deny("Sürükleme sırasında bağımsız geçmiş değişti.")
    if not model.finish() or model.undo_depth()!=2 or model.finish():
        return deny("Sürükleme tek adım olarak tamamlanmadı.")
    if not model.undo() or model.values()!=PackedInt32Array(FIVE):
        return deny("Sürükleme geri alınınca ilk ağırlığa dönmedi.")
    if not model.begin() or not model.set_tick(4,30) or not model.set_tick(4,5) or model.finish():
        return deny("Sürükleme ilk değerine dönerse geçmiş değişmemeli.")
    if model.redo_depth()!=1 or not model.redo() or model.values()[4]!=30:
        return deny("Etkisiz sürükleme yineleme geçmişini sildi.")
    if not model.undo() or not model.set_tick(4,12) or model.redo_depth()!=0:
        return deny("Yeni mimik eski yineleme dalını korudu.")
    return true

func bounded_history()->bool:
    var model:=Model.new()
    for i in range(1,40):
        if not model.set_tick(4,i):
            return deny("Sınır altındaki tek mimik değişmedi.")
    if model.undo_depth()!=24 or model.values()[4]!=39:
        return deny("Yakın geçmiş için 24 adım sınırı uygulanmadı.")
    for i in 24:
        if not model.undo() or model.values()[4]!=38-i:
            return deny("Geri alma en son adımları yanlış sırada açtı.")
    if model.undo() or model.values()[4]!=15 or model.redo_depth()!=24:
        return deny("Eski geçmiş sınır dışına taşındı.")
    for i in 24:
        if not model.redo() or model.values()[4]!=16+i:
            return deny("Yineleme kaydı bozuldu.")
    if model.redo() or model.undo_depth()!=24:
        return deny("Yineleme tamamlandığında sınır korunmadı.")
    return true

func exact_a_b()->bool:
    var model:=Model.new()
    var a:=PackedInt32Array([1,0,0,45,20,0,9])
    var b:=PackedInt32Array([0,23,1,45,1,11,0])
    if not model.blended(50).is_empty() or not model.commit(a) or not model.capture("A"):
        return deny("A ilk bağımsız bileşim olarak saklanmadı.")
    if not model.blended(50).is_empty() or not model.commit(b) or not model.capture("B"):
        return deny("Geçerli B seçilmeden karışım oluştu.")
    if not model.blended(-1).is_empty() or not model.blended(101).is_empty():
        return deny("Karışım yüzde sınırını aşabiliyor.")
    if model.blended(0)!=a or model.blended(100)!=b or model.blended(50)!=PackedInt32Array([1,12,1,45,11,6,5]):
        return deny("Karışım uçları veya yarım adım yuvarlaması değişti.")
    var reloaded:=model.slot("A")
    reloaded[0]=20
    b[0]=35
    if model.slot("A")!=a or model.slot("B")[0]!=0 or model.values()[0]!=0:
        return deny("Kopya değişikliği karşılaştırmayı değiştirdi.")
    if not model.apply("A") or model.values()!=a or model.undo_depth()!=3:
        return deny("A’yı uygulamak tek geçmiş adımı olmadı.")
    if model.apply("A") or model.undo_depth()!=3:
        return deny("Aynı ifadeyi uygulamak yeni adım açtı.")
    if not model.clear_slot("B") or model.apply("B") or not model.blended(50).is_empty() or model.undo_depth()!=3:
        return deny("B’yi unutma hareket geçmişini veya karışımı yanlış etkiledi.")
    if not model.undo() or model.values()[0]!=0 or model.has_slot("B"):
        return deny("Mimik geçmişi silinen karşılaştırma yuvasını geri getirdi.")
    return true
