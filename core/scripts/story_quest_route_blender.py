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


def mount_passages(scene_collection,root,room,plan,sha):
    import bpy
    from story_quest_passage_plan import coordinates,ends,extras_for

    for key,role,endpoint in ends(plan,room):
        marker=bpy.data.objects.new(f"Geçit · {endpoint['ad']}",None)
        marker.empty_display_type="ARROWS"
        marker.empty_display_size=.34
        marker.location=coordinates(endpoint)
        marker.parent=root
        for field,value in extras_for(key,role,endpoint,sha).items():
            marker[field]=value
        scene_collection.objects.link(marker)
