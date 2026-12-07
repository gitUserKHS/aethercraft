import * as THREE from 'three';
import {
  EMISSIVE_STRENGTH,
  IS_LEAF,
  IS_OCCLUDING,
  RENDER_TYPE_CODE,
  TILE_BOTTOM,
  TILE_SIDE,
  TILE_TOP,
  WIND_SWAY,
} from '../blocks/BlockRegistry';
import { TextureAtlas } from '../textures/TextureAtlas';
import { BlockId } from '../types/blocks';
import { CHUNK_HEIGHT, CHUNK_SIZE, Chunk } from './Chunk';

export interface ChunkMeshData {
  solidGeometry: THREE.BufferGeometry | null;
  floraGeometry: THREE.BufferGeometry | null;
  glassGeometry: THREE.BufferGeometry | null;
  waterGeometry: THREE.BufferGeometry | null;
}

interface FaceDef {
  nx: number;
  ny: number;
  nz: number;
  corners: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number]
  ];
  tileRole: 0 | 1 | 2; // 0=top, 1=bottom, 2=side
  dirShade: number;
}

// All 6 faces strictly CCW when viewed from outside
const FACES: readonly FaceDef[] = [
  {
    nx: 0, ny: 1, nz: 0,
    corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
    tileRole: 0,
    dirShade: 1.0,
  },
  {
    nx: 0, ny: -1, nz: 0,
    corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
    tileRole: 1,
    dirShade: 0.72,
  },
  {
    nx: 0, ny: 0, nz: 1,
    corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
    tileRole: 2,
    dirShade: 0.92,
  },
  {
    nx: 0, ny: 0, nz: -1,
    corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
    tileRole: 2,
    dirShade: 0.86,
  },
  {
    nx: 1, ny: 0, nz: 0,
    corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
    tileRole: 2,
    dirShade: 0.88,
  },
  {
    nx: -1, ny: 0, nz: 0,
    corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
    tileRole: 2,
    dirShade: 0.84,
  },
];

const AO_CURVE = new Float32Array([0.42, 0.64, 0.82, 1.0]);

class TypedGeometryBuilder {
  private capacityVerts: number;
  private positions: Float32Array;
  private normals: Float32Array;
  private uvs: Float32Array;
  private lights: Float32Array;
  private winds: Float32Array;
  private emissives: Float32Array;
  private shores: Float32Array | null;
  private indices: Uint32Array;

  private vertexCount = 0;
  private indexCount = 0;

  constructor(includeShore: boolean, initialQuads = 1024) {
    this.capacityVerts = initialQuads * 4;
    this.positions = new Float32Array(this.capacityVerts * 3);
    this.normals = new Float32Array(this.capacityVerts * 3);
    this.uvs = new Float32Array(this.capacityVerts * 2);
    this.lights = new Float32Array(this.capacityVerts * 3);
    this.winds = new Float32Array(this.capacityVerts);
    this.emissives = new Float32Array(this.capacityVerts);
    this.shores = includeShore ? new Float32Array(this.capacityVerts) : null;
    this.indices = new Uint32Array(initialQuads * 6);
  }

  public reset(): void {
    this.vertexCount = 0;
    this.indexCount = 0;
  }

  private grow(): void {
    const nextCap = this.capacityVerts * 2;
    const growF = (src: Float32Array, stride: number) => {
      const dst = new Float32Array(nextCap * stride);
      dst.set(src);
      return dst;
    };
    this.positions = growF(this.positions, 3);
    this.normals = growF(this.normals, 3);
    this.uvs = growF(this.uvs, 2);
    this.lights = growF(this.lights, 3);
    this.winds = growF(this.winds, 1);
    this.emissives = growF(this.emissives, 1);
    if (this.shores) {
      this.shores = growF(this.shores, 1);
    }
    const nextIdx = new Uint32Array((nextCap / 4) * 6);
    nextIdx.set(this.indices);
    this.indices = nextIdx;
    this.capacityVerts = nextCap;
  }

