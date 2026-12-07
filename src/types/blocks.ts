export const BlockId = {
  AIR: 0,
  GRASS: 1,
  DIRT: 2,
  STONE: 3,
  COBBLESTONE: 4,
  STONE_BRICKS: 5,
  CHISELED_STONE: 6,
  SAND: 7,
  SANDSTONE: 8,
  OAK_LOG: 9,
  OAK_PLANKS: 10,
  BIRCH_LOG: 11,
  BIRCH_PLANKS: 12,
  OAK_LEAVES: 13,
  CHERRY_LOG: 14,
  CHERRY_LEAVES: 15,
  PINE_LEAVES: 16,
  SNOW_GRASS: 17,
  SNOW: 18,
  TERRACOTTA: 19,
  WHITE_PLASTER: 20,
  BASALT: 21,
  GLASS: 22,
  WATER: 23,
  LANTERN: 24,
  GLOW_CRYSTAL: 25,
  TALL_GRASS: 26,
  FLOWER_POPPY: 27,
  FLOWER_LAVENDER: 28,
  FLOWER_DAISY: 29,
} as const;

export type BlockIdType = (typeof BlockId)[keyof typeof BlockId];

export type BlockRenderType = 'solid' | 'cutout' | 'flora' | 'water' | 'glass';

export type BlockCategory = 'nature' | 'masonry' | 'timber' | 'botanical' | 'luminous';

export type SoundGroup = 'grass' | 'stone' | 'wood' | 'sand' | 'glass' | 'water' | 'foliage';

export type BiomeId = 'meadow' | 'sakura' | 'forest' | 'highlands' | 'lagoon' | 'peaks';

export type TimePreset = 'golden' | 'morning' | 'dusk' | 'night';

export type QualityPreset = 'fast' | 'balanced' | 'ultra';

export interface BlockDefinition {
  id: BlockIdType;
  key: string;
  nameKo: string;
  nameEn: string;
  category: BlockCategory;
  renderType: BlockRenderType;
  isSolid: boolean;
  isTransparent: boolean;
  isOccluding: boolean;
  isLeaf: boolean;
  tiles: {
    top: number;
    side: number;
    bottom: number;
  };
  windSway: number;
  lightEmission: number;
  emissiveStrength: number;
  soundGroup: SoundGroup;
  particleColor: string;
}

export interface GameSettings {
  qualityPreset: QualityPreset;
  resolutionScale: number;
  bloomEnabled: boolean;
  shadowsEnabled: boolean;
  renderDistance: number;
  fov: number;
  autoCycleTime: boolean;
  muted: boolean;
}
