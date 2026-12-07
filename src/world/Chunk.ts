import { LIGHT_EMISSION } from '../blocks/BlockRegistry';
import { BlockIdType } from '../types/blocks';

export const CHUNK_SIZE = 16;
export const CHUNK_HEIGHT = 64;
export const WATER_LEVEL = 22;

export function mod16(n: number): number {
  return ((n % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
}

export function chunkKey(cx: number, cz: number): number {
  return (cx + 32768) * 65536 + (cz + 32768);
}

export class Chunk {
  public readonly blocks = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
  public readonly skyLight = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
  public readonly blockLight = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
  public readonly emitters = new Set<number>();
  public dirty = true;
  public generated = false;

  constructor(
    public readonly cx: number,
    public readonly cz: number
  ) {}

  public getBlock(x: number, y: number, z: number): BlockIdType {
    if (y < 0 || y >= CHUNK_HEIGHT || x < 0 || x >= CHUNK_SIZE || z < 0 || z >= CHUNK_SIZE) {
      return 0;
    }
    return this.blocks[(y << 8) | (z << 4) | x] as BlockIdType;
  }

  public setBlock(x: number, y: number, z: number, id: BlockIdType): void {
    if (y < 0 || y >= CHUNK_HEIGHT || x < 0 || x >= CHUNK_SIZE || z < 0 || z >= CHUNK_SIZE) {
      return;
    }
    const idx = (y << 8) | (z << 4) | x;
    this.blocks[idx] = id;
    if (LIGHT_EMISSION[id] > 0) {
      this.emitters.add(idx);
    } else {
      this.emitters.delete(idx);
    }
    this.dirty = true;
  }

  public setBlockRaw(idx: number, id: BlockIdType): void {
    this.blocks[idx] = id;
    if (LIGHT_EMISSION[id] > 0) {
      this.emitters.add(idx);
    } else {
      this.emitters.delete(idx);
    }
  }

  public getSkyLight(x: number, y: number, z: number): number {
    if (y >= CHUNK_HEIGHT) return 15;
    if (y < 0 || x < 0 || x >= CHUNK_SIZE || z < 0 || z >= CHUNK_SIZE) return 0;
    return this.skyLight[(y << 8) | (z << 4) | x];
  }

  public getBlockLight(x: number, y: number, z: number): number {
    if (y < 0 || y >= CHUNK_HEIGHT || x < 0 || x >= CHUNK_SIZE || z < 0 || z >= CHUNK_SIZE) return 0;
    return this.blockLight[(y << 8) | (z << 4) | x];
  }
}
