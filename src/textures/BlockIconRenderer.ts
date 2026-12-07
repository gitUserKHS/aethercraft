import { getBlockDef } from '../blocks/BlockRegistry';
import { BlockIdType } from '../types/blocks';
import { TextureAtlas } from './TextureAtlas';

export class BlockIconRenderer {
  private readonly cache = new Map<BlockIdType, string>();

  constructor(private readonly atlas: TextureAtlas) {}

  public getIconDataUrl(blockId: BlockIdType): string {
    const cached = this.cache.get(blockId);
    if (cached) return cached;

    const def = getBlockDef(blockId);
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;

    if (def.renderType === 'flora') {
      const tile = this.atlas.tileCanvases[def.tiles.side];
      if (tile) {
        ctx.drawImage(tile, 0, 0, 16, 16, 10, 8, 44, 48);
      }
      const url = canvas.toDataURL();
      this.cache.set(blockId, url);
      return url;
    }

    const topTile = this.atlas.tileCanvases[def.tiles.top];
    const sideTile = this.atlas.tileCanvases[def.tiles.side];

    // Isometric cube geometry centered inside 64x64
    const cx = 32;
    const topY = 10;
    const w = 22;
    const h = 11;
    const depth = 25;

    if (def.renderType === 'glass') {
      ctx.globalAlpha = 0.85;
    }

    // Top face: (cx, topY) -> (cx+w, topY+h) -> (cx, topY+2h) -> (cx-w, topY+h)
    if (topTile) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, topY);
      ctx.lineTo(cx + w, topY + h);
      ctx.lineTo(cx, topY + h * 2);
      ctx.lineTo(cx - w, topY + h);
      ctx.closePath();
      ctx.clip();
      ctx.setTransform(w / 16, h / 16, -w / 16, h / 16, cx, topY);
      ctx.drawImage(topTile, 0, 0);
      ctx.restore();
    }

    // Left face (sunlit): (cx-w, topY+h) -> (cx, topY+2h) -> (cx, topY+2h+depth) -> (cx-w, topY+h+depth)
    if (sideTile) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - w, topY + h);
      ctx.lineTo(cx, topY + h * 2);
      ctx.lineTo(cx, topY + h * 2 + depth);
      ctx.lineTo(cx - w, topY + h + depth);
      ctx.closePath();
      ctx.clip();
      ctx.setTransform(w / 16, h / 16, 0, depth / 16, cx - w, topY + h);
      ctx.drawImage(sideTile, 0, 0);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
      ctx.fillRect(0, 0, 16, 16);
      ctx.restore();

      // Right face (shaded): (cx, topY+2h) -> (cx+w, topY+h) -> (cx+w, topY+h+depth) -> (cx, topY+2h+depth)
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, topY + h * 2);
      ctx.lineTo(cx + w, topY + h);
      ctx.lineTo(cx + w, topY + h + depth);
      ctx.lineTo(cx, topY + h * 2 + depth);
      ctx.closePath();
      ctx.clip();
      ctx.setTransform(w / 16, -h / 16, 0, depth / 16, cx, topY + h * 2);
      ctx.drawImage(sideTile, 0, 0);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
      ctx.fillRect(0, 0, 16, 16);
      ctx.restore();
    }

    ctx.globalAlpha = 1;

    // Subtle crisp edge highlight on top ridge for tactile luxury feel
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - w + 0.5, topY + h);
    ctx.lineTo(cx, topY + h * 2);
    ctx.lineTo(cx + w - 0.5, topY + h);
    ctx.stroke();

    const url = canvas.toDataURL();
    this.cache.set(blockId, url);
    return url;
  }
}
