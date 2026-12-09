"""Movable authored clue anchors for the existing original scene export."""
from story_quest_route_plan import marker_position


def mount(scene_collection,root,step,index,sha,cast,staging,player=None,*,expanded=False):
    import bpy
    marker=bpy.data.objects.new(f"Görev ipucu {index+1} · {step['mekan']}",None)
    marker.empty_display_type="CIRCLE"
    marker.empty_display_size=.28
    marker.location=marker_position(step,[actor["id"] for actor in cast],staging,expanded=expanded)
    marker.parent=root
    marker["aura_route_step"]=index
    marker["aura_route_actor"]=step["karakter"] or ""
    marker["aura_route_source"]=sha
    if player is not None:marker["aura_route_player"]=player
    if step.get("sohbet") is not None:marker["aura_route_dialogue"]=True
    scene_collection.objects.link(marker)
    return marker
