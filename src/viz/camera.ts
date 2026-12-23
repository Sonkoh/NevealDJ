/**
 * Camera controller: orbit (Alt+LMB / MMB orbit, Shift+MMB pan, wheel dolly) and Unreal-style fly
 * (hold RMB to look, WASD move, Q/E down/up, Shift fast, wheel while flying = speed). WASD and Q/E also work without
 * the mouse: then W/S walk level with the floor, whatever the camera looks at.
 * Smooth preset transitions. Pure state + explicit event handlers (wired by the Visualizer).
 */
import * as THREE from "three";

export class CameraController {
  readonly camera: THREE.PerspectiveCamera;
  readonly target = new THREE.Vector3(0, 2, 0);
  yaw = 0; // radians, 0 = looking towards -Z
  pitch = -0.25;
  dist = 20;
  flying = false;
  flySpeed = 6;
  private keys = new Set<string>();
  private anim: { t: number; dur: number; p0: THREE.Vector3; t0: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3 } | null = null;
  changed = true;
  private _v = new THREE.Vector3();
  private _f = new THREE.Vector3();
  private _r = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(50, aspect, 0.1, 600);
    this.apply();
  }

  /** forward unit vector from yaw/pitch */
  forward(out: THREE.Vector3): THREE.Vector3 {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  apply(): void {
    const f = this.forward(this._f);
    this.camera.position.copy(this.target).addScaledVector(f, -this.dist);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
    this.changed = true;
  }

  set(position: ArrayLike<number>, target: ArrayLike<number>): void {
    this.anim = null;
    this.setRaw(position[0], position[1], position[2], target[0], target[1], target[2]);
  }

  private setRaw(px: number, py: number, pz: number, tx: number, ty: number, tz: number): void {
    this.target.set(tx, ty, tz);
    const dx = tx - px, dy = ty - py, dz = tz - pz;
    const d = Math.hypot(dx, dy, dz) || 0.001;
    this.dist = d;
    this.pitch = Math.asin(Math.max(-1, Math.min(1, dy / d)));
    this.yaw = Math.atan2(-dx, -dz);
    this.apply();
  }

  transitionTo(position: ArrayLike<number>, target: ArrayLike<number>, dur = 0.7): void {
    this.anim = {
      t: 0,
      dur,
      p0: this.camera.position.clone(),
      t0: this.target.clone(),
      p1: new THREE.Vector3(position[0], position[1], position[2]),
      t1: new THREE.Vector3(target[0], target[1], target[2]),
    };
  }

  get animating(): boolean {
    return this.anim !== null;
  }

  orbit(dx: number, dy: number): void {
    this.anim = null;
    this.yaw -= dx * 0.005;
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - dy * 0.005));
    this.apply();
  }

  pan(dx: number, dy: number, viewportH: number): void {
    this.anim = null;
    const s = (2 * this.dist * Math.tan((this.camera.fov * Math.PI) / 360)) / Math.max(1, viewportH);
    const e = this.camera.matrixWorld.elements;
    this._r.set(e[0], e[1], e[2]);
    this._v.set(e[4], e[5], e[6]);
    this.target.addScaledVector(this._r, -dx * s).addScaledVector(this._v, dy * s);
    this.apply();
  }

  dolly(delta: number): void {
    this.anim = null;
    if (this.flying) {
      this.flySpeed = Math.max(0.5, Math.min(60, this.flySpeed * Math.pow(1.15, -Math.sign(delta))));
      return;
    }
    const k = Math.pow(1.0015, delta);
    const nd = Math.max(0.3, Math.min(400, this.dist * k));
    if (nd < 0.6 && k < 1) {
      // push the target forward instead of getting stuck
      const f = this.forward(this._f);
      this.target.addScaledVector(f, this.dist * (1 - k));
    } else this.dist = nd;
    this.apply();
  }

  /** fly look: rotate around the camera position */
  look(dx: number, dy: number): void {
    this.anim = null;
    const pos = this._v.copy(this.camera.position);
    this.yaw -= dx * 0.0035;
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - dy * 0.0035));
    const f = this.forward(this._f);
    this.target.copy(pos).addScaledVector(f, this.dist);
    this.apply();
  }

  keyDown(code: string): boolean {
    if (code === "KeyW" || code === "KeyA" || code === "KeyS" || code === "KeyD" || code === "KeyQ" || code === "KeyE" || code === "ShiftLeft" || code === "ShiftRight") {
      this.keys.add(code);
      if (!code.startsWith("Shift")) this.anim = null;
      return true;
    }
    return false;
  }

  keyUp(code: string): void {
    this.keys.delete(code);
  }

  clearKeys(): void {
    this.keys.clear();
  }

  /** advance animation / fly movement. returns true when the camera moved */
  update(dt: number): boolean {
    let moved = false;
    if (this.anim) {
      const a = this.anim;
      a.t += dt;
      let u = Math.min(1, a.t / a.dur);
      u = u * u * (3 - 2 * u);
      const p = this._v.copy(a.p0).lerp(a.p1, u);
      const t = this._r.copy(a.t0).lerp(a.t1, u);
      this.setRaw(p.x, p.y, p.z, t.x, t.y, t.z);
      if (a.t >= a.dur) this.anim = null;
      moved = true;
    }
    if (this.keys.size) {
      const fast = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? 4 : 1;
      const s = this.flySpeed * fast * dt;
      const f = this.forward(this._f);
      if (!this.flying) f.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const e = this.camera.matrixWorld.elements;
      this._r.set(e[0], e[1], e[2]);
      const mv = this._v.set(0, 0, 0);
      if (this.keys.has("KeyW")) mv.add(f);
      if (this.keys.has("KeyS")) mv.sub(f);
      if (this.keys.has("KeyD")) mv.add(this._r);
      if (this.keys.has("KeyA")) mv.sub(this._r);
      if (this.keys.has("KeyE")) mv.y += 1;
      if (this.keys.has("KeyQ")) mv.y -= 1;
      if (mv.lengthSq() > 0) {
        mv.normalize().multiplyScalar(s);
        this.target.add(mv);
        this.apply();
        moved = true;
      }
    }
    return moved;
  }
}
