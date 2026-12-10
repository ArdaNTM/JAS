"""Reopen the candidate twice, check exactly the two oral jaw shape keys."""
import bpy,numpy as np,sys,json,hashlib
from pathlib import Path

if not __debug__:
    raise RuntimeError("Kapsam denetimleri devre dışı bırakılamaz.")
src,dst,out=sys.argv[sys.argv.index("--")+1:]
out=Path(out)
names={"Dişler ve diş eti":"teeth_base","Dil":"tongue01","Derin • düzenlenebilir insan anatomisi":"base.001"}
def vec(x):return tuple(float(y) for y in x)
def native_stage(obj, weight):
 k=obj.data.shape_keys.key_blocks["jawOpen"]
 assert k.value==0.
 try:
  k.value=weight
  bpy.context.view_layer.update()
  e=obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
  m=e.to_mesh()
  try:
   return (np.array([vec(e.matrix_world@v.co) for v in m.vertices]),
           np.array([vec(n.vector) for n in m.corner_normals]),
           np.array([q.vertex_index for q in m.loops]))
  finally:e.to_mesh_clear()
 finally:
  k.value=0.
  bpy.context.view_layer.update()
def meshes(path):
 bpy.ops.wm.open_mainfile(filepath=path,use_scripts=False)
 body=next(o for o in bpy.context.scene.objects if o.get("aura_role")=="derin-kurgu")
 rig=body.parent
 assert not bpy.data.libraries
 m={}
 for o in rig.children_recursive:
  if o.type!="MESH":continue
  d=o.data
  keys=d.shape_keys.key_blocks if d.shape_keys else []
  p={}
  p["keys"]={k.name:np.array([vec(v.co) for v in k.data]) for k in keys}
  p["verts"]=np.array([vec(v.co) for v in d.vertices])
  p["weights"]=tuple(tuple((v.group,v.weight) for v in x.groups) for x in d.vertices)
  p["polys"]=tuple((tuple(x.vertices),x.material_index,x.use_smooth) for x in d.polygons)
  p["edges"]=tuple(tuple(e.vertices) for e in d.edges)
  p["uvs"]=tuple((u.name,tuple(vec(q.uv) for q in u.data)) for u in d.uv_layers)
  p["modifiers"]=tuple((mod.name,mod.type) for mod in o.modifiers)
  p["world"]=tuple(map(vec,o.matrix_world))
  p["materials"]=tuple((x.name,x.diffuse_color[:],x.surface_render_method,
    tuple((n.name,n.type,n.image.name if n.type=="TEX_IMAGE" else "",
       tuple((s.identifier,vec(s.default_value) if hasattr(s.default_value,"__len__") and not isinstance(s.default_value,str)
            else s.default_value) for s in n.inputs if hasattr(s,"default_value"))) for n in x.node_tree.nodes),
    tuple((l.from_node.name,l.from_socket.identifier,l.to_node.name,l.to_socket.identifier) for l in x.node_tree.links))
     for x in d.materials)
  p["values"]={k.name:k.value for k in keys}
  p["custom_normals"]=d.has_custom_normals
  p["normals"]=np.array([vec(v.vector) for v in d.corner_normals])
  d.calc_loop_triangles()
  p["tri_ids"]=np.array([tuple(t.vertices) for t in d.loop_triangles])
  if o.name in names:
   k=keys["jawOpen"]
   p["corner_ids"]=np.array([x.vertex_index for x in d.loops])
   p["stage_normals"]=np.array(k.normals_split_get()).reshape((-1,3))
   if o==body:
    p["c_evaluation"]=[native_stage(body,w) for w in (0.,1.)]
   assert keys["jawOpen"].relative_key.name=="Basis" and keys["jawOpen"].value==0.
  m[o.name]=p
 pin={i.name:hashlib.sha256(i.packed_file.data).hexdigest() for i in bpy.data.images if i.packed_file}
 bones=tuple((b.name,b.parent.name if b.parent else "",vec(b.head_local),vec(b.tail_local),b.use_deform,tuple(map(vec,b.matrix_local))) for b in rig.data.bones)
 return m,bones,pin
before,bones,pins=meshes(src)
after,bones2,pins2=meshes(dst)
assert before.keys()==after.keys() and len(before)==9
assert bones==bones2 and len(bones)==53 and pins==pins2 and len(pins)==17
proof={}
for name,a in before.items():
 b=after[name]; assert a.keys()==b.keys()
 for key in ["weights","polys","edges","uvs","modifiers","world","materials","values","custom_normals"]:
  assert a[key]==b[key],(name,key)
 for k in ("verts","normals","tri_ids"):assert np.array_equal(a[k],b[k]),(name,k)
 assert a["keys"].keys()==b["keys"].keys()
 for k,old in a["keys"].items():
  ch=b["keys"][k]
  if k!="jawOpen" or name not in names:
   assert np.array_equal(old,ch),(name,k)
   continue
  changed=np.any(ch!=old,axis=1)
  assert changed.any()
  limits=[]
  for weight in (.15,.23,.30,.48,1.):
   f0=a["verts"]+(old-a["verts"])*weight
   f1=b["verts"]+(ch-b["verts"])*weight
   ii=a["tri_ids"][changed[a["tri_ids"]].any(1)]
   v0=f0[ii];v1=f1[ii]
   n0=np.cross(v0[:,1]-v0[:,0],v0[:,2]-v0[:,0])
   n1=np.cross(v1[:,1]-v1[:,0],v1[:,2]-v1[:,0])
   q0=np.linalg.norm(n0,axis=1);q1=np.linalg.norm(n1,axis=1)
   ok=q0>1e-10
   assert np.all(q1[ok]>1e-10)
   area=q1[ok]/q0[ok]
   cos=np.sum(n0[ok]*n1[ok],axis=1)/q0[ok]/q1[ok]
   limits.append([weight,float(area.min()),float(area.max()),float(cos.min())])
  normal=a["stage_normals"]
  new_normal=b["stage_normals"]
  # Body key coordinates are relative to the stock basis; use native
  # evaluated skin with the original anthropometric recipe and masks.
  if "c_evaluation" in a:
   u0,u1=a["c_evaluation"]
   v0,v1=b["c_evaluation"]
   assert all(np.array_equal(aa,bb) for aa,bb in zip(u0,v0))
   assert np.array_equal(u0[2],u1[2]) and np.array_equal(v0[2],v1[2])
   basis_e,bnorm_e,corners_e=u0
   prior_e,prior_norm_e,_=u1
   next_e,next_norm_e,_=v1
   assert int(np.any(next_e!=prior_e,axis=1).sum())<=changed.sum()
  else:
   basis_e=a["verts"];prior_e=old;next_e=ch
   bnorm_e=a["normals"];corners_e=a["corner_ids"]
   prior_norm_e=normal;next_norm_e=new_normal
  proof[names[name]]={
      "position_rows":np.hstack((basis_e,prior_e,next_e)).tolist(),
      "corner_rows":np.hstack((corners_e.reshape((-1,1)),bnorm_e,prior_norm_e,next_norm_e)).tolist(),
      "count":int(changed.sum()),
      "max":float(np.linalg.norm(ch-old,axis=1).max()),
      "limits":limits,
  }
  print("AURA_DERIN_KEY_SCOPE",name,int(changed.sum()),proof[names[name]]["max"],limits,flush=True)
(out/"morph-native.json").write_text(json.dumps(proof,separators=(",",":")))
