import * as THREE from 'three';
import { IS_LEAF, IS_OCCLUDING, IS_SOLID, LIGHT_EMISSION, RENDER_TYPE_CODE } from '../blocks/BlockRegistry';
import { TextureAtlas } from '../textures/TextureAtlas';
import { BiomeId, BlockId, BlockIdType } from '../types/blocks';
import { CHUNK_HEIGHT, CHUNK_SIZE, Chunk, chunkKey, mod16 } from './Chunk';
import { buildChunkMesh } from './ChunkMesher';
import { SpawnInfo, WorldGen } from './WorldGen';

interface ChunkVisual {
  cx: number;
  cz: number;
  group: THREE.Group;
  solidMesh: THREE.Mesh | null;
  floraMesh: THREE.Mesh | null;
  glassMesh: THREE.Mesh | null;
  waterMesh: THREE.Mesh | null;
}

export interface WorldMaterials {
  solid: THREE.Material;
  flora: THREE.Material;
  glass: THREE.Material;
  water: THREE.Material;
}

const BFS_PAD = 14;
const BFS_SPAN = CHUNK_SIZE + BFS_PAD * 2; // 44
const BFS_MAX_QUEUE = 16384;
const BFS_DIRS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
] as const;

export class World {
  public readonly group = new THREE.Group();
  public shadowsDirty = true;

  private readonly chunks = new Map<number, Chunk>();
  private readonly visuals = new Map<number, ChunkVisual>();
  private readonly neighborCache: (Chunk | undefined)[] = new Array(9);
  private readonly edits = new Map<string, BlockIdType>();
  private readonly chunkEdits = new Map<number, Array<{ lx: number; y: number; lz: number; id: BlockIdType }>>();
  private saveTimer: number | null = null;
  private pendingQueue: Array<{ cx: number; cz: number; distSq: number }> = [];
  private lastStreamCx = 999999;
  private lastStreamCz = 999999;
  private streamQueueDirty = true;

  // Persistent scratch buffers for emitter BFS lighting (zero per-chunk allocation)
  private readonly bfsLight = new Uint8Array(BFS_SPAN * CHUNK_HEIGHT * BFS_SPAN);
  private readonly bfsX = new Int16Array(BFS_MAX_QUEUE);
  private readonly bfsY = new Int16Array(BFS_MAX_QUEUE);
  private readonly bfsZ = new Int16Array(BFS_MAX_QUEUE);
  private readonly bfsL = new Uint8Array(BFS_MAX_QUEUE);

  private gen: WorldGen;
  private renderDistance = 5;
  private shadowsEnabled = true;

  constructor(
    seed: number,
    private readonly atlas: TextureAtlas,
    private readonly materials: WorldMaterials
  ) {
    this.gen = new WorldGen(seed);
    this.loadEditsFromStorage(seed);
  }

  public getSeed(): number {
    return this.gen.seed;
  }

  public getSpawnInfo(): SpawnInfo {
    return this.gen.getSpawnInfo();
  }

  public getBiomeAt(wx: number, wz: number): BiomeId {
    return this.gen.getBiomeAt(Math.floor(wx), Math.floor(wz));
  }

  public setRenderDistance(distance: number): void {
    const clamped = Math.max(3, Math.min(8, distance));
    if (clamped !== this.renderDistance) {
      this.renderDistance = clamped;
      this.streamQueueDirty = true;
    }
  }

  public setShadowsEnabled(enabled: boolean): void {
    this.shadowsEnabled = enabled;
    this.updateShadowCasters(this.lastStreamCx === 999999 ? 0 : this.lastStreamCx, this.lastStreamCz === 999999 ? 0 : this.lastStreamCz);
    this.shadowsDirty = true;
  }

  public regenerate(seed: number): void {
    for (const [key, visual] of this.visuals.entries()) {
      this.disposeVisual(visual);
      this.group.remove(visual.group);
      this.visuals.delete(key);
    }
    this.chunks.clear();
    this.edits.clear();
    this.chunkEdits.clear();
    this.gen = new WorldGen(seed);
    this.loadEditsFromStorage(seed);
    this.lastStreamCx = 999999;
    this.lastStreamCz = 999999;
    this.streamQueueDirty = true;
    this.prebuildAround(0, 0, Math.min(3, this.renderDistance));
  }

