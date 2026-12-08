/** Uses a genuine authored Blender GLB; injects invalid metadata only for parser tests. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import geometry from "../tools/story-garden-editor/geometry.js";

const raw=readFileSync(process.argv[2]);
const local=raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength);
const model=geometry.decode(local);
assert.ok(model.parts.length>=40 && model.triangles>=500);
assert.ok(model.parts.some(p=>p.label.includes("mor-sol")));
assert.ok(model.parts.some(p=>p.material.name==="Mor yaprak çanağı"&&p.material.hasTexture));
assert.ok(model.max[0]-model.min[0]>7);
assert.ok(model.parts.every(p=>p.vertices.length===p.triangles*18));

function glb(edit) {
  const size=raw.readUInt32LE(12);
  const object=JSON.parse(raw.subarray(20,20+size).toString("utf8"));
  edit(object);
  const text=Buffer.from(JSON.stringify(object));
  const pad=Buffer.alloc((4-text.length%4)%4,0x20);
  const bin=raw.subarray(20+size);
  const header=Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67,0);
  header.writeUInt32LE(2,4);
  header.writeUInt32LE(20+text.length+pad.length+bin.length,8);
  header.writeUInt32LE(text.length+pad.length,12);
  header.writeUInt32LE(0x4e4f534a,16);
  const res=Buffer.concat([header,text,pad,bin]);
  return res.buffer.slice(res.byteOffset,res.byteOffset+res.byteLength);
}
for(const modify of [
  o=>{o.images[0].uri="https://example.invalid/no-texture";},
  o=>{o.extensionsRequired=["KHR_draco_mesh_compression"];},
  o=>{o.extensionsUsed=["EXT_meshopt_compression"];},
  o=>{o.animations=[{}];},
  o=>{o.skins=[{}];},
  o=>{o.meshes[0].primitives[0].targets=[{POSITION:0}];},
  o=>{o.accessors[o.meshes[0].primitives[0].attributes.POSITION].count=5e8;},
  o=>{const idx=o.scenes[0].nodes[0];o.nodes[idx].children.push(idx);},
  o=>{o.meshes[0].primitives[0].mode=0;},
  o=>{const a=o.meshes[0].primitives[0].attributes.POSITION;o.accessors[a].byteOffset=2**24;},
])assert.throws(()=>geometry.decode(glb(modify)),/sabit bahçe geometrisi/);

console.log(`PASS actual authored Blender GLB: ${model.parts.length} parts / ${model.triangles} triangles; ten unsupported/unsafe profiles denied.`);
