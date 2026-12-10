extends RefCounted
## Pure, bounded examination state. No filesystem, engine object or authority.
## Integer percent ticks preserve exact undo and symmetric A/B comparison.
const SIZE:=7
const MAXIMUM:=45
const CAPACITY:=24
const BASE:= [0,0,0,0,0,0,0]

var _current:=PackedInt32Array(BASE)
var _past:Array[PackedInt32Array]=[]
var _future:Array[PackedInt32Array]=[]
var _begin:=PackedInt32Array()
var _slots:Dictionary={}

func values()->PackedInt32Array:
    return _current.duplicate()

func active_drag()->bool:
    return not _begin.is_empty()

func undo_depth()->int:
    return _past.size()

func redo_depth()->int:
    return _future.size()

func valid(values_in:PackedInt32Array)->bool:
    if values_in.size()!=SIZE:
        return false
    for value in values_in:
        if value<0 or value>MAXIMUM:
            return false
    return true

func begin()->bool:
    if active_drag():
        return false
    _begin=values()
    return true

func finish()->bool:
    if not active_drag():
        return false
    var started:=_begin
    _begin=PackedInt32Array()
    if started==_current:
        return false
    _push(_past,started)
    _future.clear()
    return true

func set_tick(index:int,tick:int)->bool:
    if index<0 or index>=SIZE or tick<0 or tick>MAXIMUM or _current[index]==tick:
        return false
    var next:=values()
    next[index]=tick
    if active_drag():
        _current=next
        return true
    return commit(next)

func commit(pose:PackedInt32Array)->bool:
    if active_drag() or not valid(pose) or pose==_current:
        return false
    _push(_past,_current)
    _future.clear()
    _current=pose.duplicate()
    return true

func neutral()->bool:
    return commit(PackedInt32Array(BASE))

func undo()->bool:
    if active_drag() or _past.is_empty():
        return false
    _push(_future,_current)
    _current=_past.pop_back()
    return true

func redo()->bool:
    if active_drag() or _future.is_empty():
        return false
    _push(_past,_current)
    _current=_future.pop_back()
    return true

func _push(history:Array[PackedInt32Array],pose:PackedInt32Array)->void:
    history.append(pose.duplicate())
    if history.size()>CAPACITY:
        history.pop_front()

func known_slot(label:String)->bool:
    return label=="A" or label=="B"

func has_slot(label:String)->bool:
    return known_slot(label) and _slots.has(label)

func capture(label:String)->bool:
    if not known_slot(label) or active_drag():
        return false
    _slots[label]=values()
    return true

func slot(label:String)->PackedInt32Array:
    if not has_slot(label):
        return PackedInt32Array()
    return (_slots[label] as PackedInt32Array).duplicate()

func apply(label:String)->bool:
    if not has_slot(label):
        return false
    return commit(slot(label))

func clear_slot(label:String)->bool:
    if not has_slot(label) or active_drag():
        return false
    return _slots.erase(label)

func blended(percent:int)->PackedInt32Array:
    if percent<0 or percent>100 or not has_slot("A") or not has_slot("B"):
        return PackedInt32Array()
    var first:=slot("A")
    var last:=slot("B")
    var result:=PackedInt32Array()
    for i in SIZE:
        result.append(roundi(float(first[i]*(100-percent)+last[i]*percent)/100.))
    return result
