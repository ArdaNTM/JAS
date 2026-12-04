import assert from "node:assert/strict";
import { test } from "node:test";
import { BufferGeometry, Group, LineBasicMaterial, LineSegments, PerspectiveCamera, Scene, Vector3 } from "three";
import { CanvasHologramRenderer } from "../src/components/CanvasHologramRenderer.ts";

test("projects the same transformed scene via Canvas, including hidden-group filtering", () => {
  const calls = [];
  const ctx = Object.fromEntries(["setTransform","clearRect","beginPath","arc","fill","moveTo","lineTo","stroke"]
    .map(name => [name, (...args) => calls.push([name, ...args])]));
  const canvas = { width: 0, height: 0, getContext(type) { assert.equal(type, "2d"); return ctx; } };
  const makeLine = () => new LineSegments(new BufferGeometry().setFromPoints([
    new Vector3(-1, 0, 0), new Vector3(1, 0, 0),
  ]), new LineBasicMaterial());
  const scene = new Scene();
  const moving = new Group();
  moving.position.y = .3;
  moving.add(makeLine());
  scene.add(moving);
  const hidden = new Group();
  hidden.visible = false;
  hidden.add(makeLine());
  scene.add(hidden);
  const camera = new PerspectiveCamera(38, 1, .1, 100);
  camera.position.z = 5;
  const renderer = new CanvasHologramRenderer(canvas);
  renderer.setSize(300, 300);
  renderer.render(scene, camera);
  assert.equal(calls.filter(([op]) => op === "lineTo").length, 1);
  const from = calls.find(([op]) => op === "moveTo");
  const to = calls.find(([op]) => op === "lineTo");
  assert.ok(from[1] < 150 && to[1] > 150);
  assert.ok(from[2] < 150 && to[2] === from[2]);
  renderer.dispose();
  assert.equal(canvas.width, 0);
  assert.equal(canvas.height, 0);
});
