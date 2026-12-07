import * as THREE from 'three';
import { IS_SOLID } from '../blocks/BlockRegistry';
import { BlockId } from '../types/blocks';
import { World } from '../world/World';

const EPS = 0.0001;

export class PlayerController {
  public readonly position = new THREE.Vector3(4.5, 25.2, -0.8);
  public readonly velocity = new THREE.Vector3();
  public yaw = -Math.PI * 0.44;
  public pitch = -0.06;
  public isFlying = false;
  public isSprinting = false;
  public isSneaking = false;
  public onGround = false;
  public isInWater = false;
  public isEyeUnderwater = false;

  public walkBobPhase = 0;
  public walkBobAmount = 0;

  public readonly halfWidth = 0.28;
  public readonly height = 1.76;
  public readonly eyeOffsetStand = 1.56;
  public readonly eyeOffsetSneak = 1.32;
  private currentEyeOffset = 1.56;

  private readonly keys = new Set<string>();
  private readonly charKeys = new Set<string>();
  private lastSpacePress = 0;
  private lastWPress = 0;
  private sprintLatched = false;
  private stepTimer = 0;
  private isDraggingLook = false;
  private dragDistance = 0;
  private pointerLocked = false;
  private inputActive = false;

  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _forward = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _moveDir = new THREE.Vector3();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly onFootstep: (x: number, y: number, z: number) => void,
    private readonly onWaterSplash?: () => void,
    private readonly onLand?: () => void
  ) {
    this.bindInput();
  }

  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  public wasDragLook(): boolean {
    return this.dragDistance > 4;
  }

  public spawnAt(x: number, y: number, z: number, yaw: number, pitch: number): void {
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = pitch;
    this.isFlying = false;
    this.isSprinting = false;
    this.isSneaking = false;
    this.sprintLatched = false;
    this.onGround = false;
    this.walkBobAmount = 0;
  }

  public resetKeys(): void {
    this.keys.clear();
    this.charKeys.clear();
    this.isDraggingLook = false;
    this.sprintLatched = false;
    this.isSprinting = false;
    this.isSneaking = false;
  }

  public requestPointerLock(): void {
    if (document.pointerLockElement !== this.canvas) {
      try {
        const res = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // Ignore pointer lock denial in embedded/sandboxed frames
      }
    }
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }
  }

  public toggleFlight(): boolean {
    this.isFlying = !this.isFlying;
    if (this.isFlying) {
      this.velocity.y = Math.max(0, this.velocity.y);
      this.onGround = false;
    }
    return this.isFlying;
  }

  public intersectsBlock(bx: number, by: number, bz: number): boolean {
    const minX = this.position.x - this.halfWidth;
    const maxX = this.position.x + this.halfWidth;
    const minY = this.position.y;
    const maxY = this.position.y + this.height;
    const minZ = this.position.z - this.halfWidth;
    const maxZ = this.position.z + this.halfWidth;

    return (
      maxX > bx && minX < bx + 1 &&
      maxY > by && minY < by + 1 &&
      maxZ > bz && minZ < bz + 1
    );
  }

  public updateTitleOrbit(elapsed: number): void {
    this.inputActive = false;
    const angle = elapsed * 0.085 - 0.55;
    const radius = 19.5;
    const cx = 3.0 + Math.cos(angle) * radius;
    const cz = -1.5 + Math.sin(angle) * radius;
    const cy = 32.5 + Math.sin(elapsed * 0.25) * 1.4;

    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(2.5, 25.2, -1.5);
  }

  private isForwardHeld(): boolean {
    return this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.charKeys.has('ㅈ');
  }

  private isBackwardHeld(): boolean {
    return this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.charKeys.has('ㄴ');
  }

  private isLeftHeld(): boolean {
    return this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.charKeys.has('ㅁ');
  }

  private isRightHeld(): boolean {
    return this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.charKeys.has('ㅇ');
  }

  public update(dt: number, world: World, active: boolean): void {
    this.inputActive = active;
    if (!active) return;

    const clampedDt = Math.min(dt, 0.05);

    // Auto-unstuck guard if spawned or pushed inside a solid block
    this.ensureUnstuck(world);

    this._forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    const fwdHeld = this.isForwardHeld();
    this._moveDir.set(0, 0, 0);
    if (fwdHeld) this._moveDir.add(this._forward);
    if (this.isBackwardHeld()) this._moveDir.sub(this._forward);
    if (this.isRightHeld()) this._moveDir.add(this._right);
    if (this.isLeftHeld()) this._moveDir.sub(this._right);

    const hasMoveInput = this._moveDir.lengthSq() > 0;
    if (hasMoveInput) {
      this._moveDir.normalize();
    } else {
      this.sprintLatched = false;
    }

    const sneakHeld =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.keys.has('KeyC') ||
      this.charKeys.has('ㅊ');
    const ctrlHeld = this.keys.has('ControlLeft') || this.keys.has('ControlRight');
    const jumpHeld = this.keys.has('Space');

    if (!fwdHeld) {
      this.sprintLatched = false;
    }

    this.isSneaking = !this.isFlying && sneakHeld;
    this.isSprinting = hasMoveInput && !this.isSneaking && (ctrlHeld || this.sprintLatched);

    const prevInWater = this.isInWater;
    const prevOnGround = this.onGround;
    const prevVy = this.velocity.y;

    const feetBlock = world.getBlock(this.position.x, this.position.y + 0.15, this.position.z);
    const eyeBlock = world.getBlock(this.position.x, this.position.y + this.currentEyeOffset, this.position.z);
    this.isInWater = feetBlock === BlockId.WATER;
    this.isEyeUnderwater = eyeBlock === BlockId.WATER;

    if (!prevInWater && this.isInWater && prevVy < -3.0) {
      this.onWaterSplash?.();
    }

    if (this.isFlying) {
      const flySpeed = this.isSprinting ? 16.0 : 9.0;
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, this._moveDir.x * flySpeed, 11 * clampedDt);
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, this._moveDir.z * flySpeed, 11 * clampedDt);

      let targetVy = 0;
      if (jumpHeld) targetVy += 8.5;
      if (sneakHeld) targetVy -= 8.5;
      this.velocity.y = THREE.MathUtils.lerp(this.velocity.y, targetVy, 11 * clampedDt);
    } else {
      const baseSpeed = this.isInWater
        ? 4.0
        : this.isSneaking
          ? 2.4
          : this.isSprinting
            ? 7.8
            : 5.2;
      const accel = this.onGround ? 18 : this.isInWater ? 10 : 8;
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, this._moveDir.x * baseSpeed, accel * clampedDt);
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, this._moveDir.z * baseSpeed, accel * clampedDt);

      if (this.isInWater) {
        this.velocity.y -= 7.5 * clampedDt;
        if (jumpHeld) {
          this.velocity.y = Math.min(5.2, this.velocity.y + 24.0 * clampedDt);
        }
        this.velocity.y *= Math.pow(0.28, clampedDt);
      } else {
        this.velocity.y -= 25.0 * clampedDt;
        if (jumpHeld && this.onGround) {
          this.velocity.y = 8.6;
          this.onGround = false;
        }
      }
      this.velocity.y = Math.max(-28, this.velocity.y);
    }

    const hitWall = this.moveWithCollisions(clampedDt, world);

    // Effortless shoreline / pier exit hop when swimming against a bank
    if (!this.isFlying && this.isInWater && jumpHeld && hitWall) {
      const chestBlock = world.getBlock(this.position.x, this.position.y + 0.95, this.position.z);
      if (chestBlock === BlockId.AIR) {
        this.velocity.y = Math.max(this.velocity.y, 7.6);
      }
    }

    if (!prevOnGround && this.onGround && !this.isInWater && prevVy < -6.5) {
      this.onLand?.();
    }

    // Smooth crouch camera height & walk bobbing
    const targetEye = this.isSneaking ? this.eyeOffsetSneak : this.eyeOffsetStand;
    this.currentEyeOffset = THREE.MathUtils.lerp(this.currentEyeOffset, targetEye, Math.min(1, 16 * clampedDt));

    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (!this.isFlying && this.onGround && horizSpeed > 0.6) {
      this.walkBobPhase += clampedDt * horizSpeed * 1.65;
      this.walkBobAmount = THREE.MathUtils.lerp(this.walkBobAmount, Math.min(1, horizSpeed / 6.5), 10 * clampedDt);
      this.stepTimer += clampedDt * horizSpeed;
      if (this.stepTimer >= 2.25) {
        this.stepTimer = 0;
        this.onFootstep(this.position.x, this.position.y - 0.1, this.position.z);
      }
    } else {
      this.walkBobAmount = THREE.MathUtils.lerp(this.walkBobAmount, 0, 10 * clampedDt);
    }

    const bobY = Math.sin(this.walkBobPhase * 2) * 0.032 * this.walkBobAmount;
    this.camera.position.set(this.position.x, this.position.y + this.currentEyeOffset + bobY, this.position.z);
    this.euler.set(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(this.euler);
  }

  private ensureUnstuck(world: World): void {
    const hitY = this.findCollidingMaxY(world);
    if (hitY !== -1) {
      // Only push upward if clearance above hitY is open
      const candidateY = hitY + 1;
      const savedY = this.position.y;
      this.position.y = candidateY;
      if (this.findCollidingMaxY(world) !== -1) {
        this.position.y = savedY;
      } else {
        this.velocity.y = Math.max(0, this.velocity.y);
        this.onGround = true;
      }
    }
  }

  private moveWithCollisions(dt: number, world: World): boolean {
    let hitWall = false;
    const sneakGuard = this.isSneaking && this.onGround && !this.isFlying;

    // 1. X axis
    const prevX = this.position.x;
    this.position.x += this.velocity.x * dt;
    const xBound = this.findCollidingAxis(world, 'x', this.velocity.x >= 0);
    if (xBound !== -1) {
      this.position.x = this.velocity.x >= 0 ? xBound - this.halfWidth - EPS : xBound + 1 + this.halfWidth + EPS;
      this.velocity.x = 0;
      hitWall = true;
    } else if (sneakGuard && !this.hasGroundSupport(world)) {
      this.position.x = prevX;
      this.velocity.x = 0;
    }

    // 2. Z axis
    const prevZ = this.position.z;
    this.position.z += this.velocity.z * dt;
    const zBound = this.findCollidingAxis(world, 'z', this.velocity.z >= 0);
    if (zBound !== -1) {
      this.position.z = this.velocity.z >= 0 ? zBound - this.halfWidth - EPS : zBound + 1 + this.halfWidth + EPS;
      this.velocity.z = 0;
      hitWall = true;
    } else if (sneakGuard && !this.hasGroundSupport(world)) {
      this.position.z = prevZ;
      this.velocity.z = 0;
    }

    // 3. Y axis (exact block face contact, never snaps inside floor block!)
    this.onGround = false;
    this.position.y += this.velocity.y * dt;
    if (this.velocity.y <= 0) {
      const maxHitY = this.findCollidingMaxY(world);
      if (maxHitY !== -1) {
        this.position.y = maxHitY + 1;
        this.velocity.y = 0;
        this.onGround = true;
      }
    } else {
      const minHitY = this.findCollidingMinY(world);
      if (minHitY !== -1) {
        this.position.y = minHitY - this.height - EPS;
        this.velocity.y = 0;
      }
    }

    if (this.position.y < 1.5) {
      this.position.y = 1.5;
      this.velocity.y = 0;
      this.onGround = true;
    }

    return hitWall;
  }

  private hasGroundSupport(world: World): boolean {
    const minX = Math.floor(this.position.x - this.halfWidth);
    const maxX = Math.floor(this.position.x + this.halfWidth);
    const minZ = Math.floor(this.position.z - this.halfWidth);
    const maxZ = Math.floor(this.position.z + this.halfWidth);
    const checkY = Math.floor(this.position.y - 0.12);

    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const id = world.getBlock(x, checkY, z);
        if (id !== 0 && IS_SOLID[id]) return true;
      }
    }
    return false;
  }

  private findCollidingAxis(world: World, axis: 'x' | 'z', positiveDir: boolean): number {
    const minX = Math.floor(this.position.x - this.halfWidth);
    const maxX = Math.floor(this.position.x + this.halfWidth);
    const minY = Math.floor(this.position.y + EPS);
    const maxY = Math.floor(this.position.y + this.height - EPS);
    const minZ = Math.floor(this.position.z - this.halfWidth);
    const maxZ = Math.floor(this.position.z + this.halfWidth);

    let best = -1;
    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          const id = world.getBlock(x, y, z);
          if (id !== 0 && IS_SOLID[id]) {
            const coord = axis === 'x' ? x : z;
            if (best === -1) best = coord;
            else if (positiveDir && coord < best) best = coord;
            else if (!positiveDir && coord > best) best = coord;
          }
        }
      }
    }
    return best;
  }

  private findCollidingMaxY(world: World): number {
    const minX = Math.floor(this.position.x - this.halfWidth);
    const maxX = Math.floor(this.position.x + this.halfWidth);
    const minY = Math.floor(this.position.y);
    const maxY = Math.floor(this.position.y + this.height - EPS);
    const minZ = Math.floor(this.position.z - this.halfWidth);
    const maxZ = Math.floor(this.position.z + this.halfWidth);

    let best = -1;
    for (let y = maxY; y >= minY; y--) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          const id = world.getBlock(x, y, z);
          if (id !== 0 && IS_SOLID[id]) {
            if (y > best) best = y;
          }
        }
      }
    }
    return best;
  }

  private findCollidingMinY(world: World): number {
    const minX = Math.floor(this.position.x - this.halfWidth);
    const maxX = Math.floor(this.position.x + this.halfWidth);
    const minY = Math.floor(this.position.y + EPS);
    const maxY = Math.floor(this.position.y + this.height);
    const minZ = Math.floor(this.position.z - this.halfWidth);
    const maxZ = Math.floor(this.position.z + this.halfWidth);

    let best = -1;
    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          const id = world.getBlock(x, y, z);
          if (id !== 0 && IS_SOLID[id]) {
            if (best === -1 || y < best) best = y;
          }
        }
      }
    }
    return best;
  }

  private bindInput(): void {
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (this.pointerLocked) {
        this.isDraggingLook = false;
      }
    });

    window.addEventListener('blur', () => {
      this.resetKeys();
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked && !this.isDraggingLook) return;
      if (!this.pointerLocked) {
        this.dragDistance += Math.abs(e.movementX) + Math.abs(e.movementY);
      }
      const sensitivity = 0.0022;
      this.yaw -= e.movementX * sensitivity;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch - e.movementY * sensitivity,
        -Math.PI * 0.49,
        Math.PI * 0.49
      );
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0 && !this.pointerLocked) {
        this.isDraggingLook = true;
        this.dragDistance = 0;
      }
    });

    window.addEventListener('mouseup', () => {
      this.isDraggingLook = false;
    });

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      if (
        this.inputActive &&
        (e.code === 'Space' ||
          e.code === 'ArrowUp' ||
          e.code === 'ArrowDown' ||
          e.code === 'ArrowLeft' ||
          e.code === 'ArrowRight')
      ) {
        e.preventDefault();
      }

      if (this.inputActive && !e.repeat) {
        if (e.code === 'Space') {
          const now = performance.now();
          if (now - this.lastSpacePress < 260) {
            this.toggleFlight();
          }
          this.lastSpacePress = now;
        } else if (e.code === 'KeyW' || e.key === 'ㅈ') {
          const now = performance.now();
          if (now - this.lastWPress < 260) {
            this.sprintLatched = true;
          }
          this.lastWPress = now;
        }
      }

      this.keys.add(e.code);
      if (e.key && e.key.length === 1) {
        this.charKeys.add(e.key.toLowerCase());
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.key && e.key.length === 1) {
        this.charKeys.delete(e.key.toLowerCase());
      }
    });
  }
}
