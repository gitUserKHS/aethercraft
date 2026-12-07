import * as THREE from 'three';

interface DebrisShard {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
  color: THREE.Color;
}

interface Petal {
  x: number;
  y: number;
  z: number;
  phase: number;
  speedY: number;
  driftX: number;
  driftZ: number;
}

export class ParticleSystem {
  private readonly debrisMesh: THREE.InstancedMesh;
  private readonly maxDebris = 180;
  private readonly debris: DebrisShard[] = [];
  private readonly dummy = new THREE.Object3D();
  private lastDebrisCount = 0;

  private readonly petalPoints: THREE.Points;
  private readonly petals: Petal[] = [];
  private readonly petalPositions: Float32Array;

  private readonly fireflyPoints: THREE.Points;
  private readonly fireflyMat: THREE.PointsMaterial;
  private readonly fireflyBases: Array<{ x: number; y: number; z: number; phase: number }> = [];
  private readonly fireflyPositions: Float32Array;

  constructor(scene: THREE.Scene) {
    const boxGeom = new THREE.BoxGeometry(1, 1, 1);
    const debrisMat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    this.debrisMesh = new THREE.InstancedMesh(boxGeom, debrisMat, this.maxDebris);
    this.debrisMesh.count = 0;
    this.debrisMesh.frustumCulled = false;
    scene.add(this.debrisMesh);

    const petalCount = 64;
    this.petalPositions = new Float32Array(petalCount * 3);
    for (let i = 0; i < petalCount; i++) {
      const p: Petal = {
        x: (Math.random() - 0.5) * 34,
        y: 23 + Math.random() * 14,
        z: (Math.random() - 0.5) * 34,
        phase: Math.random() * Math.PI * 2,
        speedY: 0.45 + Math.random() * 0.45,
        driftX: 0.35 + Math.random() * 0.35,
        driftZ: (Math.random() - 0.5) * 0.4,
      };
      this.petals.push(p);
      this.petalPositions[i * 3] = p.x;
      this.petalPositions[i * 3 + 1] = p.y;
      this.petalPositions[i * 3 + 2] = p.z;
    }
    const petalGeom = new THREE.BufferGeometry();
    petalGeom.setAttribute('position', new THREE.BufferAttribute(this.petalPositions, 3));
    const petalMat = new THREE.PointsMaterial({
      color: '#ffc4dc',
      size: 0.14,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.petalPoints = new THREE.Points(petalGeom, petalMat);
    this.petalPoints.frustumCulled = false;
    scene.add(this.petalPoints);

    const fireflyCount = 40;
    this.fireflyPositions = new Float32Array(fireflyCount * 3);
    for (let i = 0; i < fireflyCount; i++) {
      const base = {
        x: (Math.random() - 0.5) * 32,
        y: 23.5 + Math.random() * 6.5,
        z: (Math.random() - 0.5) * 32,
        phase: Math.random() * Math.PI * 2,
      };
      this.fireflyBases.push(base);
      this.fireflyPositions[i * 3] = base.x;
      this.fireflyPositions[i * 3 + 1] = base.y;
      this.fireflyPositions[i * 3 + 2] = base.z;
    }
    const fireflyGeom = new THREE.BufferGeometry();
    fireflyGeom.setAttribute('position', new THREE.BufferAttribute(this.fireflyPositions, 3));
    this.fireflyMat = new THREE.PointsMaterial({
      color: new THREE.Color(1.4, 1.05, 0.42),
      size: 0.16,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.fireflyPoints = new THREE.Points(fireflyGeom, this.fireflyMat);
    this.fireflyPoints.frustumCulled = false;
    scene.add(this.fireflyPoints);
  }

  public spawnBurst(wx: number, wy: number, wz: number, hexColor: string, count = 14): void {
    const baseColor = new THREE.Color(hexColor);
    for (let i = 0; i < count; i++) {
      if (this.debris.length >= this.maxDebris) {
        this.debris.shift();
      }
      const shade = 0.82 + Math.random() * 0.35;
      const col = baseColor.clone().multiplyScalar(shade);
      this.debris.push({
        x: wx + 0.2 + Math.random() * 0.6,
        y: wy + 0.2 + Math.random() * 0.6,
        z: wz + 0.2 + Math.random() * 0.6,
        vx: (Math.random() - 0.5) * 4.2,
        vy: 1.6 + Math.random() * 3.2,
        vz: (Math.random() - 0.5) * 4.2,
        life: 0,
        maxLife: 0.38 + Math.random() * 0.28,
        scale: 0.08 + Math.random() * 0.08,
        color: col,
      });
    }
  }

  public update(dt: number, elapsed: number, playerX: number, playerY: number, playerZ: number, dayFactor: number): void {
    if (this.debris.length > 0 || this.lastDebrisCount > 0) {
      for (let i = this.debris.length - 1; i >= 0; i--) {
        const s = this.debris[i];
        s.life += dt;
        if (s.life >= s.maxLife) {
          this.debris.splice(i, 1);
          continue;
        }
        s.vy -= 14.0 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
      }

      this.debrisMesh.count = this.debris.length;
      this.lastDebrisCount = this.debris.length;
      if (this.debris.length > 0) {
        for (let i = 0; i < this.debris.length; i++) {
          const s = this.debris[i];
          const shrink = 1 - s.life / s.maxLife;
          this.dummy.position.set(s.x, s.y, s.z);
          this.dummy.rotation.set(s.life * 6, s.life * 4, 0);
          this.dummy.scale.setScalar(s.scale * shrink);
          this.dummy.updateMatrix();
          this.debrisMesh.setMatrixAt(i, this.dummy.matrix);
          this.debrisMesh.setColorAt(i, s.color);
        }
        this.debrisMesh.instanceMatrix.needsUpdate = true;
        if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
      }
    }

    for (let i = 0; i < this.petals.length; i++) {
      const p = this.petals[i];
      p.y -= p.speedY * dt;
      p.x += (p.driftX + Math.sin(elapsed * 1.4 + p.phase) * 0.45) * dt;
      p.z += (p.driftZ + Math.cos(elapsed * 1.1 + p.phase) * 0.35) * dt;

      if (p.y < playerY - 6 || Math.abs(p.x - playerX) > 20 || Math.abs(p.z - playerZ) > 20) {
        p.x = playerX + (Math.random() - 0.5) * 32;
        p.y = playerY + 5 + Math.random() * 10;
        p.z = playerZ + (Math.random() - 0.5) * 32;
      }

      this.petalPositions[i * 3] = p.x;
      this.petalPositions[i * 3 + 1] = p.y;
      this.petalPositions[i * 3 + 2] = p.z;
    }
    this.petalPoints.geometry.attributes.position.needsUpdate = true;
    (this.petalPoints.material as THREE.PointsMaterial).opacity = 0.25 + dayFactor * 0.65;

    const nightGlow = Math.max(0, Math.min(1, (0.62 - dayFactor) * 1.8));
    this.fireflyMat.opacity = nightGlow * 0.92;
    this.fireflyPoints.visible = nightGlow > 0.02;

    if (this.fireflyPoints.visible) {
      for (let i = 0; i < this.fireflyBases.length; i++) {
        const b = this.fireflyBases[i];
        const rx = playerX + ((((b.x - playerX + 16) % 32) + 32) % 32 - 16);
        const rz = playerZ + ((((b.z - playerZ + 16) % 32) + 32) % 32 - 16);
        this.fireflyPositions[i * 3] = rx + Math.sin(elapsed * 0.9 + b.phase) * 0.8;
        this.fireflyPositions[i * 3 + 1] = b.y + Math.sin(elapsed * 1.6 + b.phase * 1.3) * 0.55;
        this.fireflyPositions[i * 3 + 2] = rz + Math.cos(elapsed * 0.8 + b.phase) * 0.8;
      }
      this.fireflyPoints.geometry.attributes.position.needsUpdate = true;
    }
  }
}
