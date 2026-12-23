import assert from "node:assert/strict";
import { test } from "node:test";
import { CameraController } from "../../src/viz/camera.ts";

test("WASD moves the camera without the mouse, level with the floor, and stops with the key", () => {
  const cam = new CameraController(1.6);
  cam.set([0, 5, 20], [0, 1, 0]);
  const at = () => cam.camera.position.toArray();
  assert.equal(cam.keyDown("KeyX"), false);
  cam.keyDown("KeyW");
  for (let i = 0; i < 60; i++) cam.update(1 / 60);
  let p = at();
  assert.ok(Math.abs(p[2] - (20 - cam.flySpeed)) < 0.01 && Math.abs(p[1] - 5) < 1e-6, `${p}`);
  cam.keyUp("KeyW");
  assert.equal(cam.update(1), false);
  cam.keyDown("KeyD"); cam.update(1); cam.keyUp("KeyD");
  p = at();
  assert.ok(p[0] > 5, `${p}`);
  cam.keyDown("KeyE"); cam.update(1); cam.keyUp("KeyE");
  assert.ok(at()[1] > 10);
});
