extends "res://review.gd"
## Test only: render the real paired reviewer controls in Compatibility mode.
func _initialize()->void:
    call_deferred("_frames")

func take(name:String, folder:String)->bool:
    for frame in 3:
        await RenderingServer.frame_post_draw
    var a:=camera.get_viewport().get_texture().get_image()
    var b:=side_camera.get_viewport().get_texture().get_image()
    if a==null or b==null or a.is_empty() or b.is_empty():
        return false
    return a.save_png(folder.path_join(name+"-front.png"))==OK and b.save_png(folder.path_join(name+"-side.png"))==OK

func _frames()->void:
    await _start()
    if hair_menu==null or hair_menu.selected!=0 or hair.changed:
        fail("Başlangıç özgün olmalı."); return
    var folder:=OS.get_environment("AURA_CAPTURE_PATH")
    if folder.is_empty() or not folder.is_absolute_path() or not DirAccess.dir_exists_absolute(folder):
        fail("Ayrı mevcut kanıt klasörü gerekli."); return
    pairing.set_pressed(true)
    request_closeup(0)
    await process_frame
    await process_frame
    if not await take("original",folder):
        fail("Özgün önizleme alınamadı."); return
    hair.target.hide()
    if not await take("original-without-hair",folder):
        fail("Ayrı saç katkısı ölçülemedi."); return
    hair.target.show()
    hair_menu.item_selected.emit(1)
    if not hair.changed or not await take("trial",folder):
        fail("Deneme önizlemesi alınamadı."); return
    hair.target.hide()
    if not await take("trial-without-hair",folder):
        fail("Deneme saç katkısı ayrı ölçülemedi."); return
    hair.target.show()
    hair_menu.item_selected.emit(0)
    if hair.changed or not await take("restored",folder):
        fail("Özgün görünüm geri dönmedi."); return
    print("AURA_PRODUCT_NATIVE_HAIR_PAIRS")
    quit(0)
