import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeCreativeScene, roomStyle } from "../src/components/creativeScenes.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { readLocalGlbModel } from "../src/spatial/localGlbPreview.ts";
import { OFFICE_DESK_PLACEMENTS, officeDeskPlacement, parseOfficeDeskPlacement, targetWithOfficeDesk } from "../src/components/officeDeskPlacement.ts";

const title = "Küçük modern mavi çalışma odası tasarla";
const groupName = "Çalışma masası ve sandalye";
const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-6,`${a} vs ${b}`);

test("reviewed Turkish desk commands are bounded and revert to the unmodified office title", () => {
  assert.equal(parseOfficeDeskPlacement("Hey AURA, çalışma masasını sola taşı!"), "sol");
  assert.equal(parseOfficeDeskPlacement("Masasını sağa taşı"), "sağ");
  assert.equal(parseOfficeDeskPlacement("Çalışma masasının yerini sıfırla"), "orta");
  assert.equal(parseOfficeDeskPlacement("Çalışma masasını 2 metre sola taşı"), null);
  assert.equal(parseOfficeDeskPlacement("Çalışma masasını sola taşı\nsonra kaydet"), null);
  const moved = targetWithOfficeDesk(targetWithOfficeDesk(title, "sol"), "sağ");
  assert.equal(officeDeskPlacement(moved).id, "sağ");
  assert.equal(moved.split(" · ").length, 2);
  assert.equal(targetWithOfficeDesk(moved, "orta"), title);
  assert.deepEqual(roomStyle(moved), roomStyle(title));
});

test("desk, monitor and chair follow the assembly shift but shelf, walls and lounge are unchanged", () => {
  const ordinary = makeCreativeScene("room-v1", title);
  for (const { id, offset } of OFFICE_DESK_PLACEMENTS) {
    const moved = makeCreativeScene("room-v1", targetWithOfficeDesk(title, id));
    const desk = moved.getObjectByName(groupName);
    near(desk.position.x, offset);
    for (const name of ["Monitör", "Ofis sandalyesi"]) {
      assert.equal(moved.getObjectByName(name).parent, desk);
      assert.deepEqual(moved.getObjectByName(name).position, ordinary.getObjectByName(name).position);
    }
    const staticParts = model => model.getObjectByName("Mobilya ve yerleşim").children.filter(node => node.name !== groupName).map(node => node.position.toArray());
    assert.deepEqual(staticParts(moved), staticParts(ordinary));
    assert.deepEqual(moved.getObjectByName("Duvar ve pencere").children.map(node => node.position.toArray()),
      ordinary.getObjectByName("Duvar ve pencere").children.map(node => node.position.toArray()));
  }
  assert.equal(makeCreativeScene("room-v1", targetWithOfficeDesk("Oturma odası tasarla", "sağ")).getObjectByName(groupName), undefined);
});

test("GLB exports the shifted assembly and reopens into a valid local preview", async () => {
  const former = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(data => { this.result = data; this.onloadend?.(); }); }
  };
  try {
    for (const { id, offset } of OFFICE_DESK_PLACEMENTS) {
      const bytes = await exportCreativeGlb(makeCreativeScene("room-v1", targetWithOfficeDesk(title,id)));
      const size = new DataView(bytes).getUint32(12,true);
      const json = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,size)));
      const desk = json.nodes.find(node => node.name === groupName);
      near(desk.translation?.[0] ?? desk.matrix?.[12] ?? 0,offset);
      assert.ok(desk.children.some(index => json.nodes[index].name === "Monitör"));
      assert.ok(readLocalGlbModel(bytes).assembly.points.length > 10);
    }
  } finally { if (former === undefined) delete globalThis.FileReader; else globalThis.FileReader = former; }
});

test("the actual native picker shows the selected mode and App mounts it only for the open office", async () => {
  const {default: React} = await import("react");
  const {renderToStaticMarkup} = await import("react-dom/server");
  const {createServer} = await import("vite");
  const server = await createServer({root:fileURLToPath(new URL("..",import.meta.url)),configFile:false,
    server:{middlewareMode:true,ws:false},appType:"custom",esbuild:{jsx:"automatic"}});
  try {
    const {default: Picker} = await server.ssrLoadModule("/src/components/OfficeDeskPlacementPicker.tsx");
    const html = renderToStaticMarkup(React.createElement(Picker,{current:"sol",disabled:false,onSelect:()=>assert.fail()}));
    assert.match(html,/aria-pressed="true">Sol/);
    assert.match(html,/aria-pressed="false">Varsayılan/);
    assert.match(html,/aria-pressed="false">Sağ/);
    const app = readFileSync(new URL("../src/App.tsx",import.meta.url),"utf8");
    assert.match(app,/officeSceneOpen && <OfficeDeskPlacementPicker/);
    assert.match(app,/hologramModelId === "room-v1" &&\s*Boolean\(hologramTarget\) && roomStyle\(hologramTarget\).layout === "office"/);
    assert.match(app,/if \(blocked \|\| !officeSceneOpen\) return;/);
  } finally { await server.close(); }
});
