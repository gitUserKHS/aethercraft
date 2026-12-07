import * as THREE from 'three';
import { mulberry32 } from '../world/Noise';

export class CloudSystem {
  public readonly mesh: THREE.InstancedMesh;
  private readonly material: THREE.MeshLambertMaterial;
  private readonly baseOffsets: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
  private readonly dummy = new THREE.Object3D();
  private readonly wrapSpan = 240;

  private lastWrapDrift = -9999;
  private lastWrapX = 999999;
  private lastWrapZ = 999999;
  private anchorDrift = 0;

  constructor(scene: THREE.Scene) {
    const geom = new THREE.BoxGeometry(1, 1, 1);
    this.material = new THREE.MeshLambertMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.86,
      depthWrite: true,
    });

    const rng = mulberry32(4242);
    const clusterCount = 24;
    for (let i = 0; i < clusterCount; i++) {
      const cx = (rng() - 0.5) * this.wrapSpan;
      const cz = (rng() - 0.5) * this.wrapSpan;
      const cy = 53 + rng() * 4.5;
      const puffs = 2 + Math.floor(rng() * 3);
      for (let p = 0; p < puffs; p++) {
        this.baseOffsets.push({
          x: cx + (rng() - 0.5) * 14,
          y: cy + (rng() - 0.5) * 1.4,
          z: cz + (rng() - 0.5) * 10,
          sx: 9 + rng() * 14,
          sy: 1.6 + rng() * 1.2,
          sz: 7 + rng() * 11,
        });
      }
    }

    this.mesh = new THREE.InstancedMesh(geom, this.material, this.baseOffsets.length);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    scene.add(this.mesh);
  }

  public update(elapsed: number, playerX: number, playerZ: number, cloudColor: THREE.Color): void {
    this.material.color.copy(cloudColor);
    const drift = elapsed * 1.15;

    if (
      Math.abs(drift - this.lastWrapDrift) > 4 ||
      Math.hypot(playerX - this.lastWrapX, playerZ - this.lastWrapZ) > 8
    ) {
      this.lastWrapDrift = drift;
      this.lastWrapX = playerX;
      this.lastWrapZ = playerZ;
      this.anchorDrift = drift;

      const half = this.wrapSpan * 0.5;
      for (let i = 0; i < this.baseOffsets.length; i++) {
        const c = this.baseOffsets[i];
        let wx = c.x + drift - playerX;
        let wz = c.z - playerZ;
        wx = ((((wx + half) % this.wrapSpan) + this.wrapSpan) % this.wrapSpan) - half + playerX;
        wz = ((((wz + half) % this.wrapSpan) + this.wrapSpan) % this.wrapSpan) - half + playerZ;

        this.dummy.position.set(wx, c.y, wz);
        this.dummy.scale.set(c.sx, c.sy, c.sz);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.mesh.instanceMatrix.needsUpdate = true;
    }

    this.mesh.position.x = drift - this.anchorDrift;
  }
}