  public clearSavedEdits(): void {
    try {
      localStorage.removeItem(`aethercraft:edits:${this.gen.seed}`);
    } catch {
      // Ignore storage errors
    }
    this.edits.clear();
    this.chunkEdits.clear();
    this.regenerate(this.gen.seed);
  }

  public prebuildAround(wx: number, wz: number, radius: number): void {
    const centerCx = Math.floor(wx / CHUNK_SIZE);
    const centerCz = Math.floor(wz / CHUNK_SIZE);

    for (let dz = -radius - 1; dz <= radius + 1; dz++) {
      for (let dx = -radius - 1; dx <= radius + 1; dx++) {
        this.ensureChunkGenerated(centerCx + dx, centerCz + dz);
      }
    }

    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const chunk = this.chunks.get(chunkKey(centerCx + dx, centerCz + dz));
        if (chunk) {
          this.computeChunkLighting(chunk);
        }
      }
    }

    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const chunk = this.chunks.get(chunkKey(centerCx + dx, centerCz + dz));
        if (chunk) {
          this.rebuildChunkMesh(chunk, centerCx, centerCz);
        }
      }
    }

    this.lastStreamCx = centerCx;
    this.lastStreamCz = centerCz;
    this.streamQueueDirty = true;
    this.shadowsDirty = true;
  }

  public updateStreaming(playerWx: number, playerWz: number, budgetMs = 3.5): void {
    const pcx = Math.floor(playerWx / CHUNK_SIZE);
    const pcz = Math.floor(playerWz / CHUNK_SIZE);
    const r = this.renderDistance;
    const movedChunk = pcx !== this.lastStreamCx || pcz !== this.lastStreamCz;

    if (movedChunk || this.streamQueueDirty) {
      // Unload distant chunks only when player changes chunk or render distance changed
      for (const [key, chunk] of this.chunks.entries()) {
        if (Math.abs(chunk.cx - pcx) > r + 2 || Math.abs(chunk.cz - pcz) > r + 2) {
          const visual = this.visuals.get(key);
          if (visual) {
            this.disposeVisual(visual);
            this.group.remove(visual.group);
            this.visuals.delete(key);
            this.shadowsDirty = true;
          }
          this.chunks.delete(key);
        }
      }

      if (movedChunk) {
        this.updateShadowCasters(pcx, pcz);
      }

      // Rebuild sorted pending queue
      const pending: Array<{ cx: number; cz: number; distSq: number }> = [];
      const rSqLimit = (r + 0.5) * (r + 0.5);
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const distSq = dx * dx + dz * dz;
          if (distSq > rSqLimit) continue;
          const cx = pcx + dx;
          const cz = pcz + dz;
          const key = chunkKey(cx, cz);
          const existing = this.chunks.get(key);
          if (!existing || existing.dirty || !this.visuals.has(key)) {
            pending.push({ cx, cz, distSq });
          }
        }
      }
      pending.sort((a, b) => a.distSq - b.distSq);
      this.pendingQueue = pending;
      this.lastStreamCx = pcx;
      this.lastStreamCz = pcz;
      this.streamQueueDirty = false;
    }

    if (this.pendingQueue.length === 0) return;

    const startTime = performance.now();
    let generatedThisFrame = 0;
    let meshedThisFrame = 0;

    while (this.pendingQueue.length > 0) {
      if (meshedThisFrame >= 2 || (meshedThisFrame >= 1 && performance.now() - startTime >= budgetMs)) {
        break;
      }

      const item = this.pendingQueue.shift()!;
      const key = chunkKey(item.cx, item.cz);
      const existing = this.chunks.get(key);
      if (existing && !existing.dirty && this.visuals.has(key)) continue;

      // Ensure 3x3 neighbors exist (capped chunk generations per frame to avoid hitch)
      for (let oz = -1; oz <= 1; oz++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nKey = chunkKey(item.cx + ox, item.cz + oz);
          if (!this.chunks.has(nKey)) {
            if (generatedThisFrame >= 3 && performance.now() - startTime >= budgetMs) {
              this.pendingQueue.unshift(item);
              return;
            }
            this.ensureChunkGenerated(item.cx + ox, item.cz + oz);
            generatedThisFrame++;
          }
        }
      }

      const chunk = this.chunks.get(key)!;
      this.computeChunkLighting(chunk);
      this.rebuildChunkMesh(chunk, pcx, pcz);
      meshedThisFrame++;
    }
  }

  private updateShadowCasters(pcx: number, pcz: number): void {
    for (const visual of this.visuals.values()) {
      const dx = visual.cx - pcx;
      const dz = visual.cz - pcz;
      const nearShadow = this.shadowsEnabled && dx * dx + dz * dz <= 13;
      if (visual.solidMesh) {
        visual.solidMesh.castShadow = nearShadow;
        visual.solidMesh.receiveShadow = this.shadowsEnabled;
      }
      if (visual.floraMesh) {
        visual.floraMesh.receiveShadow = this.shadowsEnabled;
      }
    }
    this.shadowsDirty = true;
  }

  private ensureChunkGenerated(cx: number, cz: number): Chunk {
    const key = chunkKey(cx, cz);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = new Chunk(cx, cz);
      this.gen.generateChunk(chunk);
      const saved = this.chunkEdits.get(key);
      if (saved) {
        for (let i = 0; i < saved.length; i++) {
          const e = saved[i];
          chunk.setBlock(e.lx, e.y, e.lz, e.id);
        }
      }
      this.chunks.set(key, chunk);
    }
    return chunk;
  }

  private fillNeighborCache(cx: number, cz: number): (Chunk | undefined)[] {
    let idx = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        this.neighborCache[idx++] = this.chunks.get(chunkKey(cx + dx, cz + dz));
      }
    }
    return this.neighborCache;
  }

  public getBlock(wx: number, wy: number, wz: number): BlockIdType {
    const y = Math.floor(wy);
    if (y < 0 || y >= CHUNK_HEIGHT) return BlockId.AIR;
    const fx = Math.floor(wx);
    const fz = Math.floor(wz);
    const cx = Math.floor(fx / CHUNK_SIZE);
    const cz = Math.floor(fz / CHUNK_SIZE);
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (!chunk) return BlockId.AIR;
    return chunk.getBlock(mod16(fx), y, mod16(fz));
  }

  public setBlock(wx: number, wy: number, wz: number, id: BlockIdType, record = true): boolean {
    const y = Math.floor(wy);
    if (y < 1 || y >= CHUNK_HEIGHT) return false;
    const fx = Math.floor(wx);
    const fz = Math.floor(wz);
    const cx = Math.floor(fx / CHUNK_SIZE);
    const cz = Math.floor(fz / CHUNK_SIZE);
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (!chunk) return false;

    const lx = mod16(fx);
    const lz = mod16(fz);
    const oldId = chunk.getBlock(lx, y, lz);
    if (oldId === id) return false;

    chunk.setBlock(lx, y, lz, id);
    if (record) {
      this.recordEdit(fx, y, fz, id);
    }

    // Clear unsupported flora above when removing/replacing supporting solid block
    if (!IS_SOLID[id] && y + 1 < CHUNK_HEIGHT) {
      const aboveId = chunk.getBlock(lx, y + 1, lz);
      if (RENDER_TYPE_CODE[aboveId] === 1) {
        chunk.setBlock(lx, y + 1, lz, BlockId.AIR);
        if (record) this.recordEdit(fx, y + 1, fz, BlockId.AIR);
      }
    }

    const nearEdge =
      lx <= 1 || lx >= CHUNK_SIZE - 2 || lz <= 1 || lz >= CHUNK_SIZE - 2;
    const emitterChanged = LIGHT_EMISSION[oldId] > 0 || LIGHT_EMISSION[id] > 0;

    const pcx = this.lastStreamCx === 999999 ? cx : this.lastStreamCx;
    const pcz = this.lastStreamCz === 999999 ? cz : this.lastStreamCz;

    if (!nearEdge && !emitterChanged) {
      this.computeChunkLighting(chunk);
      this.rebuildChunkMesh(chunk, pcx, pcz);
      return true;
    }

    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nc = this.chunks.get(chunkKey(cx + dx, cz + dz));
        if (nc) this.computeChunkLighting(nc);
      }
    }

    this.rebuildChunkMesh(chunk, pcx, pcz);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const touchedEdge =
          (dx === -1 && lx <= 1) ||
          (dx === 1 && lx >= CHUNK_SIZE - 2) ||
          (dz === -1 && lz <= 1) ||
          (dz === 1 && lz >= CHUNK_SIZE - 2);
        if (touchedEdge || emitterChanged) {
          const nc = this.chunks.get(chunkKey(cx + dx, cz + dz));
          if (nc) this.rebuildChunkMesh(nc, pcx, pcz);
        }
      }
    }

    return true;
  }

  private recordEdit(fx: number, y: number, fz: number, id: BlockIdType): void {
    const strKey = `${fx},${y},${fz}`;
    this.edits.set(strKey, id);

    const cx = Math.floor(fx / CHUNK_SIZE);
    const cz = Math.floor(fz / CHUNK_SIZE);
    const cKey = chunkKey(cx, cz);
    const lx = mod16(fx);
    const lz = mod16(fz);
    let list = this.chunkEdits.get(cKey);
    if (!list) {
      list = [];
      this.chunkEdits.set(cKey, list);
    }
    const existing = list.find((e) => e.lx === lx && e.y === y && e.lz === lz);
    if (existing) existing.id = id;
    else list.push({ lx, y, lz, id });

    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      this.saveEditsToStorage();
    }, 350);
  }

  private saveEditsToStorage(): void {
    try {
      const entries = Array.from(this.edits.entries());
      if (entries.length > 4000) {
        entries.splice(0, entries.length - 4000);
      }
      localStorage.setItem(`aethercraft:edits:${this.gen.seed}`, JSON.stringify(entries));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  private loadEditsFromStorage(seed: number): void {
    try {
      const raw = localStorage.getItem(`aethercraft:edits:${seed}`);
      if (!raw) return;
      const entries = JSON.parse(raw) as Array<[string, BlockIdType]>;
      for (const [k, id] of entries) {
        this.edits.set(k, id);
        const parts = k.split(',');
        if (parts.length !== 3) continue;
        const fx = parseInt(parts[0], 10);
        const y = parseInt(parts[1], 10);
        const fz = parseInt(parts[2], 10);
        if (!Number.isFinite(fx) || !Number.isFinite(y) || !Number.isFinite(fz)) continue;
        const cKey = chunkKey(Math.floor(fx / CHUNK_SIZE), Math.floor(fz / CHUNK_SIZE));
        let list = this.chunkEdits.get(cKey);
        if (!list) {
          list = [];
          this.chunkEdits.set(cKey, list);
        }
        list.push({ lx: mod16(fx), y, lz: mod16(fz), id });
      }
    } catch {
      // Ignore corrupt saved state
    }
  }

  private computeChunkLighting(chunk: Chunk): void {
    const blocks = chunk.blocks;
    const skyLight = chunk.skyLight;
    const blockLight = chunk.blockLight;

    // 1. Vertical skylight column pass using flat typed lookups
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const zOff = lz << 4;
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const colOff = zOff | lx;
        let light = 15;
        for (let y = CHUNK_HEIGHT - 1; y >= 0; y--) {
          const idx = (y << 8) | colOff;
          const id = blocks[idx];
          if (id === BlockId.AIR) {
            skyLight[idx] = light;
          } else if (IS_OCCLUDING[id]) {
            light = 0;
            skyLight[idx] = 0;
          } else {
            if (id === BlockId.WATER) light = light > 4 ? light - 2 : 2;
            else if (IS_LEAF[id]) light = light > 7 ? light - 3 : 4;
            skyLight[idx] = light;
          }
        }
      }
    }

    // 2. Emitter-only warm block-light BFS across 3x3 neighbors
    blockLight.fill(0);
    const neighbors = this.fillNeighborCache(chunk.cx, chunk.cz);
    const baseWx = chunk.cx * CHUNK_SIZE;
    const baseWz = chunk.cz * CHUNK_SIZE;

    const getFastBlock = (rx: number, y: number, rz: number): number => {
      if (y < 0 || y >= CHUNK_HEIGHT) return 0;
      let ox = 1;
      let oz = 1;
      let lx = rx;
      let lz = rz;
      if (lx < 0) { ox = 0; lx += CHUNK_SIZE; }
      else if (lx >= CHUNK_SIZE) { ox = 2; lx -= CHUNK_SIZE; }
      if (lz < 0) { oz = 0; lz += CHUNK_SIZE; }
      else if (lz >= CHUNK_SIZE) { oz = 2; lz -= CHUNK_SIZE; }
      const c = neighbors[oz * 3 + ox];
      return c ? c.blocks[(y << 8) | (lz << 4) | lx] : 0;
    };

    let qTail = 0;
    for (let i = 0; i < 9; i++) {
      const src = neighbors[i];
      if (!src || src.emitters.size === 0) continue;
      const offX = src.cx * CHUNK_SIZE - baseWx;
      const offZ = src.cz * CHUNK_SIZE - baseWz;

      for (const packed of src.emitters) {
        const y = packed >> 8;
        const lz = (packed >> 4) & 15;
        const lx = packed & 15;
        const rx = offX + lx;
        const rz = offZ + lz;
        if (rx < -BFS_PAD || rx >= CHUNK_SIZE + BFS_PAD || rz < -BFS_PAD || rz >= CHUNK_SIZE + BFS_PAD) {
          continue;
        }
        const emit = LIGHT_EMISSION[src.blocks[packed]];
        if (emit <= 0) continue;

        if (rx >= 0 && rx < CHUNK_SIZE && rz >= 0 && rz < CHUNK_SIZE) {
          blockLight[(y << 8) | (rz << 4) | rx] = emit;
        }

        // Skip BFS seed if all 6 immediate neighbors are opaque
        if (
          IS_OCCLUDING[getFastBlock(rx + 1, y, rz)] &&
          IS_OCCLUDING[getFastBlock(rx - 1, y, rz)] &&
          IS_OCCLUDING[getFastBlock(rx, y + 1, rz)] &&
          IS_OCCLUDING[getFastBlock(rx, y - 1, rz)] &&
          IS_OCCLUDING[getFastBlock(rx, y, rz + 1)] &&
          IS_OCCLUDING[getFastBlock(rx, y, rz - 1)]
        ) {
          continue;
        }

        if (qTail < BFS_MAX_QUEUE) {
          this.bfsX[qTail] = rx;
          this.bfsY[qTail] = y;
          this.bfsZ[qTail] = rz;
          this.bfsL[qTail] = emit;
          qTail++;
        }
      }
    }

    if (qTail === 0) return;

    this.bfsLight.fill(0);
    for (let i = 0; i < qTail; i++) {
      const gx = this.bfsX[i] + BFS_PAD;
      const gy = this.bfsY[i];
      const gz = this.bfsZ[i] + BFS_PAD;
      const idx = (gy * BFS_SPAN + gz) * BFS_SPAN + gx;
      if (this.bfsL[i] > this.bfsLight[idx]) {
        this.bfsLight[idx] = this.bfsL[i];
      }
    }

    let qHead = 0;
    while (qHead < qTail) {
      const rx = this.bfsX[qHead];
      const ry = this.bfsY[qHead];
      const rz = this.bfsZ[qHead];
      const level = this.bfsL[qHead];
      qHead++;

      if (level <= 1) continue;
      const nextLevel = level - 1;

      for (let d = 0; d < 6; d++) {
        const dir = BFS_DIRS[d];
        const nx = rx + dir[0];
        const ny = ry + dir[1];
        const nz = rz + dir[2];
        if (ny < 0 || ny >= CHUNK_HEIGHT) continue;
        const gx = nx + BFS_PAD;
        const gz = nz + BFS_PAD;
        if (gx < 0 || gx >= BFS_SPAN || gz < 0 || gz >= BFS_SPAN) continue;

        const idx = (ny * BFS_SPAN + gz) * BFS_SPAN + gx;
        if (this.bfsLight[idx] >= nextLevel) continue;

        const nBlock = getFastBlock(nx, ny, nz);
        if (nBlock !== 0 && IS_OCCLUDING[nBlock]) continue;

        this.bfsLight[idx] = nextLevel;
        if (qTail < BFS_MAX_QUEUE) {
          this.bfsX[qTail] = nx;
          this.bfsY[qTail] = ny;
          this.bfsZ[qTail] = nz;
          this.bfsL[qTail] = nextLevel;
          qTail++;
        }
      }
    }

    for (let y = 0; y < CHUNK_HEIGHT; y++) {
      const yBase = y * BFS_SPAN;
      const yChunk = y << 8;
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const zOff = (yBase + lz + BFS_PAD) * BFS_SPAN + BFS_PAD;
        const zChunk = yChunk | (lz << 4);
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const val = this.bfsLight[zOff + lx];
          if (val > blockLight[zChunk | lx]) {
            blockLight[zChunk | lx] = val;
          }
        }
      }
    }
  }

  private rebuildChunkMesh(chunk: Chunk, refCx: number, refCz: number): void {
    const key = chunkKey(chunk.cx, chunk.cz);
    const old = this.visuals.get(key);
    if (old) {
      this.disposeVisual(old);
      this.group.remove(old.group);
    }

    const neighbors = this.fillNeighborCache(chunk.cx, chunk.cz);
    const meshData = buildChunkMesh(chunk, neighbors, this.atlas);
    const chunkGroup = new THREE.Group();
    chunkGroup.position.set(chunk.cx * CHUNK_SIZE, 0, chunk.cz * CHUNK_SIZE);

    const dx = chunk.cx - refCx;
    const dz = chunk.cz - refCz;
    const nearShadow = this.shadowsEnabled && dx * dx + dz * dz <= 13;

    let solidMesh: THREE.Mesh | null = null;
    if (meshData.solidGeometry) {
      solidMesh = new THREE.Mesh(meshData.solidGeometry, this.materials.solid);
      solidMesh.castShadow = nearShadow;
      solidMesh.receiveShadow = this.shadowsEnabled;
      chunkGroup.add(solidMesh);
    }

    let floraMesh: THREE.Mesh | null = null;
    if (meshData.floraGeometry) {
      floraMesh = new THREE.Mesh(meshData.floraGeometry, this.materials.flora);
      floraMesh.receiveShadow = this.shadowsEnabled;
      chunkGroup.add(floraMesh);
    }

    let glassMesh: THREE.Mesh | null = null;
    if (meshData.glassGeometry) {
      glassMesh = new THREE.Mesh(meshData.glassGeometry, this.materials.glass);
      glassMesh.renderOrder = 2;
      chunkGroup.add(glassMesh);
    }

    let waterMesh: THREE.Mesh | null = null;
    if (meshData.waterGeometry) {
      waterMesh = new THREE.Mesh(meshData.waterGeometry, this.materials.water);
      waterMesh.renderOrder = 3;
      chunkGroup.add(waterMesh);
    }

    this.group.add(chunkGroup);
    this.visuals.set(key, {
      cx: chunk.cx,
      cz: chunk.cz,
      group: chunkGroup,
      solidMesh,
      floraMesh,
      glassMesh,
      waterMesh,
    });

    chunk.dirty = false;
    this.shadowsDirty = true;
  }

  private disposeVisual(visual: ChunkVisual): void {
    visual.solidMesh?.geometry.dispose();
    visual.floraMesh?.geometry.dispose();
    visual.glassMesh?.geometry.dispose();
    visual.waterMesh?.geometry.dispose();
  }

  public getLoadedChunkCount(): number {
    return this.chunks.size;
  }
}
