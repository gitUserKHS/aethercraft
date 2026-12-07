import * as THREE from 'three';
import {
  EMISSIVE_STRENGTH,
  RENDER_TYPE_CODE,
  TILE_BOTTOM,
  TILE_SIDE,
  TILE_TOP,
} from '../blocks/BlockRegistry';
import { TextureAtlas } from '../textures/TextureAtlas';
import { BlockIdType } from '../types/blocks';

export class HeldItemView {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly pivot: THREE.Group;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly blockMat: THREE.MeshLambertMaterial;
  private readonly floraMat: THREE.MeshLambertMaterial;

  private currentMesh: THREE.Mesh | null = null;
  private currentBlockId: BlockIdType | null = null;

  private swingProgress = 1;
  private equipProgress = 1;

  constructor(private readonly atlas: TextureAtlas, aspect: number) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(56, aspect, 0.05, 10);

    this.dirLight = new THREE.DirectionalLight('#ffd7a8', 1.9);
    this.dirLight.position.set(1.5, 2.5, 1.8);
    this.scene.add(this.dirLight);

    this.hemiLight = new THREE.HemisphereLight('#a8d0fa', '#4d4139', 0.9);
    this.scene.add(this.hemiLight);

    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);

    this.blockMat = new THREE.MeshLambertMaterial({
      map: atlas.texture,
      toneMapped: true,
    });

    this.floraMat = new THREE.MeshLambertMaterial({
      map: atlas.texture,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      toneMapped: true,
    });
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public setBlock(blockId: BlockIdType): void {
    if (this.currentBlockId === blockId) return;
    this.currentBlockId = blockId;
    this.equipProgress = 0;

    if (this.currentMesh) {
      this.currentMesh.geometry.dispose();
      this.pivot.remove(this.currentMesh);
      this.currentMesh = null;
    }

    const rCode = RENDER_TYPE_CODE[blockId];
    const emissive = EMISSIVE_STRENGTH[blockId];

    if (rCode === 1) {
      // Flora sprite plane
      const geom = new THREE.PlaneGeometry(0.46, 0.46);
      const uvAttr = geom.getAttribute('uv') as THREE.BufferAttribute;
      const uvBase = TILE_SIDE[blockId] * 4;
      const u0 = this.atlas.uvTable[uvBase];
      const v0 = this.atlas.uvTable[uvBase + 1];
      const u1 = this.atlas.uvTable[uvBase + 2];
      const v1 = this.atlas.uvTable[uvBase + 3];
      for (let i = 0; i < uvAttr.count; i++) {
        uvAttr.setXY(i, uvAttr.getX(i) < 0.5 ? u0 : u1, uvAttr.getY(i) < 0.5 ? v0 : v1);
      }
      uvAttr.needsUpdate = true;

      this.floraMat.emissive.setScalar(0);
      this.currentMesh = new THREE.Mesh(geom, this.floraMat);
      this.currentMesh.rotation.set(0.1, -0.35, 0.08);
    } else {
      const geom = new THREE.BoxGeometry(0.36, 0.36, 0.36);
      const uvAttr = geom.getAttribute('uv') as THREE.BufferAttribute;
      const sideTile = TILE_SIDE[blockId];
      const topTile = TILE_TOP[blockId];
      const botTile = TILE_BOTTOM[blockId];
      // BoxGeometry faces: 0:+X, 1:-X, 2:+Y, 3:-Y, 4:+Z, 5:-Z (4 vertices per face)
      const faceTiles = [sideTile, sideTile, topTile, botTile, sideTile, sideTile];

      for (let f = 0; f < 6; f++) {
        const uvBase = faceTiles[f] * 4;
        const u0 = this.atlas.uvTable[uvBase];
        const v0 = this.atlas.uvTable[uvBase + 1];
        const u1 = this.atlas.uvTable[uvBase + 2];
        const v1 = this.atlas.uvTable[uvBase + 3];
        for (let v = 0; v < 4; v++) {
          const idx = f * 4 + v;
          uvAttr.setXY(idx, uvAttr.getX(idx) < 0.5 ? u0 : u1, uvAttr.getY(idx) < 0.5 ? v0 : v1);
        }
      }
      uvAttr.needsUpdate = true;

      this.blockMat.transparent = rCode === 2;
      this.blockMat.opacity = rCode === 2 ? 0.64 : 1.0;
      if (emissive > 0.2) {
        this.blockMat.emissive.set('#ffcf86');
        this.blockMat.emissiveIntensity = 0.25;
      } else {
        this.blockMat.emissive.set('#000000');
        this.blockMat.emissiveIntensity = 0;
      }
      this.blockMat.needsUpdate = true;

      this.currentMesh = new THREE.Mesh(geom, this.blockMat);
      this.currentMesh.rotation.set(0.16, -Math.PI * 0.22, 0.05);
    }

    this.pivot.add(this.currentMesh);
  }

  public triggerSwing(): void {
    this.swingProgress = 0;
  }

  public update(
    dt: number,
    walkBobPhase: number,
    walkBobAmount: number,
    sunColor: THREE.Color,
    skyTop: THREE.Color,
    dayFactor: number
  ): void {
    if (this.swingProgress < 1) {
      this.swingProgress = Math.min(1, this.swingProgress + dt * 5.8);
    }
    if (this.equipProgress < 1) {
      this.equipProgress = Math.min(1, this.equipProgress + dt * 6.5);
    }

    const bobX = Math.cos(walkBobPhase) * 0.022 * walkBobAmount;
    const bobY = Math.abs(Math.sin(walkBobPhase)) * 0.024 * walkBobAmount;

    const swingArc = Math.sin(this.swingProgress * Math.PI);
    const equipDip = (1 - this.equipProgress) * (1 - this.equipProgress) * 0.22;

    this.pivot.position.set(
      0.56 + bobX - swingArc * 0.16,
      -0.44 - bobY - equipDip - swingArc * 0.06,
      -0.82 - swingArc * 0.12
    );

    this.pivot.rotation.set(
      -swingArc * 0.58,
      swingArc * 0.26,
      swingArc * 0.18
    );

    this.dirLight.color.copy(sunColor);
    this.dirLight.intensity = 0.9 + dayFactor * 1.1;
    this.hemiLight.color.copy(skyTop);
    this.hemiLight.intensity = 0.55 + dayFactor * 0.45;
  }

  public render(renderer: THREE.WebGLRenderer): void {
    if (!this.currentMesh) return;
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = prevAutoClear;
  }
}
