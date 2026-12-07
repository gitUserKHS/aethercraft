import { BiomeId, BlockId, BlockIdType } from '../types/blocks';
import { CHUNK_HEIGHT, CHUNK_SIZE, Chunk, WATER_LEVEL } from './Chunk';
import { NoiseField, hashCoords } from './Noise';

export interface SpawnInfo {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

type TreeKind = 'oak' | 'birch' | 'cherry' | 'pine';

const HERO_CHERRIES: readonly [number, number][] = [
  [-8, -3],
  [-7, 7],
  [-11, -10],
  [4, -14],
];

export class WorldGen {
  private readonly noise: NoiseField;
  private readonly detailNoise: NoiseField;
  private readonly biomeNoise: NoiseField;
  private readonly heightCache = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);

  constructor(public readonly seed: number) {
    this.noise = new NoiseField(seed);
    this.detailNoise = new NoiseField(seed + 1013);
    this.biomeNoise = new NoiseField(seed + 4099);
  }

  public getSpawnInfo(): SpawnInfo {
    return {
      x: 4.5,
      y: 25.2,
      z: -0.8,
      yaw: -Math.PI * 0.44, // Standing at the top of the pier steps looking straight out over the turquoise cove
      pitch: -0.06,
    };
  }

  public getBiomeAt(wx: number, wz: number): BiomeId {
    return this.getBiomeForHeight(wx, wz, this.getHeightAt(wx, wz));
  }

  private getBiomeForHeight(wx: number, wz: number, h: number): BiomeId {
    if (h >= 38) return 'peaks';
    if (h <= WATER_LEVEL + 1) return 'lagoon';

    const distSpawnSq = (wx + 12) * (wx + 12) + (wz + 14) * (wz + 14);
    if (distSpawnSq < 784) return 'sakura';

    const temp = this.biomeNoise.fbm2D(wx * 0.0055, wz * 0.0055, 2);
    const moist = this.biomeNoise.fbm2D(wx * 0.0055 + 120, wz * 0.0055 - 80, 2);

    if (temp > 0.14 && moist > 0.0) return 'sakura';
    if (moist > 0.18) return 'forest';
    if (h >= 30 && temp < 0.05) return 'highlands';
    return 'meadow';
  }

  private getHeightAt(wx: number, wz: number): number {
    const base = this.noise.fbm2D(wx * 0.011, wz * 0.011, 4) * 11;
    const ridge = this.noise.ridged2D(wx * 0.0085 + 40, wz * 0.0085 - 25, 3);
    const mountainWeight = Math.max(0, this.biomeNoise.simplex2D(wx * 0.005 - 30, wz * 0.005 + 15) - 0.1) * 1.45;
    const detail = this.detailNoise.fbm2D(wx * 0.04, wz * 0.04, 2) * 2.1;

    let rawHeight = 24.5 + base + ridge * 21 * mountainWeight + detail;

    // Shape curated scenic vista around spawn (0, 0)
    const dTerraceSq = wx * wx + (wz - 2) * (wz - 2);
    if (dTerraceSq < 324) {
      const t = 1 - Math.sqrt(dTerraceSq) / 18;
      const smooth = t * t * (3 - 2 * t);
      rawHeight = rawHeight * (1 - smooth) + 25.0 * smooth;
    }

    const coveDx = (wx - 15) * 0.85;
    const coveDz = (wz + 12) * 0.85;
    const dCoveSq = coveDx * coveDx + coveDz * coveDz;
    if (dCoveSq < 324) {
      const t = 1 - Math.sqrt(dCoveSq) / 18;
      const smooth = t * t * (3 - 2 * t);
      rawHeight = rawHeight * (1 - smooth) + 16.8 * smooth;
    }

    const dKnollSq = (wx + 16) * (wx + 16) + (wz + 16) * (wz + 16);
    if (dKnollSq < 324) {
      const t = 1 - Math.sqrt(dKnollSq) / 18;
      const smooth = t * t * (3 - 2 * t);
      rawHeight = rawHeight * (1 - smooth) + 28.5 * smooth;
    }

    return Math.max(4, Math.min(CHUNK_HEIGHT - 10, Math.round(rawHeight)));
  }