  public addQuad(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    x3: number, y3: number, z3: number,
    nx: number, ny: number, nz: number,
    u0: number, v0: number, u1: number, v1: number,
    ao0: number, ao1: number, ao2: number, ao3: number,
    sky0: number, sky1: number, sky2: number, sky3: number,
    blk0: number, blk1: number, blk2: number, blk3: number,
    w0: number, w1: number, w2: number, w3: number,
    emissive: number,
    s0 = 0, s1 = 0, s2 = 0, s3 = 0,
    flipDiag = false
  ): void {
    if (this.vertexCount + 4 > this.capacityVerts) {
      this.grow();
    }

    const base = this.vertexCount;
    const p = base * 3;
    this.positions[p] = x0; this.positions[p + 1] = y0; this.positions[p + 2] = z0;
    this.positions[p + 3] = x1; this.positions[p + 4] = y1; this.positions[p + 5] = z1;
    this.positions[p + 6] = x2; this.positions[p + 7] = y2; this.positions[p + 8] = z2;
    this.positions[p + 9] = x3; this.positions[p + 10] = y3; this.positions[p + 11] = z3;

    this.normals[p] = nx; this.normals[p + 1] = ny; this.normals[p + 2] = nz;
    this.normals[p + 3] = nx; this.normals[p + 4] = ny; this.normals[p + 5] = nz;
    this.normals[p + 6] = nx; this.normals[p + 7] = ny; this.normals[p + 8] = nz;
    this.normals[p + 9] = nx; this.normals[p + 10] = ny; this.normals[p + 11] = nz;

    this.lights[p] = ao0; this.lights[p + 1] = sky0; this.lights[p + 2] = blk0;
    this.lights[p + 3] = ao1; this.lights[p + 4] = sky1; this.lights[p + 5] = blk1;
    this.lights[p + 6] = ao2; this.lights[p + 7] = sky2; this.lights[p + 8] = blk2;
    this.lights[p + 9] = ao3; this.lights[p + 10] = sky3; this.lights[p + 11] = blk3;

    const uBase = base * 2;
    this.uvs[uBase] = u0; this.uvs[uBase + 1] = v0;
    this.uvs[uBase + 2] = u1; this.uvs[uBase + 3] = v0;
    this.uvs[uBase + 4] = u1; this.uvs[uBase + 5] = v1;
    this.uvs[uBase + 6] = u0; this.uvs[uBase + 7] = v1;

    this.winds[base] = w0;
    this.winds[base + 1] = w1;
    this.winds[base + 2] = w2;
    this.winds[base + 3] = w3;

    this.emissives[base] = emissive;
    this.emissives[base + 1] = emissive;
    this.emissives[base + 2] = emissive;
    this.emissives[base + 3] = emissive;

    if (this.shores) {
      this.shores[base] = s0;
      this.shores[base + 1] = s1;
      this.shores[base + 2] = s2;
      this.shores[base + 3] = s3;
    }

    const i = this.indexCount;
    if (flipDiag) {
      this.indices[i] = base + 1;
      this.indices[i + 1] = base + 2;
      this.indices[i + 2] = base + 3;
      this.indices[i + 3] = base + 3;
      this.indices[i + 4] = base;
      this.indices[i + 5] = base + 1;
    } else {
      this.indices[i] = base;
      this.indices[i + 1] = base + 1;
      this.indices[i + 2] = base + 2;
      this.indices[i + 3] = base + 2;
      this.indices[i + 4] = base + 3;
      this.indices[i + 5] = base;
    }

    this.vertexCount += 4;
    this.indexCount += 6;
  }

