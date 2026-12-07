import * as THREE from 'three';
import { TileIndex } from '../blocks/BlockRegistry';

const TILE_PX = 16;
const GRID_SIZE = 8;
const CELL_PX = 64;
const INNER_PX = 32;
const PAD_PX = (CELL_PX - INNER_PX) / 2; // 16px border extrusion
const ATLAS_PX = GRID_SIZE * CELL_PX; // 512x512

export interface TileUV {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

function hash2D(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const v = parseInt(clean, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function adjustColor(hex: string, delta: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgb(${clampByte(r + delta)}, ${clampByte(g + delta)}, ${clampByte(b + delta)})`;
}

function blendColors(hexA: string, hexB: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  return `rgb(${clampByte(r1 + (r2 - r1) * t)}, ${clampByte(g1 + (g2 - g1) * t)}, ${clampByte(b1 + (b2 - b1) * t)})`;
}

type PixelPainter = (x: number, y: number) => string | null;

function makeTileCanvas(painter: PixelPainter): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TILE_PX;
  canvas.height = TILE_PX;
  const ctx = canvas.getContext('2d')!;
  for (let y = 0; y < TILE_PX; y++) {
    for (let x = 0; x < TILE_PX; x++) {
      const color = painter(x, y);
      if (color) {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return canvas;
}

export class TextureAtlas {
  public readonly texture: THREE.CanvasTexture;
  public readonly tileCanvases: HTMLCanvasElement[] = [];
  public readonly uvTable = new Float32Array(64 * 4);

  constructor() {
    this.buildTiles();
    for (let i = 0; i < 64; i++) {
      const col = i % GRID_SIZE;
      const row = Math.floor(i / GRID_SIZE);
      const cellX = col * CELL_PX;
      const cellY = row * CELL_PX;
      const inset = 0.25;
      const base = i * 4;
      this.uvTable[base] = (cellX + PAD_PX + inset) / ATLAS_PX;
      this.uvTable[base + 1] = 1 - (cellY + PAD_PX + INNER_PX - inset) / ATLAS_PX;
      this.uvTable[base + 2] = (cellX + PAD_PX + INNER_PX - inset) / ATLAS_PX;
      this.uvTable[base + 3] = 1 - (cellY + PAD_PX + inset) / ATLAS_PX;
    }

    const atlasCanvas = document.createElement('canvas');
    atlasCanvas.width = ATLAS_PX;
    atlasCanvas.height = ATLAS_PX;
    const ctx = atlasCanvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, ATLAS_PX, ATLAS_PX);

    for (let i = 0; i < this.tileCanvases.length; i++) {
      const tile = this.tileCanvases[i];
      if (!tile) continue;
      const col = i % GRID_SIZE;
      const row = Math.floor(i / GRID_SIZE);
      const cellX = col * CELL_PX;
      const cellY = row * CELL_PX;

      // Center crisp 32x32 tile
      ctx.drawImage(tile, 0, 0, TILE_PX, TILE_PX, cellX + PAD_PX, cellY + PAD_PX, INNER_PX, INNER_PX);

      // Extrude 1px outer borders across the 16px margin to eliminate mipmap seam bleeding
      // Top & bottom edges
      ctx.drawImage(tile, 0, 0, TILE_PX, 1, cellX + PAD_PX, cellY, INNER_PX, PAD_PX);
      ctx.drawImage(tile, 0, TILE_PX - 1, TILE_PX, 1, cellX + PAD_PX, cellY + PAD_PX + INNER_PX, INNER_PX, PAD_PX);
      // Left & right edges
      ctx.drawImage(tile, 0, 0, 1, TILE_PX, cellX, cellY + PAD_PX, PAD_PX, INNER_PX);
      ctx.drawImage(tile, TILE_PX - 1, 0, 1, TILE_PX, cellX + PAD_PX + INNER_PX, cellY + PAD_PX, PAD_PX, INNER_PX);
      // 4 corners
      ctx.drawImage(tile, 0, 0, 1, 1, cellX, cellY, PAD_PX, PAD_PX);
      ctx.drawImage(tile, TILE_PX - 1, 0, 1, 1, cellX + PAD_PX + INNER_PX, cellY, PAD_PX, PAD_PX);
      ctx.drawImage(tile, 0, TILE_PX - 1, 1, 1, cellX, cellY + PAD_PX + INNER_PX, PAD_PX, PAD_PX);
      ctx.drawImage(tile, TILE_PX - 1, TILE_PX - 1, 1, 1, cellX + PAD_PX + INNER_PX, cellY + PAD_PX + INNER_PX, PAD_PX, PAD_PX);
    }

    const texture = new THREE.CanvasTexture(atlasCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 8;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.needsUpdate = true;

    this.texture = texture;
  }

  public getTileUV(tileIndex: number): TileUV {
    const col = tileIndex % GRID_SIZE;
    const row = Math.floor(tileIndex / GRID_SIZE);
    const cellX = col * CELL_PX;
    const cellY = row * CELL_PX;
    const inset = 0.25; // sub-pixel inset inside the extruded 32x32 center

    const u0 = (cellX + PAD_PX + inset) / ATLAS_PX;
    const u1 = (cellX + PAD_PX + INNER_PX - inset) / ATLAS_PX;
    // CanvasTexture uses flipY = true by default, so top of canvas (smaller Y) = larger V
    const v1 = 1 - (cellY + PAD_PX + inset) / ATLAS_PX;
    const v0 = 1 - (cellY + PAD_PX + INNER_PX - inset) / ATLAS_PX;
    return { u0, v0, u1, v1 };
  }

  private buildTiles(): void {
    const set = (idx: number, fn: PixelPainter) => {
      this.tileCanvases[idx] = makeTileCanvas(fn);
    };

    const dirtPixel = (x: number, y: number): string => {
      const r = hash2D(x, y, 2);
      const pebble = hash2D(x >> 1, y >> 1, 3);
      let base = '#7c573c';
      if (r > 0.82) base = '#8c6548';
      else if (r < 0.16) base = '#63432d';
      else if (pebble > 0.88 && r > 0.4) base = '#98806c';
      return adjustColor(base, (r - 0.5) * 14);
    };

    // 0: Grass top
    set(TileIndex.GRASS_TOP, (x, y) => {
      const r = hash2D(x, y, 10);
      const blade = hash2D(x, y >> 1, 11);
      let c = '#67a64d';
      if (r > 0.78) c = '#79ba5b';
      else if (r < 0.2) c = '#548e3d';
      if (blade > 0.86) c = '#87c667';
      return adjustColor(c, (r - 0.5) * 10);
    });

    // 1: Grass side
    set(TileIndex.GRASS_SIDE, (x, y) => {
      const overhang = 3 + Math.floor(hash2D(x, 0, 12) * 3);
      if (y < overhang) {
        const r = hash2D(x, y, 13);
        const edge = y === overhang - 1 ? -14 : 6;
        return adjustColor(r > 0.5 ? '#6ba950' : '#5b9743', edge + (r - 0.5) * 10);
      }
      if (y === overhang) return adjustColor(dirtPixel(x, y), -16);
      return dirtPixel(x, y);
    });

    // 2: Dirt
    set(TileIndex.DIRT, dirtPixel);

    // 3: Stone
    set(TileIndex.STONE, (x, y) => {
      const r = hash2D(x, y, 20);
      const vein = hash2D(x >> 1, y >> 1, 21);
      let c = '#8f949c';
      if (vein > 0.72) c = '#9ea4ad';
      else if (vein < 0.22) c = '#7d828b';
      return adjustColor(c, (r - 0.5) * 12);
    });

    // 4: Cobblestone
    set(TileIndex.COBBLESTONE, (x, y) => {
      const cellX = Math.floor(x / 4);
      const cellY = Math.floor(y / 4);
      const localX = x % 4;
      const localY = y % 4;
      const jitter = Math.floor(hash2D(cellX, cellY, 31) * 2);
      const isMortar = localY === 0 || (localX === (cellY % 2 === 0 ? 0 : 2) && localY !== 2);
      if (isMortar) return '#6d727a';
      const tone = hash2D(cellX + jitter, cellY, 32);
      let c = tone > 0.6 ? '#9da3ac' : tone < 0.3 ? '#81868f' : '#8f959e';
      if (localY === 1) c = adjustColor(c, 8);
      if (localY === 3) c = adjustColor(c, -6);
      return adjustColor(c, (hash2D(x, y, 33) - 0.5) * 6);
    });

    // 5: Stone Bricks
    set(TileIndex.STONE_BRICKS, (x, y) => {
      const row = Math.floor(y / 4);
      const offsetX = (x + (row % 2 === 1 ? 4 : 0)) % 16;
      const lx = offsetX % 8;
      const ly = y % 4;
      if (ly === 0 || lx === 0) return '#666b73';
      const r = hash2D(x, y, 40);
      const brickTint = (hash2D(Math.floor(offsetX / 8), row, 41) - 0.5) * 14;
      let delta = brickTint + (r - 0.5) * 8;
      if (ly === 1 || lx === 1) delta += 12;
      if (ly === 3 || lx === 7) delta -= 10;
      return adjustColor('#979ca5', delta);
    });

    // 6: Chiseled Stone
    set(TileIndex.CHISELED_STONE, (x, y) => {
      const border = x === 0 || x === 15 || y === 0 || y === 15;
      const inner = (x === 3 || x === 12) && y >= 3 && y <= 12 || (y === 3 || y === 12) && x >= 3 && x <= 12;
      const center = x >= 6 && x <= 9 && y >= 6 && y <= 9;
      if (border) return '#6c727b';
      if (inner) return '#787e88';
      if (center) return (x === 7 || x === 8) && (y === 7 || y === 8) ? '#c0c5ce' : '#828892';
      return adjustColor('#a1a7b0', (hash2D(x, y, 45) - 0.5) * 8);
    });

    // 7: Sand
    set(TileIndex.SAND, (x, y) => {
      const r = hash2D(x, y, 50);
      const ripple = Math.sin((x + y * 0.6) * 0.7) * 5;
      return adjustColor('#e6d5a7', ripple + (r - 0.5) * 10);
    });

    // 8: Sandstone top
    set(TileIndex.SANDSTONE_TOP, (x, y) => {
      const r = hash2D(x, y, 52);
      const edge = x === 0 || x === 15 || y === 0 || y === 15 ? -10 : 4;
      return adjustColor('#dfd0a5', edge + (r - 0.5) * 10);
    });

    // 9: Sandstone side
    set(TileIndex.SANDSTONE_SIDE, (x, y) => {
      const r = hash2D(x, y, 54);
      const band = y < 3 ? 10 : y === 4 || y === 10 ? -14 : (y % 5 === 0 ? -6 : 2);
      return adjustColor('#d9c596', band + (r - 0.5) * 10);
    });

    // 10: Oak Log top
    set(TileIndex.OAK_LOG_TOP, (x, y) => {
      const dx = x - 7.5;
      const dy = y - 7.5;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 6.8) return adjustColor('#694b31', (hash2D(x, y, 60) - 0.5) * 10);
      const ring = Math.floor(d * 1.4) % 2 === 0 ? 10 : -8;
      return adjustColor('#b88b5b', ring + (hash2D(x, y, 61) - 0.5) * 8);
    });

    // 11: Oak Log side
    set(TileIndex.OAK_LOG_SIDE, (x, y) => {
      const streak = hash2D(x, y >> 1, 62);
      const r = hash2D(x, y, 63);
      let c = '#6e5035';
      if (streak > 0.7) c = '#7f5e40';
      else if (streak < 0.25) c = '#573d27';
      return adjustColor(c, (r - 0.5) * 10);
    });

    // 12: Oak Planks
    set(TileIndex.OAK_PLANKS, (x, y) => {
      const plankRow = Math.floor(y / 4);
      const ly = y % 4;
      const seamX = (plankRow % 2 === 0 ? 0 : 8);
      if (ly === 0 || x === seamX) return '#855d35';
      const tone = (hash2D(plankRow, 0, 70) - 0.5) * 14;
      const grain = Math.sin(x * 0.7 + plankRow * 2) * 4 + (hash2D(x, y, 71) - 0.5) * 8;
      const hl = ly === 1 ? 8 : ly === 3 ? -6 : 0;
      return adjustColor('#b88855', tone + grain + hl);
    });

    // 13: Birch Log top
    set(TileIndex.BIRCH_LOG_TOP, (x, y) => {
      const dx = x - 7.5;
      const dy = y - 7.5;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 6.8) return '#dedad0';
      const ring = Math.floor(d * 1.4) % 2 === 0 ? 8 : -8;
      return adjustColor('#d6c297', ring + (hash2D(x, y, 74) - 0.5) * 6);
    });

    // 14: Birch Log side
    set(TileIndex.BIRCH_LOG_SIDE, (x, y) => {
      const r = hash2D(x, y, 75);
      const knot = hash2D(x >> 1, y, 76);
      if ((y % 5 === 1 || y % 7 === 3) && knot > 0.74) return '#42403c';
      if (y % 4 === 2 && r > 0.8) return '#9c988e';
      return adjustColor('#e3dfd5', (r - 0.5) * 10);
    });

    // 15: Birch Planks
    set(TileIndex.BIRCH_PLANKS, (x, y) => {
      const plankRow = Math.floor(y / 4);
      const ly = y % 4;
      const seamX = plankRow % 2 === 0 ? 0 : 8;
      if (ly === 0 || x === seamX) return '#ae9a72';
      const tone = (hash2D(plankRow, 1, 78) - 0.5) * 10;
      const hl = ly === 1 ? 8 : ly === 3 ? -5 : 0;
      return adjustColor('#decba2', tone + hl + (hash2D(x, y, 79) - 0.5) * 6);
    });

    // 16: Oak Leaves (opaque canopy with rich deep foliage shadows)
    set(TileIndex.OAK_LEAVES, (x, y) => {
      const r = hash2D(x, y, 80);
      if (r < 0.16) return '#1f4821';
      const cluster = hash2D(x >> 1, y >> 1, 81);
      let c = '#4c8e43';
      if (cluster > 0.65) c = '#63a853';
      else if (cluster < 0.28) c = '#346930';
      return adjustColor(c, (r - 0.5) * 14);
    });

    // 17: Cherry Log top
    set(TileIndex.CHERRY_LOG_TOP, (x, y) => {
      const dx = x - 7.5;
      const dy = y - 7.5;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 6.8) return '#4d323b';
      const ring = Math.floor(d * 1.4) % 2 === 0 ? 8 : -8;
      return adjustColor('#d49fa6', ring + (hash2D(x, y, 83) - 0.5) * 8);
    });

    // 18: Cherry Log side
    set(TileIndex.CHERRY_LOG_SIDE, (x, y) => {
      const streak = hash2D(x, y >> 1, 84);
      if (y % 6 === 2 && hash2D(x >> 1, y, 85) > 0.78) return '#9c6e79';
      let c = '#573a43';
      if (streak > 0.72) c = '#694752';
      else if (streak < 0.24) c = '#442b33';
      return adjustColor(c, (hash2D(x, y, 86) - 0.5) * 8);
    });

    // 19: Cherry Leaves (opaque sakura canopy with deep rose shadow pockets)
    set(TileIndex.CHERRY_LEAVES, (x, y) => {
      const r = hash2D(x, y, 90);
      if (r < 0.14) return '#b04c7a';
      const cluster = hash2D(x >> 1, y >> 1, 91);
      let c = '#f4a4c4';
      if (cluster > 0.72) c = '#ffd0e3';
      else if (cluster < 0.28) c = '#de7aa3';
      if (r > 0.9) c = '#fff0f7';
      return adjustColor(c, (r - 0.5) * 10);
    });

    // 20: Pine Leaves (opaque canopy with deep forest needle shadows)
    set(TileIndex.PINE_LEAVES, (x, y) => {
      const r = hash2D(x, y, 94);
      if (r < 0.14) return '#133422';
      const cluster = hash2D(x >> 1, y >> 1, 95);
      let c = '#2e6448';
      if (cluster > 0.68) c = '#427f5c';
      else if (cluster < 0.25) c = '#204a34';
      return adjustColor(c, (r - 0.5) * 12);
    });

    // 21: Snow top
    set(TileIndex.SNOW_TOP, (x, y) => {
      const r = hash2D(x, y, 100);
      return blendColors('#e6f0fa', '#ffffff', 0.4 + r * 0.55);
    });

    // 22: Snow Grass side
    set(TileIndex.SNOW_GRASS_SIDE, (x, y) => {
      const overhang = 3 + Math.floor(hash2D(x, 0, 102) * 3);
      if (y < overhang) {
        return blendColors('#dceaf7', '#ffffff', 0.5 + hash2D(x, y, 103) * 0.45);
      }
      if (y === overhang) return adjustColor(dirtPixel(x, y), -14);
      return dirtPixel(x, y);
    });

    // 23: Terracotta
    set(TileIndex.TERRACOTTA, (x, y) => {
      const r = hash2D(x, y, 110);
      const streak = Math.sin((x * 0.35 + y * 0.8)) * 5;
      return adjustColor('#bf6e53', streak + (r - 0.5) * 10);
    });

    // 24: White Plaster
    set(TileIndex.WHITE_PLASTER, (x, y) => {
      const r = hash2D(x, y, 115);
      const edge = x === 0 || x === 15 || y === 0 || y === 15 ? -6 : 4;
      return adjustColor('#ede8dd', edge + (r - 0.5) * 8);
    });

    // 25: Basalt
    set(TileIndex.BASALT, (x, y) => {
      const colTone = hash2D(x >> 1, 0, 120) * 14 - 7;
      const r = hash2D(x, y, 121);
      return adjustColor('#424751', colTone + (r - 0.5) * 10);
    });

    // 26: Architectural Glass
    set(TileIndex.GLASS, (x, y) => {
      const border = x === 0 || x === 15 || y === 0 || y === 15;
      if (border) return '#c8e9f5';
      const innerBorder = x === 1 || x === 14 || y === 1 || y === 14;
      if (innerBorder) return '#9cd4eb';
      const glint1 = (x + y === 6 || x + y === 7) && x >= 2 && x <= 6;
      const glint2 = (x + y === 16) && x >= 9 && x <= 12;
      if (glint1 || glint2) return '#f2fbff';
      return '#6ab7d9';
    });

    // 27: Water
    set(TileIndex.WATER, (x, y) => {
      const wave = Math.sin(x * 0.7 + y * 0.5) * 12;
      return adjustColor('#3da9c9', wave);
    });

    // 28: Lantern top/bottom
    set(TileIndex.LANTERN_TOP, (x, y) => {
      const border = x <= 1 || x >= 14 || y <= 1 || y >= 14;
      if (border) return '#3b3e48';
      const ring = x === 4 || x === 11 || y === 4 || y === 11;
      if (ring) return '#595d6b';
      return '#ffb74d';
    });

    // 29: Lantern side
    set(TileIndex.LANTERN_SIDE, (x, y) => {
      const frame = x <= 1 || x >= 14 || y <= 1 || y >= 14;
      const bar = x === 5 || x === 10 || y === 7;
      if (frame) return '#323640';
      if (bar && x >= 2 && x <= 13 && y >= 2 && y <= 13) return '#484d59';
      const dx = (x - 7.5) / 5.5;
      const dy = (y - 7.5) / 5.5;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 0.45) return '#fff2bf';
      if (dist < 0.8) return '#ffc966';
      return '#f08c2b';
    });

    // 30: Aether Glow Crystal
    set(TileIndex.GLOW_CRYSTAL, (x, y) => {
      const dx = Math.abs(x - 7.5);
      const dy = Math.abs(y - 7.5);
      const manhattan = dx + dy;
      const r = hash2D(x, y, 130);
      if (manhattan < 4) return '#dcfff9';
      if (manhattan < 7) return '#7bf3e6';
      if (x === 0 || x === 15 || y === 0 || y === 15) return '#278f94';
      return adjustColor('#3ac9c7', (r - 0.5) * 18);
    });

    // 31: Tall Grass (flora cutout)
    set(TileIndex.TALL_GRASS, (x, y) => {
      if (y < 3) return null;
      const blades = [2, 4, 7, 9, 12, 14];
      for (let i = 0; i < blades.length; i++) {
        const bx = blades[i];
        const lean = y < 8 ? (i % 2 === 0 ? -1 : 1) : 0;
        const topY = 3 + (i % 3) * 2;
        if (y >= topY && x === bx + lean) {
          if (y === topY) return '#9fd86f';
          if (y < 9) return '#76b94c';
          return '#4d8734';
        }
      }
      return null;
    });

    // 32: Poppy (flora cutout)
    set(TileIndex.FLOWER_POPPY, (x, y) => {
      // Petals
      if (y >= 4 && y <= 8 && x >= 5 && x <= 10) {
        const dx = x - 7.5;
        const dy = y - 6;
        if (dx * dx + dy * dy <= 7) {
          if (x >= 7 && x <= 8 && y >= 5 && y <= 6) return '#2f2024';
          return (x + y) % 2 === 0 ? '#ef5047' : '#d73731';
        }
      }
      // Stem & leaves
      if ((x === 7 || x === 8) && y >= 9 && y <= 15) return '#4b8a36';
      if ((x === 5 || x === 6) && (y === 12 || y === 13)) return '#66a847';
      if ((x === 9 || x === 10) && (y === 11 || y === 12)) return '#66a847';
      return null;
    });

    // 33: Lavender (flora cutout)
    set(TileIndex.FLOWER_LAVENDER, (x, y) => {
      if (y >= 2 && y <= 10) {
        const cluster =
          (x >= 6 && x <= 9 && y >= 3 && y <= 9) ||
          (x >= 4 && x <= 5 && y >= 5 && y <= 8) ||
          (x >= 10 && x <= 11 && y >= 4 && y <= 8);
        if (cluster && hash2D(x, y, 140) > 0.22) {
          return y < 6 ? '#c5a5ff' : '#966ce0';
        }
      }
      if ((x === 7 || x === 8) && y >= 9 && y <= 15) return '#518c47';
      if ((x === 5 || x === 10) && y >= 11 && y <= 14) return '#67a459';
      return null;
    });

    // 34: Daisy (flora cutout)
    set(TileIndex.FLOWER_DAISY, (x, y) => {
      const dx = x - 7.5;
      const dy = y - 6.5;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d <= 1.6) return '#ffd24c';
      if (d <= 3.7 && (Math.abs(dx) > 1.2 || Math.abs(dy) > 1.2)) return '#fbfaf5';
      if ((x === 7 || x === 8) && y >= 9 && y <= 15) return '#4b8d38';
      if ((x === 5 || x === 6) && y === 12) return '#68ac4a';
      if ((x === 9 || x === 10) && y === 11) return '#68ac4a';
      return null;
    });
  }
}
