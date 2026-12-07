import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { parseSceneFileRequest, sceneFileFormats } from "../src/spatial/sceneFileRequest.ts";
import { checkUnsupportedSceneFile, sceneFileSubmitFixture } from "../benchmarks/unsupported-scene-file-evidence.mjs";

test("bounded Turkish and English model-file syntax is isolated from chat, documents and compound requests", () => {
  for (const [phrase, format] of [["OYUNCAK ROBOTU GLB OLARAK DIŞA AKTAR!", "GLB"],
    ["Oyuncak robotu .step biçiminde dışa aktar.", "STEP"], ["EXPORT THE TOY ROBOT TO FBX", "FBX"]]) {
    assert.deepEqual(parseSceneFileRequest(phrase), { target: "toy-robot-v1", format });
  }
  for (const unrelated of ["Export the invoice as FBX", "Export the toy robot as FBX and email it", "Modeli C:/test.fbx olarak dışa aktar",
    "“Export the toy robot as FBX”", "Export the toy robot as draft", "Export the toy robot as\nFBX", "Oyuncak robotu FBX olarak dışa aktar?"]) {
    assert.equal(parseSceneFileRequest(unrelated), null, unrelated);
  }
  assert.deepEqual(sceneFileFormats("toy-robot-v1", false), ["GLB"]);
  assert.deepEqual(sceneFileFormats("lamp-v1", false), ["GLB", "STL"]);
  assert.deepEqual(sceneFileFormats("lamp-v1", true), ["GLB"]);
});

test("production task form answers in natural Turkish without preparing an alternate export or dispatching", () => {
  assert.equal(checkUnsupportedSceneFile().forwardedToCore, 0);
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /localSceneFileDraft \? "Dosya biçimini kontrol et"/);
  assert.match(app, /role="status"[^>]*>\{localSceneStatus\}/);
  const flow = sceneFileSubmitFixture();
  flow.submitChat("Export the toy robot as FBX.");
  assert.deepEqual(flow.read().chat, ["Export the toy robot as FBX."]);
  assert.equal(flow.read().status, "");
  const scope = sceneFileSubmitFixture();
  scope.scope({ hologramModelId: "house-v1", hologramTarget: "Küçük modern mavi ev" });
  scope.submit("Export the toy robot as FBX.");
  assert.match(scope.read().status, /önce ilgili yerel 3B modeli aç/);
  scope.scope({ drawer: true });
  scope.submit("Export the model as FBX.");
  assert.match(scope.read().status, /önce ilgili yerel 3B modeli aç/);
  scope.scope({ hologramModelId: "lamp-v1", hologramTarget: "Masa lambası · mavi · ölçek %100 · parçalar ayrı" });
  scope.submit("Modeli STL biçiminde dışa aktar.");
  assert.match(scope.read().status, /STL .* desteklenmiyor.*GLB/);
  scope.scope({ hologramModelId: "lamp-v1", hologramTarget: "Masa lambası · mavi · ölçek %100" });
  scope.submit("Modeli STL biçiminde dışa aktar.");
  assert.match(scope.read().status, /STL olarak indir/);
  assert.deepEqual(scope.read().forwarded, []);
  scope.submit("Export the invoice as FBX");
  assert.deepEqual(scope.read().forwarded, ["Export the invoice as FBX"]);
});