  public build(): THREE.BufferGeometry | null {
    const vc = this.vertexCount;
    if (vc === 0) return null;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(this.positions.slice(0, vc * 3), 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(this.normals.slice(0, vc * 3), 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(this.uvs.slice(0, vc * 2), 2));
    geom.setAttribute('aLight', new THREE.BufferAttribute(this.lights.slice(0, vc * 3), 3));
    geom.setAttribute('aWind', new THREE.BufferAttribute(this.winds.slice(0, vc), 1));
    geom.setAttribute('aEmissive', new THREE.BufferAttribute(this.emissives.slice(0, vc), 1));
    if (this.shores) {
      geom.setAttribute('aShore', new THREE.BufferAttribute(this.shores.slice(0, vc), 1));
    }
    const idxSlice = this.indices.slice(0, this.indexCount);
    geom.setIndex(new THREE.BufferAttribute(idxSlice, 1));
    geom.computeBoundingSphere();
    return geom;
  }
}

// Persistent reusable builders (safe because chunk meshing runs synchronously on main thread)
const solidBuilder = new TypedGeometryBuilder(false, 4096);
const floraBuilder = new TypedGeometryBuilder(false, 512);
const glassBuilder = new TypedGeometryBuilder(false, 256);
const waterBuilder = new TypedGeometryBuilder(true, 1024);

// Scratch corner lighting values to avoid tuple allocations
let tmpAo = 1;
let tmpSky = 1;
let tmpBlk = 0;

export function buildChunkMesh(
  chunk: Chunk,
  neighbors: readonly (Chunk | undefined)[],
  atlas: TextureAtlas
): ChunkMeshData {
  solidBuilder.reset();
  floraBuilder.reset();
  glassBuilder.reset();
  waterBuilder.reset();

  const uvTable = atlas.uvTable;
  const centerBlocks = chunk.blocks;
  const centerSky = chunk.skyLight;
  const centerBlk = chunk.blockLight;

  const getBlockLocal = (lx: number, y: number, lz: number): number => {
    if (y < 0 || y >= CHUNK_HEIGHT) return 0;
    if (lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE) {
      return centerBlocks[(y << 8) | (lz << 4) | lx];
    }
    let ox = 1;
    let oz = 1;
    if (lx < 0) { ox = 0; lx += CHUNK_SIZE; }
    else if (lx >= CHUNK_SIZE) { ox = 2; lx -= CHUNK_SIZE; }
    if (lz < 0) { oz = 0; lz += CHUNK_SIZE; }
    else if (lz >= CHUNK_SIZE) { oz = 2; lz -= CHUNK_SIZE; }
    const n = neighbors[oz * 3 + ox];
    return n ? n.blocks[(y << 8) | (lz << 4) | lx] : 0;
  };

  const getSkyLocal = (lx: number, y: number, lz: number): number => {
    if (y >= CHUNK_HEIGHT) return 15;
    if (y < 0) return 0;
    if (lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE) {
      return centerSky[(y << 8) | (lz << 4) | lx];
    }
    let ox = 1;
    let oz = 1;
    if (lx < 0) { ox = 0; lx += CHUNK_SIZE; }
    else if (lx >= CHUNK_SIZE) { ox = 2; lx -= CHUNK_SIZE; }
    if (lz < 0) { oz = 0; lz += CHUNK_SIZE; }
    else if (lz >= CHUNK_SIZE) { oz = 2; lz -= CHUNK_SIZE; }
    const n = neighbors[oz * 3 + ox];
    return n ? n.skyLight[(y << 8) | (lz << 4) | lx] : 15;
  };

  const getBlkLocal = (lx: number, y: number, lz: number): number => {
    if (y < 0 || y >= CHUNK_HEIGHT) return 0;
    if (lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE) {
      return centerBlk[(y << 8) | (lz << 4) | lx];
    }
    let ox = 1;
    let oz = 1;
    if (lx < 0) { ox = 0; lx += CHUNK_SIZE; }
    else if (lx >= CHUNK_SIZE) { ox = 2; lx -= CHUNK_SIZE; }
    if (lz < 0) { oz = 0; lz += CHUNK_SIZE; }
    else if (lz >= CHUNK_SIZE) { oz = 2; lz -= CHUNK_SIZE; }
    const n = neighbors[oz * 3 + ox];
    return n ? n.blockLight[(y << 8) | (lz << 4) | lx] : 0;
  };

  const sampleCorner = (
    lx: number,
    y: number,
    lz: number,
    nx: number,
    ny: number,
    nz: number,
    cx: number,
    cy: number,
    cz: number,
    computeAO: boolean
  ): void => {
    const fx = lx + nx;
    const fy = y + ny;
    const fz = lz + nz;

    const sx = nx === 0 ? (cx === 1 ? 1 : -1) : 0;
    const sy = ny === 0 ? (cy === 1 ? 1 : -1) : 0;
    const sz = nz === 0 ? (cz === 1 ? 1 : -1) : 0;

    let t1x = 0, t1y = 0, t1z = 0;
    let t2x = 0, t2y = 0, t2z = 0;
    if (nx === 0) {
      t1x = sx;
      if (ny === 0) t2y = sy;
      else t2z = sz;
    } else {
      t1y = sy;
      t2z = sz;
    }

    const s1Occ = IS_OCCLUDING[getBlockLocal(fx + t1x, fy + t1y, fz + t1z)];
    const s2Occ = IS_OCCLUDING[getBlockLocal(fx + t2x, fy + t2y, fz + t2z)];
    const cOcc = IS_OCCLUDING[getBlockLocal(fx + sx, fy + sy, fz + sz)];

    const aoIdx = computeAO ? (s1Occ && s2Occ ? 0 : 3 - (s1Occ + s2Occ + cOcc)) : 3;
    tmpAo = AO_CURVE[aoIdx];

    let skySum = getSkyLocal(fx, fy, fz);
    let blkSum = getBlkLocal(fx, fy, fz);
    let samples = 1;

    if (!s1Occ) {
      skySum += getSkyLocal(fx + t1x, fy + t1y, fz + t1z);
      blkSum += getBlkLocal(fx + t1x, fy + t1y, fz + t1z);
      samples++;
    }
    if (!s2Occ) {
      skySum += getSkyLocal(fx + t2x, fy + t2y, fz + t2z);
      blkSum += getBlkLocal(fx + t2x, fy + t2y, fz + t2z);
      samples++;
    }
    if (!cOcc && !(s1Occ && s2Occ)) {
      skySum += getSkyLocal(fx + sx, fy + sy, fz + sz);
      blkSum += getBlkLocal(fx + sx, fy + sy, fz + sz);
      samples++;
    }

    const inv = 1 / (samples * 15);
    tmpSky = skySum * inv;
    tmpBlk = blkSum * inv;
  };

  for (let y = 0; y < CHUNK_HEIGHT; y++) {
    const yOff = y << 8;
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const zOff = yOff | (lz << 4);
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const id = centerBlocks[zOff | lx];
        if (id === BlockId.AIR) continue;

        const rCode = RENDER_TYPE_CODE[id];
        const wind = WIND_SWAY[id];
        const emissive = EMISSIVE_STRENGTH[id];

        if (rCode === 1) {
          // Flora
          const uvBase = TILE_SIDE[id] * 4;
          const u0 = uvTable[uvBase];
          const v0 = uvTable[uvBase + 1];
          const u1 = uvTable[uvBase + 2];
          const v1 = uvTable[uvBase + 3];
          const sky = centerSky[zOff | lx] / 15;
          const blk = centerBlk[zOff | lx] / 15;

          floraBuilder.addQuad(
            lx + 0.14, y, lz + 0.14,
            lx + 0.86, y, lz + 0.86,
            lx + 0.86, y + 0.96, lz + 0.86,
            lx + 0.14, y + 0.96, lz + 0.14,
            0, 1, 0,
            u0, v0, u1, v1,
            0.78, 0.78, 1.0, 1.0,
            sky, sky, sky, sky,
            blk, blk, blk, blk,
            0, 0, wind, wind,
            emissive
          );
          floraBuilder.addQuad(
            lx + 0.14, y, lz + 0.86,
            lx + 0.86, y, lz + 0.14,
            lx + 0.86, y + 0.96, lz + 0.14,
            lx + 0.14, y + 0.96, lz + 0.86,
            0, 1, 0,
            u0, v0, u1, v1,
            0.78, 0.78, 1.0, 1.0,
            sky, sky, sky, sky,
            blk, blk, blk, blk,
            0, 0, wind, wind,
            emissive
          );
          continue;
        }

        if (rCode === 3) {
          // Water
          const uvBase = TILE_TOP[id] * 4;
          const u0 = uvTable[uvBase];
          const v0 = uvTable[uvBase + 1];
          const u1 = uvTable[uvBase + 2];
          const v1 = uvTable[uvBase + 3];

          const upBlock = getBlockLocal(lx, y + 1, lz);
          const topOpen = upBlock !== BlockId.WATER && !IS_OCCLUDING[upBlock];
          const topDrop = topOpen ? 0.12 : 0;

          if (topOpen) {
            const skyRaw = getSkyLocal(lx, y + 1, lz) / 15;
            const sky = skyRaw > 0.25 ? skyRaw : 0.25;
            const blk = getBlkLocal(lx, y + 1, lz) / 15;

            const s1L = IS_OCCLUDING[getBlockLocal(lx - 1, y, lz)];
            const s1R = IS_OCCLUDING[getBlockLocal(lx + 1, y, lz)];
            const s2F = IS_OCCLUDING[getBlockLocal(lx, y, lz + 1)];
            const s2B = IS_OCCLUDING[getBlockLocal(lx, y, lz - 1)];

            const s0 = Math.min(1, (s1L + s2F + IS_OCCLUDING[getBlockLocal(lx - 1, y, lz + 1)] * 0.6) * 0.55);
            const s1 = Math.min(1, (s1R + s2F + IS_OCCLUDING[getBlockLocal(lx + 1, y, lz + 1)] * 0.6) * 0.55);
            const s2 = Math.min(1, (s1R + s2B + IS_OCCLUDING[getBlockLocal(lx + 1, y, lz - 1)] * 0.6) * 0.55);
            const s3 = Math.min(1, (s1L + s2B + IS_OCCLUDING[getBlockLocal(lx - 1, y, lz - 1)] * 0.6) * 0.55);

            waterBuilder.addQuad(
              lx, y + 1 - topDrop, lz + 1,
              lx + 1, y + 1 - topDrop, lz + 1,
              lx + 1, y + 1 - topDrop, lz,
              lx, y + 1 - topDrop, lz,
              0, 1, 0,
              u0, v0, u1, v1,
              1, 1, 1, 1,
              sky, sky, sky, sky,
              blk, blk, blk, blk,
              0, 0, 0, 0,
              0,
              s0, s1, s2, s3
            );
          }

          for (let f = 2; f < 6; f++) {
            const face = FACES[f];
            const nId = getBlockLocal(lx + face.nx, y + face.ny, lz + face.nz);
            if (nId === BlockId.WATER || IS_OCCLUDING[nId]) continue;
            const skyRaw = getSkyLocal(lx + face.nx, y, lz + face.nz) / 15;
            const sky = skyRaw > 0.2 ? skyRaw : 0.2;
            const blk = getBlkLocal(lx + face.nx, y, lz + face.nz) / 15;
            const c = face.corners;
            const yTop = 1 - topDrop;
            waterBuilder.addQuad(
              lx + c[0][0], y + c[0][1] * yTop, lz + c[0][2],
              lx + c[1][0], y + c[1][1] * yTop, lz + c[1][2],
              lx + c[2][0], y + c[2][1] * yTop, lz + c[2][2],
              lx + c[3][0], y + c[3][1] * yTop, lz + c[3][2],
              face.nx, face.ny, face.nz,
              u0, v0, u1, v1,
              1, 1, 1, 1,
              sky, sky, sky, sky,
              blk, blk, blk, blk,
              0, 0, 0, 0,
              0
            );
          }
          continue;
        }

        const isGlass = rCode === 2;
        const isLeaf = IS_LEAF[id] === 1;
        const computeAO = !isGlass;
        const builder = isGlass ? glassBuilder : solidBuilder;

        for (let f = 0; f < 6; f++) {
          const face = FACES[f];
          const nId = getBlockLocal(lx + face.nx, y + face.ny, lz + face.nz);

          if (isGlass) {
            if (nId === BlockId.GLASS || (nId !== 0 && IS_OCCLUDING[nId])) continue;
          } else if (isLeaf) {
            if (nId !== 0 && (IS_OCCLUDING[nId] || IS_LEAF[nId])) continue;
          } else {
            if (nId !== 0 && IS_OCCLUDING[nId]) continue;
          }

          const tileId = face.tileRole === 0 ? TILE_TOP[id] : face.tileRole === 1 ? TILE_BOTTOM[id] : TILE_SIDE[id];
          const uvBase = tileId * 4;
          const u0 = uvTable[uvBase];
          const v0 = uvTable[uvBase + 1];
          const u1 = uvTable[uvBase + 2];
          const v1 = uvTable[uvBase + 3];

          const c = face.corners;
          const shade = face.dirShade;

          sampleCorner(lx, y, lz, face.nx, face.ny, face.nz, c[0][0], c[0][1], c[0][2], computeAO);
          const ao0 = tmpAo * shade, sky0 = tmpSky, blk0 = tmpBlk;

          sampleCorner(lx, y, lz, face.nx, face.ny, face.nz, c[1][0], c[1][1], c[1][2], computeAO);
          const ao1 = tmpAo * shade, sky1 = tmpSky, blk1 = tmpBlk;

          sampleCorner(lx, y, lz, face.nx, face.ny, face.nz, c[2][0], c[2][1], c[2][2], computeAO);
          const ao2 = tmpAo * shade, sky2 = tmpSky, blk2 = tmpBlk;

          sampleCorner(lx, y, lz, face.nx, face.ny, face.nz, c[3][0], c[3][1], c[3][2], computeAO);
          const ao3 = tmpAo * shade, sky3 = tmpSky, blk3 = tmpBlk;

          const flip = ao0 + ao2 < ao1 + ao3;

          builder.addQuad(
            lx + c[0][0], y + c[0][1], lz + c[0][2],
            lx + c[1][0], y + c[1][1], lz + c[1][2],
            lx + c[2][0], y + c[2][1], lz + c[2][2],
            lx + c[3][0], y + c[3][1], lz + c[3][2],
            face.nx, face.ny, face.nz,
            u0, v0, u1, v1,
            ao0, ao1, ao2, ao3,
            sky0, sky1, sky2, sky3,
            blk0, blk1, blk2, blk3,
            wind, wind, wind, wind,
            emissive,
            0, 0, 0, 0,
            flip
          );
        }
      }
    }
  }

  return {
    solidGeometry: solidBuilder.build(),
    floraGeometry: floraBuilder.build(),
    glassGeometry: glassBuilder.build(),
    waterGeometry: waterBuilder.build(),
  };
}
