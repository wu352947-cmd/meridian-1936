/**
 * Reusable PixiJS DisplayObject pool for unit counters (Sandbox Batch S2).
 * Eliminates per-frame/per-snapshot Container/Graphics/Text destroy & recreate churn,
 * and caches text strings to avoid unnecessary canvas text re-rasterization.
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
  cornerTxt: Text;
  postureTxt: Text;
  encTxt: Text;
  groupTxt: Text;
  etaTxt: Text;
  lastMainText: string;
  lastMainMode: MainTextMode;
  lastCornerText: string;
  lastPostureText: string;
  lastGroupText: string;
  lastEtaText: string;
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
  private readonly nodes: PooledCounterNode[] = [];
  private activeCount = 0;

  constructor(parent: Container) {
    this.parent = parent;
  }

  acquire(index: number): PooledCounterNode {
    let node = this.nodes[index];
    if (!node) {
      const root = new Container();
      const baseSprite = new Sprite();
      baseSprite.anchor.set(0.5, 0.5);
      baseSprite.visible = false;
      const fallbackG = new Graphics();
      fallbackG.visible = false;
      const overlayG = new Graphics();

      const mainTxt = makeText(COUNT_STYLE);
      const cornerTxt = makeText(CORNER_CODE_STYLE);
      const postureTxt = makeText(L0_POSTURE_STYLE);
      const encTxt = makeText(ENCIRCLED_STYLE, '围');
      const groupTxt = makeText(ETA_TAG_STYLE);
      const etaTxt = makeText(ETA_TAG_STYLE);

      root.addChild(baseSprite, fallbackG, overlayG, mainTxt, cornerTxt, postureTxt, encTxt, groupTxt, etaTxt);
      this.parent.addChild(root);

      node = {
        root, baseSprite, fallbackG, overlayG,
        mainTxt, cornerTxt, postureTxt, encTxt, groupTxt, etaTxt,
        lastMainText: '', lastMainMode: 'count',
        lastCornerText: '', lastPostureText: '', lastGroupText: '', lastEtaText: '',
      };
      this.nodes[index] = node;
    }
    node.root.visible = true;
    return node;
  }

  commitActiveCount(count: number): void {
    for (let i = count; i < this.activeCount; i++) {
      const n = this.nodes[i];
      if (n) n.root.visible = false;
    }
    this.activeCount = count;
  }

  getAllocatedCount(): number {
    return this.nodes.length;
  }

  getActiveCount(): number {
    return this.activeCount;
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
