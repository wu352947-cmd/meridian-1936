/**
 * Key-preserving reusable PixiJS DisplayObject pool for unit counters (Sandbox Batch S2).
 * Retains identical counter nodes by box.key across camera pans/jumps and snapshots so
 * unchanged cards skip overlay Graphics clear/redraw and Text canvas re-rasterization.
 */
import { Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';

export const COUNT_STYLE = new TextStyle({
  fontFamily: 'MeridianMono, "JetBrains Mono", monospace',
  fontSize: 11,
  fontWeight: '700',
  fill: '#1A1613',
});
export const L0_COUNT_STYLE = new TextStyle({
  fontFamily: 'MeridianMono, "JetBrains Mono", monospace',
  fontSize: 10.5,
  fontWeight: '700',
  fill: '#F5EDE0',
});
export const L0_POSTURE_STYLE = new TextStyle({
  fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif',
  fontSize: 8.5,
  fontWeight: '700',
  fill: '#FAF2DF',
});
export const CORNER_CODE_STYLE = new TextStyle({
  fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif',
  fontSize: 8.5,
  fontWeight: '700',
  fill: '#FAF3E4',
});
export const STACK_BADGE_STYLE = new TextStyle({
  fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif',
  fontSize: 9.5,
  fontWeight: '700',
  fill: '#FFF7E4',
});
export const ETA_TAG_STYLE = new TextStyle({
  fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif',
  fontSize: 9.5,
  fontWeight: '700',
  fill: '#FCE8B2',
});
export const ENCIRCLED_STYLE = new TextStyle({
  fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif',
  fontSize: 9,
  fontWeight: '700',
  fill: '#FFF7E6',
});

export type MainTextMode = 'count' | 'l0' | 'stack';

export interface PooledCounterNode {
  root: Container;
  baseSprite: Sprite;
  fallbackG: Graphics;
  overlayG: Graphics;
  mainTxt: Text;
  cornerTxt: Text | null;
  postureTxt: Text | null;
  encTxt: Text | null;
  groupTxt: Text | null;
  etaTxt: Text | null;
  lastMainText: string;
  lastMainMode: MainTextMode;
  lastCornerText: string;
  lastPostureText: string;
  lastGroupText: string;
  lastEtaText: string;
  lastVisualSig: string;
}

function makeText(style: TextStyle, initial = ''): Text {
  const t = new Text({ text: initial, style });
  t.resolution = 2;
  t.anchor.set(0.5, 0.5);
  t.visible = false;
  return t;
}

export class CounterNodePool {
  private readonly parent: Container;
  private activeByKey = new Map<string, PooledCounterNode>();
  private nextActiveByKey = new Map<string, PooledCounterNode>();
  private readonly freeList: PooledCounterNode[] = [];
  private allocated = 0;

  constructor(parent: Container) {
    this.parent = parent;
  }

  beginFrame(): void {
    this.nextActiveByKey.clear();
  }

  acquireByKey(key: string): PooledCounterNode {
    const existing = this.activeByKey.get(key);
    if (existing) {
      this.activeByKey.delete(key);
      this.nextActiveByKey.set(key, existing);
      existing.root.visible = true;
      return existing;
    }
    let node = this.freeList.pop();
    if (!node) {
      const root = new Container();
      const baseSprite = new Sprite();
      baseSprite.anchor.set(0.5, 0.5);
      baseSprite.visible = false;
      const fallbackG = new Graphics();
      fallbackG.visible = false;
      const overlayG = new Graphics();
      const mainTxt = makeText(COUNT_STYLE);
      root.addChild(baseSprite, fallbackG, overlayG, mainTxt);
      this.parent.addChild(root);
      node = {
        root, baseSprite, fallbackG, overlayG, mainTxt,
        cornerTxt: null, postureTxt: null, encTxt: null, groupTxt: null, etaTxt: null,
        lastMainText: '', lastMainMode: 'count',
        lastCornerText: '', lastPostureText: '', lastGroupText: '', lastEtaText: '',
        lastVisualSig: '',
      };
      this.allocated += 1;
    } else {
      node.lastVisualSig = '';
    }
    node.root.visible = true;
    this.nextActiveByKey.set(key, node);
    return node;
  }

  endFrame(): void {
    for (const unused of this.activeByKey.values()) {
      unused.root.visible = false;
      this.freeList.push(unused);
    }
    this.activeByKey.clear();
    const tmp = this.activeByKey;
    this.activeByKey = this.nextActiveByKey;
    this.nextActiveByKey = tmp;
  }

  releaseAll(): void {
    for (const n of this.activeByKey.values()) {
      n.root.visible = false;
      this.freeList.push(n);
    }
    this.activeByKey.clear();
  }

  getAllocatedCount(): number {
    return this.allocated;
  }
}

export function setPooledMainText(
  node: PooledCounterNode,
  text: string,
  mode: MainTextMode,
  x: number,
  y: number,
): void {
  if (node.lastMainMode !== mode) {
    node.lastMainMode = mode;
    node.mainTxt.style = mode === 'l0' ? L0_COUNT_STYLE : mode === 'stack' ? STACK_BADGE_STYLE : COUNT_STYLE;
  }
  if (node.lastMainText !== text) {
    node.lastMainText = text;
    node.mainTxt.text = text;
  }
  node.mainTxt.position.set(x, y);
  node.mainTxt.visible = true;
}

export function ensureOptionalText(
  node: PooledCounterNode,
  slot: 'cornerTxt' | 'postureTxt' | 'encTxt' | 'groupTxt' | 'etaTxt',
  style: TextStyle,
  initial = '',
): Text {
  let t = node[slot];
  if (!t) {
    t = makeText(style, initial);
    node[slot] = t;
    node.root.addChild(t);
  }
  return t;
}
