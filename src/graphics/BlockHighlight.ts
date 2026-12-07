import * as THREE from 'three';

export class BlockHighlight {
  public readonly mesh: THREE.LineSegments;
  private readonly material: THREE.LineBasicMaterial;

  constructor(scene: THREE.Scene) {
    const box = new THREE.BoxGeometry(1.006, 1.006, 1.006);
    const edges = new THREE.EdgesGeometry(box);
    this.material = new THREE.LineBasicMaterial({
      color: '#fff6e3',
      transparent: true,
      opacity: 0.78,
      depthTest: true,
    });
    this.mesh = new THREE.LineSegments(edges, this.material);
    this.mesh.visible = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }

  public update(hit: { x: number; y: number; z: number } | null, elapsed: number): void {
    if (!hit) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    this.mesh.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
    this.material.opacity = 0.62 + Math.sin(elapsed * 4.5) * 0.16;
  }
}
