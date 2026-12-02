/**
 * PixiJS RenderTexture cache for static cardstock counter bases & L0 ArmyGroup/Army plaques
 * (Sandbox Batch S2). Keyed by owner × leadType × relation × selected × kind × color × stack/rim,
 * reusing GPU textures across frames and snapshots instead of re-tessellating Graphics.
 */
import { Graphics, Rectangle, type Renderer, type Texture } from 'pixi.js';
import type { BrigadeType } from '../sim/data/brigadeTemplates';
import {
  COUNTER_H,
  COUNTER_W,
  drawCardstockBase,
  type CounterRelation,
} from './counterArt';
import {
  drawDivisionGroupRim,
  drawLod0BadgeBase,
  drawStackDeckBacking,
} from './counterArtLod';

const CARD_FRAME = new Rectangle(-30, -20, 60, 40);
const L0_FRAME = new Rectangle(-48, -20, 96, 40);
const MAX_CACHE_ENTRIES = 256;

export interface CardTextureKeySpec {
  owner: string;
  leadType: BrigadeType;
  relation: CounterRelation;
  selected: boolean;
  inCombat: boolean;
  armyColor: string;
  stackLayers: number;
  divRimColor?: number;
}

export interface Lod0TextureKeySpec {
  owner: string;
  armyColor: string;
  isArmyGroup: boolean;
  relation: CounterRelation;
  selected: boolean;
  inCombat: boolean;
}

export interface TextureCacheStats {
  size: number;
  hits: number;
  misses: number;
}

export class CounterTextureCache {
  private readonly cache = new Map<string, Texture>();
  private readonly scratchG = new Graphics();
  private renderer: Renderer | null = null;
  private hits = 0;
  private misses = 0;

  constructor(renderer?: Renderer | null) {
    this.renderer = renderer ?? null;
  }

  setRenderer(renderer: Renderer | null): void {
    if (this.renderer === renderer) return;
    this.clear();
    this.renderer = renderer;
  }

  getCardBaseTexture(spec: CardTextureKeySpec): Texture | null {
    if (!this.renderer) return null;
    const stackL = spec.stackLayers > 0 ? Math.min(2, spec.stackLayers) : 0;
    const key = `C|${spec.owner}|${spec.leadType}|${spec.relation}|${spec.selected ? 1 : 0}|${spec.inCombat ? 1 : 0}|${spec.armyColor}|${stackL}|${spec.divRimColor ?? ''}`;
    const cached = this.cache.get(key);
    if (cached) {
      this.hits += 1;
      return cached;
    }
    this.misses += 1;
    this.evictIfFull();

    this.scratchG.clear();
    if (stackL > 0) {
      drawStackDeckBacking(this.scratchG, COUNTER_W, COUNTER_H, stackL + 1);
    }
    drawCardstockBase(this.scratchG, {
      owner: spec.owner,
      leadType: spec.leadType,
      relation: spec.relation,
      selected: spec.selected,
      inCombat: spec.inCombat,
      armyColor: spec.armyColor,
    });
    if (spec.divRimColor !== undefined && !spec.selected) {
      drawDivisionGroupRim(this.scratchG, COUNTER_W, COUNTER_H, spec.divRimColor);
    }
    const tex = this.renderer.generateTexture({
      target: this.scratchG,
      frame: CARD_FRAME,
      resolution: 2,
      antialias: true,
    });
    this.cache.set(key, tex);
    return tex;
  }

  getLod0BaseTexture(spec: Lod0TextureKeySpec): Texture | null {
    if (!this.renderer) return null;
    const key = `L0|${spec.owner}|${spec.isArmyGroup ? 1 : 0}|${spec.relation}|${spec.selected ? 1 : 0}|${spec.inCombat ? 1 : 0}|${spec.armyColor}`;
    const cached = this.cache.get(key);
    if (cached) {
      this.hits += 1;
      return cached;
    }
    this.misses += 1;
    this.evictIfFull();

    this.scratchG.clear();
    drawLod0BadgeBase(this.scratchG, spec);
    const tex = this.renderer.generateTexture({
      target: this.scratchG,
      frame: L0_FRAME,
      resolution: 2,
      antialias: true,
    });
    this.cache.set(key, tex);
    return tex;
  }

  getStats(): TextureCacheStats {
    return { size: this.cache.size, hits: this.hits, misses: this.misses };
  }

  clear(): void {
    for (const tex of this.cache.values()) tex.destroy(true);
    this.cache.clear();
  }

  private evictIfFull(): void {
    if (this.cache.size < MAX_CACHE_ENTRIES) return;
    const oldestKey = this.cache.keys().next().value;
    if (oldestKey !== undefined) {
      this.cache.get(oldestKey)?.destroy(true);
      this.cache.delete(oldestKey);
    }
  }
}