  public generateChunk(chunk: Chunk): void {
    const baseWx = chunk.cx * CHUNK_SIZE;
    const baseWz = chunk.cz * CHUNK_SIZE;

    // 1. Base terrain strata (fast column fill with cached heightmap)
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const wz = baseWz + lz;
      const zRow = lz << 4;
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = baseWx + lx;
        const surfaceY = this.getHeightAt(wx, wz);
        this.heightCache[zRow | lx] = surfaceY;
        const biome = this.getBiomeForHeight(wx, wz, surfaceY);
        const colBase = zRow | lx;

        const stoneTop = Math.max(1, surfaceY - 3);
        const subBlock: BlockIdType =
          surfaceY <= WATER_LEVEL + 1 || biome === 'lagoon'
            ? BlockId.SAND
            : surfaceY >= 40
              ? BlockId.STONE
              : BlockId.DIRT;

        let surfaceBlock: BlockIdType;
        if (surfaceY <= WATER_LEVEL || (surfaceY === WATER_LEVEL + 1 && biome === 'lagoon')) {
          surfaceBlock = BlockId.SAND;
        } else if (surfaceY >= 42) {
          surfaceBlock = BlockId.SNOW;
        } else if (surfaceY >= 38) {
          surfaceBlock = BlockId.SNOW_GRASS;
        } else if (biome === 'highlands' && this.detailNoise.simplex2D(wx * 0.1, wz * 0.1) > 0.3) {
          surfaceBlock = BlockId.STONE;
        } else {
          surfaceBlock = BlockId.GRASS;
        }

        chunk.blocks[colBase] = BlockId.BASALT;
        for (let y = 1; y < stoneTop; y++) {
          chunk.blocks[(y << 8) | colBase] =
            y < 14 && hashCoords(wx, y, wz, this.seed + 19) > 0.78 ? BlockId.BASALT : BlockId.STONE;
        }
        for (let y = stoneTop; y < surfaceY; y++) {
          chunk.blocks[(y << 8) | colBase] = subBlock;
        }
        chunk.blocks[(surfaceY << 8) | colBase] = surfaceBlock;

        if (surfaceY < WATER_LEVEL) {
          for (let y = surfaceY + 1; y <= WATER_LEVEL; y++) {
            chunk.blocks[(y << 8) | colBase] = BlockId.WATER;
          }
        }

        // Surface flora (avoid starter structure footprint)
        const distStructSq = (wx - 2) * (wx - 2) + wz * wz;
        if (surfaceY > WATER_LEVEL + 1 && surfaceY < 37 && distStructSq > 81) {
          const floraRand = hashCoords(wx, surfaceY, wz, this.seed + 77);
          const patch = this.detailNoise.simplex2D(wx * 0.08, wz * 0.08);
          let flora: BlockIdType = BlockId.AIR;
          if (biome === 'sakura') {
            if (floraRand > 0.91) flora = BlockId.FLOWER_LAVENDER;
            else if (floraRand > 0.84) flora = BlockId.FLOWER_DAISY;
            else if (floraRand > 0.72 && patch > -0.1) flora = BlockId.TALL_GRASS;
          } else if (biome === 'meadow') {
            if (floraRand > 0.94) flora = BlockId.FLOWER_POPPY;
            else if (floraRand > 0.89) flora = BlockId.FLOWER_DAISY;
            else if (floraRand > 0.85) flora = BlockId.FLOWER_LAVENDER;
            else if (floraRand > 0.66) flora = BlockId.TALL_GRASS;
          } else if (biome === 'forest') {
            if (floraRand > 0.82) flora = BlockId.TALL_GRASS;
            else if (floraRand > 0.78) flora = BlockId.FLOWER_DAISY;
          }
          if (flora !== BlockId.AIR) {
            chunk.blocks[((surfaceY + 1) << 8) | colBase] = flora;
          }
        }
      }
    }

    // 2. Cross-chunk safe procedural trees iterating only over overlapping 5x5 grid cells
    const margin = 3;
    const minWx = baseWx - margin;
    const maxWx = baseWx + CHUNK_SIZE + margin - 1;
    const minWz = baseWz - margin;
    const maxWz = baseWz + CHUNK_SIZE + margin - 1;

    const minCellX = Math.floor(minWx / 5);
    const maxCellX = Math.floor(maxWx / 5);
    const minCellZ = Math.floor(minWz / 5);
    const maxCellZ = Math.floor(maxWz / 5);

    for (let cz = minCellZ; cz <= maxCellZ; cz++) {
      for (let cx = minCellX; cx <= maxCellX; cx++) {
        const tx = cx * 5 + Math.floor(hashCoords(cx, 1, cz, this.seed + 301) * 4);
        const tz = cz * 5 + Math.floor(hashCoords(cx, 2, cz, this.seed + 302) * 4);
        if (tx < minWx || tx > maxWx || tz < minWz || tz > maxWz) continue;
        if (tx >= -6 && tx <= 14 && tz >= -12 && tz <= 8) continue;

        const groundY = this.getCachedOrComputeHeight(tx, tz, baseWx, baseWz);
        if (groundY <= WATER_LEVEL + 1 || groundY >= 41) continue;

        const biome = this.getBiomeForHeight(tx, tz, groundY);
        const density = hashCoords(cx, 3, cz, this.seed + 303);
        const spawns =
          (biome === 'forest' && density > 0.32) ||
          (biome === 'sakura' && density > 0.45) ||
          (biome === 'highlands' && density > 0.62) ||
          (biome === 'meadow' && density > 0.78);
        if (!spawns) continue;

        const kind = this.getTreeKind(tx, tz, groundY, biome);
        this.stampTreeInChunk(chunk, tx, groundY + 1, tz, kind);
      }
    }

    // Curated hero cherry trees flanking the starter terrace
    for (let i = 0; i < HERO_CHERRIES.length; i++) {
      const [hx, hz] = HERO_CHERRIES[i];
      if (hx < minWx || hx > maxWx || hz < minWz || hz > maxWz) continue;
      const groundY = this.getCachedOrComputeHeight(hx, hz, baseWx, baseWz);
      if (groundY > WATER_LEVEL + 1 && groundY < 41) {
        this.stampTreeInChunk(chunk, hx, groundY + 1, hz, 'cherry');
      }
    }

    // 3. Curated architectural starter overlook, pier, pavilion, and glowing lanterns
    this.stampStarterArchitecture(chunk);

    chunk.generated = true;
    chunk.dirty = true;
  }

  private getCachedOrComputeHeight(wx: number, wz: number, baseWx: number, baseWz: number): number {
    const lx = wx - baseWx;
    const lz = wz - baseWz;
    if (lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE) {
      return this.heightCache[(lz << 4) | lx];
    }
    return this.getHeightAt(wx, wz);
  }

  private getTreeKind(wx: number, wz: number, groundY: number, biome: BiomeId): TreeKind {
    if (groundY >= 34) return 'pine';
    if (biome === 'sakura') return 'cherry';
    if (biome === 'highlands') return 'pine';
    const r = hashCoords(wx, 9, wz, this.seed + 505);
    if (biome === 'forest') {
      if (r < 0.42) return 'birch';
      if (r < 0.86) return 'oak';
      return 'pine';
    }
    return r < 0.35 ? 'birch' : 'oak';
  }

  private placeIfInChunk(chunk: Chunk, wx: number, wy: number, wz: number, id: BlockIdType, onlyAir = false): void {
    if (wy < 1 || wy >= CHUNK_HEIGHT) return;
    const lx = wx - chunk.cx * CHUNK_SIZE;
    const lz = wz - chunk.cz * CHUNK_SIZE;
    if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE) return;
    const idx = (wy << 8) | (lz << 4) | lx;
    if (onlyAir && chunk.blocks[idx] !== BlockId.AIR) return;
    chunk.setBlockRaw(idx, id);
  }

  private stampTreeInChunk(chunk: Chunk, wx: number, baseY: number, wz: number, kind: TreeKind): void {
    const hHash = hashCoords(wx, baseY, wz, this.seed + 909);

    if (kind === 'pine') {
      const height = 6 + Math.floor(hHash * 3);
      for (let y = 0; y < height; y++) {
        this.placeIfInChunk(chunk, wx, baseY + y, wz, BlockId.OAK_LOG);
      }
      for (let y = 2; y <= height + 1; y++) {
        const radius = y === height + 1 ? 0 : y >= height - 1 ? 1 : y % 2 === 0 ? 2 : 1;
        for (let dz = -radius; dz <= radius; dz++) {
          for (let dx = -radius; dx <= radius; dx++) {
            if (Math.abs(dx) === radius && Math.abs(dz) === radius && radius > 1) continue;
            this.placeIfInChunk(chunk, wx + dx, baseY + y, wz + dz, BlockId.PINE_LEAVES, true);
          }
        }
      }
      return;
    }

    const trunkId = kind === 'birch' ? BlockId.BIRCH_LOG : kind === 'cherry' ? BlockId.CHERRY_LOG : BlockId.OAK_LOG;
    const leafId = kind === 'cherry' ? BlockId.CHERRY_LEAVES : BlockId.OAK_LEAVES;
    const trunkHeight = kind === 'cherry' ? 4 + Math.floor(hHash * 2) : 4 + Math.floor(hHash * 3);

    for (let y = 0; y < trunkHeight; y++) {
      this.placeIfInChunk(chunk, wx, baseY + y, wz, trunkId);
    }

    const canopyStart = trunkHeight - 2;
    const canopyTop = trunkHeight + (kind === 'cherry' ? 2 : 1);
    for (let y = canopyStart; y <= canopyTop; y++) {
      const radius = y === canopyTop ? 1 : 2;
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const corner = Math.abs(dx) === radius && Math.abs(dz) === radius;
          if (corner && (y === canopyTop || hashCoords(wx + dx, baseY + y, wz + dz, this.seed) > 0.4)) {
            continue;
          }
          this.placeIfInChunk(chunk, wx + dx, baseY + y, wz + dz, leafId, true);
        }
      }
    }

    if (kind === 'cherry') {
      const offsets: readonly [number, number][] = [[-2, 0], [2, 0], [0, -2], [0, 2]];
      for (const [ox, oz] of offsets) {
        if (hashCoords(wx + ox, baseY, wz + oz, this.seed + 77) > 0.35) {
          this.placeIfInChunk(chunk, wx + ox, baseY + canopyStart - 1, wz + oz, BlockId.CHERRY_LEAVES, true);
        }
      }
    }
  }

  private stampStarterArchitecture(chunk: Chunk): void {
    const minWx = chunk.cx * CHUNK_SIZE;
    const maxWx = minWx + CHUNK_SIZE - 1;
    const minWz = chunk.cz * CHUNK_SIZE;
    const maxWz = minWz + CHUNK_SIZE - 1;

    if (maxWx < -6 || minWx > 13 || maxWz < -9 || minWz > 7) return;

    const set = (wx: number, wy: number, wz: number, id: BlockIdType) => this.placeIfInChunk(chunk, wx, wy, wz, id);

    // 1. Stone-brick & oak-plank overlook terrace at y = 25
    for (let wz = -1; wz <= 5; wz++) {
      for (let wx = -4; wx <= 3; wx++) {
        for (let y = 26; y <= 33; y++) set(wx, y, wz, BlockId.AIR);
        const isEdge = wx === -4 || wx === 3 || wz === -1 || wz === 5;
        set(wx, 24, wz, BlockId.STONE_BRICKS);
        set(wx, 25, wz, isEdge ? BlockId.STONE_BRICKS : BlockId.OAK_PLANKS);
      }
    }

    const corners: readonly [number, number][] = [[-4, -1], [-4, 5], [3, 5]];
    for (const [cx, cz] of corners) {
      set(cx, 26, cz, BlockId.CHISELED_STONE);
      set(cx, 27, cz, BlockId.LANTERN);
    }

    // 2. Cozy minimalist pavilion shelter
    set(-4, 26, -1, BlockId.OAK_LOG);
    set(-4, 27, -1, BlockId.OAK_LOG);
    set(-4, 28, -1, BlockId.OAK_LOG);
    set(-4, 26, 2, BlockId.OAK_LOG);
    set(-4, 27, 2, BlockId.OAK_LOG);
    set(-4, 28, 2, BlockId.OAK_LOG);
    set(-1, 26, -1, BlockId.OAK_LOG);
    set(-1, 27, -1, BlockId.OAK_LOG);
    set(-1, 28, -1, BlockId.OAK_LOG);

    set(-4, 26, 0, BlockId.WHITE_PLASTER);
    set(-4, 26, 1, BlockId.WHITE_PLASTER);
    set(-4, 27, 0, BlockId.GLASS);
    set(-4, 27, 1, BlockId.GLASS);
    set(-4, 28, 0, BlockId.WHITE_PLASTER);
    set(-4, 28, 1, BlockId.WHITE_PLASTER);

    for (let wz = -1; wz <= 2; wz++) {
      for (let wx = -4; wx <= -1; wx++) {
        set(wx, 29, wz, wx === -4 || wx === -1 ? BlockId.OAK_PLANKS : BlockId.TERRACOTTA);
      }
    }
    set(-2, 28, 0, BlockId.LANTERN);

    // 3. Stepped wooden pier leading down toward the turquoise cove
    for (let wx = 4; wx <= 5; wx++) {
      for (let wz = -2; wz <= 1; wz++) {
        for (let y = 25; y <= 30; y++) set(wx, y, wz, BlockId.AIR);
        set(wx, 24, wz, BlockId.OAK_PLANKS);
        set(wx, 23, wz, BlockId.STONE_BRICKS);
      }
    }

    for (let wx = 6; wx <= 12; wx++) {
      for (let wz = -4; wz <= -1; wz++) {
        for (let y = 24; y <= 29; y++) set(wx, y, wz, BlockId.AIR);
        set(wx, 23, wz, (wx + wz) % 2 === 0 ? BlockId.BIRCH_PLANKS : BlockId.OAK_PLANKS);
      }
      // Keep pier south shoulder clear so player can step around lanterns freely
      for (let y = 24; y <= 28; y++) set(wx, y, 0, BlockId.AIR);
    }
    for (const [px, pz] of [[6, -4], [6, -1], [12, -4], [12, -1]] as const) {
      for (let y = 16; y <= 23; y++) set(px, y, pz, BlockId.OAK_LOG);
    }
    set(12, 24, -4, BlockId.OAK_LOG);
    set(12, 25, -4, BlockId.LANTERN);
    set(12, 24, -1, BlockId.OAK_LOG);
    set(12, 25, -1, BlockId.LANTERN);

    set(0, 26, 5, BlockId.FLOWER_LAVENDER);
    set(1, 26, 5, BlockId.FLOWER_DAISY);
    set(2, 26, 5, BlockId.FLOWER_POPPY);
    set(3, 26, -1, BlockId.LANTERN);
  }
}
