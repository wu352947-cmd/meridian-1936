import {
  Application,
  BufferImageSource,
  Container,
  Graphics,
  ImageSource,
  Mesh,
  MeshGeometry,
  Shader,
} from 'pixi.js';
import type { EuropeMapMeta, MapMode, ProvinceRecord } from '../types/map';
import type { LoadedMapBundle } from './loadMapData';
import { BorderMeshBuilder } from './BorderMeshBuilder';
import { CombatBubbleLayer } from './CombatBubbleLayer';
import { CurvedLabelLayer } from './CurvedLabelLayer';
import { FrontlineArrowLayer } from './FrontlineArrowLayer';
import { IndustryOverlayLayer } from './IndustryOverlayLayer';
import { PocketLayer } from './PocketLayer';
import { RoutePreviewLayer } from './RoutePreviewLayer';
import { SupplyOverlayLayer } from './SupplyOverlayLayer';
import { TerrainDetailLayer } from './TerrainDetailLayer';
import { UnitCounterLayer, type CounterHitItem, type CounterPerfMetrics } from './UnitCounterLayer';
import type { RoutePreviewSpec } from '../ui/combatOrderHelper';
import { buildOwnerIndexMap, fillProvinceLuts, type DiplomacyOverlayContext } from './lutPalette';
import { createProvinceLutShader } from './shaders/provinceLut';
import type { ArmyGroupSnap, ArmySnap, BrigadeSnap, DivisionSnap } from '../sim/systems/armyTypes';
import type { UnitLodTier } from './lodDefines';
import type { CombatSystemSnapshot, ProvinceBattleSnap } from '../sim/systems/combatTypes';
import type { DeclareWarPreview, DiplomacySnapshot } from '../sim/systems/diplomacyTypes';
import type { RegionDynamicSnap } from '../sim/systems/industryTypes';
import type { ActiveSupplyHubSnap } from '../sim/systems/supplyTypes';
import type { OrderToolMode } from '../ui/store/simStore';
import {
  applyGestureScaleToCamera,
  applyPinchToCamera,
  applyWheelToCamera,
  MAX_ZOOM,
  MIN_ZOOM,
  zoomAroundScreenPoint,
  type CameraState,
  type PinchContact,
} from './cameraInput';

export interface MapStageCallbacks {
  onHoverProvince: (prov: ProvinceRecord | null) => void;
  onSelectProvince: (prov: ProvinceRecord | null) => void;
  onCameraChange: (cam: { x: number; y: number; zoom: number }) => void;
  onClickCounter?: (hit: CounterHitItem, modifiers?: { altKey: boolean; shiftKey: boolean }) => void;
  onDoubleClickCounter?: (hit: CounterHitItem) => void;
  onMergeCounters?: (source: CounterHitItem, target: CounterHitItem) => void;
  onClickBattle?: (battle: ProvinceBattleSnap) => void;
  onMarqueeSelect?: (brigadeIds: number[]) => void;
  onRightClickProvince?: (prov: ProvinceRecord) => void;
  onOrderClickProvince?: (prov: ProvinceRecord) => void;
  onLeftClickProvince?: (prov: ProvinceRecord | null, shiftKey: boolean) => boolean;
  onArrowDragComplete?: (startProv: ProvinceRecord, endProv: ProvinceRecord) => void;
  onOverlayBoxesChange?: (state: {
    counters: Array<[number, number, number, number]>;
    seals: Array<[number, number, number, number]>;
    countersByProv: ReadonlyMap<number, Array<{ sx: number; sy: number; w: number; h: number }>>;
    pointer: { x: number; y: number } | null;
  }) => void;
}

const MODE_NUM: Record<MapMode, number> = {
  political: 0,
  terrain: 1,
  supply: 2,
  diplomacy: 3,
  industry: 4,
  air_sea: 5,
};

export class MapStage {
  private readonly app: Application;
  private readonly world = new Container();
  private readonly meta: EuropeMapMeta;
  private readonly provById = new Map<number, ProvinceRecord>();
  private readonly initialOwnerByProv = new Map<number, string>();
  private readonly ownerIdx: Map<string, number>;
  private lastOwnershipRev = 0;
  private readonly pickGrid: Uint16Array;
  private readonly pickW: number;
  private readonly pickH: number;

  private readonly primaryBuf = new Uint8Array(4096 * 4);
  private readonly secondaryBuf = new Uint8Array(4096 * 4);
  private readonly occupierBuf = new Uint8Array(4096 * 4);
  private readonly primaryLutSrc: BufferImageSource;
  private readonly secondaryLutSrc: BufferImageSource;
  private readonly occupierLutSrc: BufferImageSource;
  private readonly lutShader: Shader;
  private readonly terrainDetails: TerrainDetailLayer;
  private readonly borders: BorderMeshBuilder;
  private readonly frontlines: FrontlineArrowLayer;
  private readonly pockets: PocketLayer;
  private readonly labels: CurvedLabelLayer;
  private readonly industryOverlay: IndustryOverlayLayer;
  private readonly supplyOverlay: SupplyOverlayLayer;
  private readonly counters: UnitCounterLayer;
  private readonly combatBubbles: CombatBubbleLayer;
  private readonly routePreview: RoutePreviewLayer;
  private readonly marqueeG = new Graphics();
  private readonly cbs: MapStageCallbacks;

  private mapMode: MapMode = 'political';
  private colorblind = false;
  private simTick = 0;
  private supplyByProv: Uint8Array | null = null;
  private orderToolMode: OrderToolMode = 'select';
  private playerTag = 'GER';
  private autotest = false;
  private selectedProvId: number | null = null;
  private selectedOwner: string | null = null;
  private hoveredProvId: number | null = null;
  private regionsById = new Map<number, RegionDynamicSnap>();
  private controllerByProv = new Map<number, string>();
  private diploSnap: DiplomacySnapshot | null = null;
  private warPreview: DeclareWarPreview | null = null;
  private diploDrawerTarget: string | null = null;
  private diploOverlayCtx: DiplomacyOverlayContext | null = null;
  private orderMoveProvIds: ReadonlySet<number> | null = null;
  private orderAttackProvIds: ReadonlySet<number> | null = null;

  // Camera state: world point centered in viewport + zoom scale
  private camX = 1880;
  private camY = 1580;
  private zoom = 0.62;
  private readonly minZoom = MIN_ZOOM;
  private readonly maxZoom = MAX_ZOOM;

  // Drag / marquee / arrow draw state
  private dragging = false;
  private dragMoved = false;
  private marqueeActive = false;
  private marqueeStartX = 0;
  private marqueeStartY = 0;
  private arrowStartProvId: number | null = null;
  private downPtrX = 0;
  private downPtrY = 0;
  private lastPtrX = 0;
  private lastPtrY = 0;
  private activePointers = new Map<number, PinchContact & { typ: string }>();
  private pinchActive = false;
  private lastPinch: { a: PinchContact; b: PinchContact } | null = null;
  private safariGestureStart: CameraState | null = null;
  private hoverScreenPtr: { x: number; y: number } | null = null;
  private mergeDragSource: CounterHitItem | null = null;
  private lastCounterClickKey = '';
  private lastCounterClickMs = 0;

  private constructor(app: Application, bundle: LoadedMapBundle, cbs: MapStageCallbacks) {
    this.app = app;
    this.meta = bundle.meta;
    this.pickGrid = bundle.pickGrid;
    this.pickW = bundle.pickWidth;
    this.pickH = bundle.pickHeight;
    this.cbs = cbs;

    for (const p of this.meta.provinces) {
      this.provById.set(p.id, p);
      this.initialOwnerByProv.set(p.id, p.owner);
    }
    this.ownerIdx = buildOwnerIndexMap(this.meta.provinces);

    // 1. Upload bit-exact province_id texture (NEAREST, NO premultiplyAlpha, NO mipmaps!)
    const provIdSrc = new BufferImageSource({
      resource: bundle.provIdBytes,
      width: this.meta.width,
      height: this.meta.height,
      format: 'rgba8unorm',
      scaleMode: 'nearest',
      alphaMode: 'no-premultiply-alpha',
      autoGenerateMipmaps: false,
      addressMode: 'clamp-to-edge',
    });

    const reliefSrc = new ImageSource({
      resource: bundle.reliefBitmap,
      scaleMode: 'linear',
      addressMode: 'clamp-to-edge',
    });

    this.primaryLutSrc = new BufferImageSource({
      resource: this.primaryBuf,
      width: 4096,
      height: 1,
      format: 'rgba8unorm',
      scaleMode: 'nearest',
      alphaMode: 'no-premultiply-alpha',
      autoGenerateMipmaps: false,
      addressMode: 'clamp-to-edge',
    });

    this.secondaryLutSrc = new BufferImageSource({
      resource: this.secondaryBuf,
      width: 4096,
      height: 1,
      format: 'rgba8unorm',
      scaleMode: 'nearest',
      alphaMode: 'no-premultiply-alpha',
      autoGenerateMipmaps: false,
      addressMode: 'clamp-to-edge',
    });

    this.occupierLutSrc = new BufferImageSource({
      resource: this.occupierBuf,
      width: 4096,
      height: 1,
      format: 'rgba8unorm',
      scaleMode: 'nearest',
      alphaMode: 'no-premultiply-alpha',
      autoGenerateMipmaps: false,
      addressMode: 'clamp-to-edge',
    });

    this.lutShader = createProvinceLutShader(
      provIdSrc,
      reliefSrc,
      this.primaryLutSrc,
      this.secondaryLutSrc,
      this.occupierLutSrc,
      this.meta.width,
      this.meta.height,
    );

    const w = this.meta.width;
    const h = this.meta.height;
    const geometry = new MeshGeometry({
      positions: new Float32Array([0, 0, w, 0, w, h, 0, h]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });

    const mapMesh = new Mesh({ geometry, shader: this.lutShader });
    this.terrainDetails = new TerrainDetailLayer(this.meta, this.pickGrid, this.pickW, this.pickH);
    this.borders = new BorderMeshBuilder(this.meta, bundle.topology, this.pickGrid, this.pickW, this.pickH);
    this.frontlines = new FrontlineArrowLayer(
      this.meta,
      this.borders.getDecodedArcs(),
      this.pickGrid,
      this.pickW,
      this.pickH,
    );
    this.pockets = new PocketLayer(this.borders.getDecodedArcs());
    this.labels = new CurvedLabelLayer(this.meta);
    this.industryOverlay = new IndustryOverlayLayer();
    this.supplyOverlay = new SupplyOverlayLayer(this.borders.getDecodedArcs());
    this.counters = new UnitCounterLayer(this.meta, this.app.renderer);
    this.combatBubbles = new CombatBubbleLayer(this.meta, this.app.renderer);
    this.routePreview = new RoutePreviewLayer(this.meta);

    this.world.addChild(
      mapMesh,
      this.terrainDetails.root,
      this.borders.root,
      this.supplyOverlay.contourRoot,
      this.frontlines.root,
      this.combatBubbles.worldPincerRoot,
      this.routePreview.worldRoot,
      this.pockets.root,
      this.labels.root,
      this.industryOverlay.root,
      this.supplyOverlay.root,
    );
    this.app.stage.addChild(
      this.world,
      this.counters.root,
      this.combatBubbles.root,
      this.routePreview.screenRoot,
      this.marqueeG,
    );

    this.app.ticker.add((t) => {
      if (!this.autotest) {
        const dt = t.deltaMS / 1000;
        this.frontlines.advanceFlow(dt);
        this.pockets.advancePulse(dt);
        this.counters.advanceFade(dt);
      }
    });

    this.refreshLuts();
    this.fitOverviewCamera();
    this.bindInput();
  }

  static async create(container: HTMLElement, bundle: LoadedMapBundle, cbs: MapStageCallbacks): Promise<MapStage> {
    const app = new Application();
    await app.init({
      preference: 'webgl',
      backgroundColor: 0x2b3d4f,
      antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      resizeTo: container,
      preserveDrawingBuffer: true,
    });
    container.innerHTML = '';
    container.appendChild(app.canvas);
    return new MapStage(app, bundle, cbs);
  }

  fitOverviewCamera(): void {
    const vw = this.app.screen.width || 1440;
    const vh = this.app.screen.height || 900;
    const fitZ = Math.max(vw / this.meta.width, vh / this.meta.height) * 1.12;
    this.setCamera(1780, 1590, Math.max(0.42, Math.min(1.15, fitZ)));
  }

  setCamera(x: number, y: number, zoom: number): void {
    this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, zoom));
    const vw = this.app.screen.width || 1440;
    const vh = this.app.screen.height || 900;
    const halfW = (vw * 0.5) / this.zoom;
    const halfH = (vh * 0.5) / this.zoom;

    const minX = Math.min(this.meta.width * 0.5, halfW);
    const maxX = Math.max(this.meta.width * 0.5, this.meta.width - halfW);
    const minY = Math.min(this.meta.height * 0.5, halfH);
    const maxY = Math.max(this.meta.height * 0.5, this.meta.height - halfH);

    this.camX = Math.max(minX, Math.min(maxX, x));
    this.camY = Math.max(minY, Math.min(maxY, y));

    this.world.scale.set(this.zoom);
    this.world.position.set(
      vw * 0.5 - this.camX * this.zoom,
      vh * 0.5 - this.camY * this.zoom,
    );

    this.lutShader.resources.mapUniforms.uniforms.uZoom = this.zoom;
    this.terrainDetails.updateLod(this.zoom);
    this.borders.updateLod(this.zoom);
    const view = {
      minX: this.camX - halfW,
      minY: this.camY - halfH,
      maxX: this.camX + halfW,
      maxY: this.camY + halfH,
      vw,
      vh,
    };
    this.labels.updateLod(this.zoom, view);
    this.industryOverlay.updateLod(this.zoom, view);
    this.supplyOverlay.updateLod(this.zoom, view);
    this.counters.updateCamera(this.camX, this.camY, this.zoom, vw, vh);
    this.combatBubbles.setAvoidContext(
      this.counters.getPlacedScreenBoxes(),
      this.counters.getPlacedCentersByProvince(),
      this.labels.getPlacedScreenBoxes(),
    );
    this.combatBubbles.updateCamera(this.camX, this.camY, this.zoom, vw, vh);
    this.routePreview.updateCamera(this.camX, this.camY, this.zoom, vw, vh);
    const allAvoidBoxes = [
      ...this.labels.getPlacedScreenBoxes(),
      ...this.counters.getPlacedScreenBoxes(),
      ...this.combatBubbles.getPlacedScreenBoxes(),
    ];
    this.pockets.updateLod(this.zoom, { x: this.camX, y: this.camY, vw, vh }, allAvoidBoxes);
    this.frontlines.updateLod(
      this.zoom,
      { zoom: this.zoom, minX: view.minX, minY: view.minY, vw, vh },
      allAvoidBoxes,
    );
    this.cbs.onCameraChange({ x: this.camX, y: this.camY, zoom: this.zoom });
    this.emitOverlayBoxes();
    if (this.autotest) this.app.render();
  }

  private emitOverlayBoxes(): void {
    this.cbs.onOverlayBoxesChange?.({
      counters: this.counters.getPlacedScreenBoxes(),
      seals: this.combatBubbles.getPlacedScreenBoxes(),
      countersByProv: this.counters.getPlacedCentersByProvince(),
      pointer: this.hoverScreenPtr,
    });
  }

  zoomBy(factor: number, screenX?: number, screenY?: number): void {
    const vw = this.app.screen.width || 1440;
    const vh = this.app.screen.height || 900;
    const next = zoomAroundScreenPoint(
      { x: this.camX, y: this.camY, zoom: this.zoom },
      this.zoom * factor,
      screenX ?? vw * 0.5,
      screenY ?? vh * 0.5,
      vw,
      vh,
    );
    this.setCamera(next.x, next.y, next.zoom);
  }

  setMapMode(mode: MapMode): void {
    this.mapMode = mode;
    this.lutShader.resources.mapUniforms.uniforms.uMode = MODE_NUM[mode];
    this.industryOverlay.setMapMode(mode);
    this.supplyOverlay.setMapMode(mode);
    this.refreshLuts();
  }

  setColorblind(enabled: boolean): void {
    this.colorblind = enabled;
    this.lutShader.resources.mapUniforms.uniforms.uColorblind = enabled ? 1.0 : 0.0;
    this.combatBubbles.setColorblind(enabled);
    this.rebuildDiplomacyOverlay();
    this.refreshLuts();
  }

  updateDiplomacyOverlay(
    diplo: DiplomacySnapshot | null,
    warPreview: DeclareWarPreview | null,
    diploDrawerTarget: string | null,
  ): void {
    this.diploSnap = diplo;
    this.warPreview = warPreview;
    this.diploDrawerTarget = diploDrawerTarget;
    this.rebuildDiplomacyOverlay();
    this.refreshLuts();
  }

  private rebuildDiplomacyOverlay(): void {
    const d = this.diploSnap;
    const wp = this.warPreview;
    const focus = wp ? wp.attackerTag : (this.selectedOwner ?? this.playerTag);

    const factionMembers = new Set<string>();
    const milAccessTags = new Set<string>();
    const warOrTargetTags = new Set<string>();
    const guarantorOrCascadeTags = new Set<string>();
    const previewTargetTags = new Set<string>(wp ? wp.directEnemies : []);
    const previewCascadeTags = new Set<string>(wp ? [...wp.factionAllies, ...wp.guarantors] : []);

    if (d) {
      const fac = d.factions.find((f) => f.members.includes(focus));
      if (fac) for (const m of fac.members) if (m !== focus) factionMembers.add(m);
      for (const [host, mover] of d.milAccessAll) {
        if (mover === focus) milAccessTags.add(host);
        else if (host === focus) milAccessTags.add(mover);
      }
      for (const w of d.wars) {
        if (w.attackers.includes(focus)) for (const t of w.defenders) warOrTargetTags.add(t);
        else if (w.defenders.includes(focus)) for (const t of w.attackers) warOrTargetTags.add(t);
      }
      for (const u of d.ultimatums) {
        if (u.attackerTag === focus) warOrTargetTags.add(u.targetTag);
      }
      for (const [g, t] of d.guaranteesAll) {
        if (g === focus) guarantorOrCascadeTags.add(t);
        else if (t === focus) guarantorOrCascadeTags.add(g);
        // Also highlight guarantors of any active war/ultimatum target of focus
        if (warOrTargetTags.has(t) && g !== focus) guarantorOrCascadeTags.add(g);
      }
    }

    this.diploOverlayCtx = {
      focusTag: focus,
      factionMembers,
      milAccessTags,
      warOrTargetTags,
      guarantorOrCascadeTags,
      previewTargetTags,
      previewCascadeTags,
    };
    this.borders.setDiplomacyOverlay(
      this.diploDrawerTarget,
      previewTargetTags,
      previewCascadeTags,
      this.colorblind,
    );
  }

  updateSupplyOverlay(
    supplyByProv: Uint8Array | null,
    hubs: readonly ActiveSupplyHubSnap[] | null,
    simTick: number,
  ): void {
    this.simTick = simTick;
    if (supplyByProv) {
      this.supplyByProv = supplyByProv;
      this.supplyOverlay.updateContours(supplyByProv, this.controllerByProv);
    }
    if (hubs) this.supplyOverlay.rebuildHubs(hubs, this.playerTag);
    this.refreshLuts();
  }

  updateIndustryRegions(regions: readonly RegionDynamicSnap[]): void {
    this.regionsById = new Map(regions.map((r) => [r.id, r]));
    this.industryOverlay.rebuildFromRegions(regions);
    this.refreshLuts();
  }

  /** Apply dynamic province ownership changes (SPA split, Anschluss, Sudetenland, Vichy) and rebuild borders & curved labels. */
  applyOwnershipOverrides(revision: number, overrides: ReadonlyArray<[number, string]>): void {
    if (revision === this.lastOwnershipRev) return;
    this.lastOwnershipRev = revision;

    const overrideMap = new Map<number, string>(overrides);
    const affectedTags = new Set<string>();
    let changed = false;
    for (const p of this.meta.provinces) {
      if (p.isSea) continue;
      const nextOwner = overrideMap.get(p.id) ?? this.initialOwnerByProv.get(p.id) ?? p.owner;
      if (p.owner !== nextOwner) {
        affectedTags.add(p.owner);
        affectedTags.add(nextOwner);
        p.owner = nextOwner;
        changed = true;
      }
      if (!this.ownerIdx.has(p.owner)) {
        this.ownerIdx.set(p.owner, (this.ownerIdx.size % 250) + 1);
      }
    }
    if (!changed) return;
    this.borders.rebuildDynamicBorders();
    this.labels.rebuildAffected(affectedTags, this.meta.provinces);
    this.rebuildDiplomacyOverlay();
    this.refreshLuts();
  }

  setAutotest(flag: boolean): void {
    this.autotest = flag;
    this.counters.setAutotest(flag);
    if (flag) {
      this.app.ticker.stop();
    } else if (!this.app.ticker.started) {
      this.app.ticker.start();
    }
  }

  setExpandedStack(key: string | null): void {
    this.counters.setExpandedStack(key);
    this.emitOverlayBoxes();
    if (this.autotest) this.app.render();
  }

  getCurrentLodTier(): UnitLodTier {
    return this.counters.getCurrentLodTier();
  }

  getCounterPerfMetrics(): CounterPerfMetrics {
    return this.counters.getPerfMetrics();
  }

  setPlayerTag(tag: string): void {
    this.playerTag = tag;
  }

  setOrderToolMode(mode: OrderToolMode): void {
    this.orderToolMode = mode;
    this.arrowStartProvId = null;
    this.frontlines.setArrowPreview(null);
    this.app.canvas.style.cursor = mode === 'select' ? 'grab' : 'crosshair';
  }

  setOrderNeighborHighlights(
    moveProvIds: ReadonlySet<number> | null,
    attackProvIds: ReadonlySet<number> | null,
  ): void {
    this.orderMoveProvIds = moveProvIds && moveProvIds.size > 0 ? moveProvIds : null;
    this.orderAttackProvIds = attackProvIds && attackProvIds.size > 0 ? attackProvIds : null;
    this.refreshLuts();
  }

  setArmyVisible(visible: boolean): void {
    this.frontlines.setVisible(visible);
    this.pockets.setVisible(visible);
    this.counters.setVisible(visible);
    this.combatBubbles.setVisible(visible);
    this.routePreview.setVisible(visible);
  }

  setRoutePreview(spec: RoutePreviewSpec | null, hideTargetPill = false): void {
    this.routePreview.setPreview(spec, hideTargetPill);
  }

  updateArmyOverlay(
    armies: ArmySnap[],
    brigades: BrigadeSnap[],
    selectedBrigadeIds: readonly number[],
    selectedArmyId: number | null,
    combat?: CombatSystemSnapshot | null,
    selectedBattleProvId: number | null = null,
    controlGroups?: Record<number, number[]>,
    divisions?: DivisionSnap[],
    armyGroups?: ArmyGroupSnap[],
    selectedArmyGroupId: number | null = null,
  ): void {
    const pocketProvs = new Set<number>();
    if (combat) {
      this.controllerByProv = new Map(combat.occupiedProvinces.map((o) => [o.provId, o.controller]));
      for (const pk of combat.pockets) for (const pid of pk.provinceIds) pocketProvs.add(pid);
      this.supplyOverlay.updateContours(this.supplyByProv, this.controllerByProv);
      this.refreshLuts();
      this.counters.setDiplomacyContext(this.playerTag, combat.wars);
    } else {
      this.counters.setDiplomacyContext(this.playerTag, []);
    }
    this.counters.setData(
      armies,
      brigades,
      selectedBrigadeIds,
      selectedArmyId,
      controlGroups,
      divisions,
      armyGroups,
      selectedArmyGroupId,
    );
    if (combat) {
      const selBrigSet = new Set<number>(selectedBrigadeIds);
      const selUnitProvs = new Set<number>();
      if (selBrigSet.size > 0) {
        for (const b of brigades) {
          if (selBrigSet.has(b.id)) selUnitProvs.add(b.provinceId);
        }
      }
      this.combatBubbles.setAvoidContext(
        this.counters.getPlacedScreenBoxes(),
        this.counters.getPlacedCentersByProvince(),
        this.labels.getPlacedScreenBoxes(),
      );
      this.combatBubbles.setData(combat.battles, this.playerTag, selectedBattleProvId, selBrigSet, selUnitProvs);
    }
    const vw = this.app.screen.width || 1440;
    const vh = this.app.screen.height || 900;
    const allAvoidBoxes = [
      ...this.labels.getPlacedScreenBoxes(),
      ...this.counters.getPlacedScreenBoxes(),
      ...this.combatBubbles.getPlacedScreenBoxes(),
    ];
    if (combat) {
      this.pockets.updateLod(this.zoom, { x: this.camX, y: this.camY, vw, vh }, allAvoidBoxes);
      this.pockets.setData(combat.pockets, combat.warnings ?? [], this.playerTag, allAvoidBoxes);
    }
    this.frontlines.setData(armies, brigades, selectedArmyId, this.controllerByProv, this.playerTag, pocketProvs);
    const halfW = (vw * 0.5) / this.zoom;
    const halfH = (vh * 0.5) / this.zoom;
    this.frontlines.updateLod(
      this.zoom,
      { zoom: this.zoom, minX: this.camX - halfW, minY: this.camY - halfH, vw, vh },
      allAvoidBoxes,
    );
    this.emitOverlayBoxes();
  }

  selectProvince(provId: number | null): void {
    const prov = provId ? (this.provById.get(provId) ?? null) : null;
    this.selectedProvId = prov ? prov.id : null;
    this.selectedOwner = prov && !prov.isSea ? prov.owner : null;
    this.borders.setSelection(this.selectedOwner, this.selectedProvId);
    this.borders.setHover(this.hoveredProvId);
    this.rebuildDiplomacyOverlay();
    this.refreshLuts();
    this.cbs.onSelectProvince(prov);
  }

  hoverProvince(provId: number | null): void {
    if (this.hoveredProvId === provId) return;
    this.hoveredProvId = provId;
    this.borders.setHover(this.hoveredProvId);
    this.refreshLuts();
    const prov = provId ? (this.provById.get(provId) ?? null) : null;
    this.cbs.onHoverProvince(prov);
  }

  getCamera(): { x: number; y: number; zoom: number } {
    return { x: this.camX, y: this.camY, zoom: this.zoom };
  }

  getProvinceById(id: number): ProvinceRecord | null {
    return this.provById.get(id) ?? null;
  }

  /** Highlight a country's border & capital on the map without breaking map interaction. */
  highlightCountry(tag: string | null, panToCapital = false, targetZoom?: number): void {
    if (!tag) {
      this.selectProvince(null);
      return;
    }
    const provs = this.meta.provinces.filter((p) => !p.isSea && p.owner === tag);
    if (provs.length === 0) return;
    const cap = provs.find((p) => p.isCapital) ?? provs.reduce((a, b) => (b.vp > a.vp ? b : a), provs[0]!);
    this.selectedProvId = null;
    this.selectedOwner = tag;
    this.borders.setSelection(tag, null);
    this.refreshLuts();
    if (panToCapital) {
      this.setCamera(cap.cx, cap.cy, targetZoom ?? Math.max(this.zoom, 1.05));
    }
  }

  renderNow(): void {
    this.app.render();
  }

  private refreshLuts(): void {
    fillProvinceLuts({
      provinces: this.meta.provinces,
      ownerIdx: this.ownerIdx,
      mode: this.mapMode,
      selectedProvId: this.selectedProvId,
      selectedOwner: this.selectedOwner,
      hoveredProvId: this.hoveredProvId,
      regionsById: this.regionsById,
      controllerByProv: this.controllerByProv,
      supplyByProv: this.supplyByProv,
      diploOverlay: this.diploOverlayCtx,
      orderMoveProvIds: this.orderMoveProvIds,
      orderAttackProvIds: this.orderAttackProvIds,
      colorblind: this.colorblind,
      simTick: this.simTick,
      primaryBuf: this.primaryBuf,
      secondaryBuf: this.secondaryBuf,
      occupierBuf: this.occupierBuf,
    });
    this.primaryLutSrc.update();
    this.secondaryLutSrc.update();
    this.occupierLutSrc.update();
  }

  /** O(1) pixel-perfect province picking via 2x downsampled Uint16Array grid. */
  private pickAtScreen(clientX: number, clientY: number): number | null {
    const rect = this.app.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const wx = (sx - this.world.position.x) / this.zoom;
    const wy = (sy - this.world.position.y) / this.zoom;
    const gx = Math.floor(wx * 0.5);
    const gy = Math.floor(wy * 0.5);
    if (gx < 0 || gx >= this.pickW || gy < 0 || gy >= this.pickH) return null;
    const pid = this.pickGrid[gy * this.pickW + gx] ?? 0;
    return pid > 0 ? pid : null;
  }

  private twoTouchPoints(): [PinchContact, PinchContact] | null {
    const touches: PinchContact[] = [];
    for (const p of this.activePointers.values()) {
      if (p.typ === 'touch') touches.push(p);
    }
    const a = touches[0];
    const b = touches[1];
    return a && b ? [a, b] : null;
  }

  private beginPinch(): void {
    this.pinchActive = true;
    this.dragMoved = true;
    this.dragging = false;
    this.marqueeActive = false;
    this.marqueeG.clear();
    this.mergeDragSource = null;
    if (this.arrowStartProvId !== null) {
      this.arrowStartProvId = null;
      this.frontlines.setArrowPreview(null);
    }
    const pair = this.twoTouchPoints();
    this.lastPinch = pair ? { a: { ...pair[0] }, b: { ...pair[1] } } : null;
  }

  private applyActivePinch(canvas: HTMLCanvasElement): void {
    const pair = this.twoTouchPoints();
    if (!pair) return;
    if (!this.lastPinch) {
      this.lastPinch = { a: { ...pair[0] }, b: { ...pair[1] } };
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const vw = this.app.screen.width || 1440;
    const vh = this.app.screen.height || 900;
    const toLocal = (c: PinchContact): PinchContact => ({ x: c.x - rect.left, y: c.y - rect.top });
    const next = applyPinchToCamera(
      { x: this.camX, y: this.camY, zoom: this.zoom },
      toLocal(this.lastPinch.a),
      toLocal(this.lastPinch.b),
      toLocal(pair[0]),
      toLocal(pair[1]),
      vw,
      vh,
    );
    this.lastPinch = { a: { ...pair[0] }, b: { ...pair[1] } };
    this.setCamera(next.x, next.y, next.zoom);
  }

  private capturePointer(canvas: HTMLCanvasElement, pointerId: number): void {
    try {
      canvas.setPointerCapture(pointerId);
    } catch {
      // Synthetic events (tests / screenshot harness) may lack an active pointer.
    }
  }

  private bindInput(): void {
    const canvas = this.app.canvas;
    canvas.style.cursor = 'grab';
    canvas.style.touchAction = 'none';
    canvas.style.userSelect = 'none';
    (canvas.style as CSSStyleDeclaration & { webkitUserSelect?: string }).webkitUserSelect = 'none';
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    canvas.addEventListener('pointerdown', (e) => {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY, typ: e.pointerType });
      if (e.pointerType === 'touch') e.preventDefault();
      if (this.twoTouchPoints()) {
        this.capturePointer(canvas, e.pointerId);
        this.beginPinch();
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (e.button === 2) {
        const pid = this.pickAtScreen(e.clientX, e.clientY);
        const prov = pid ? (this.provById.get(pid) ?? null) : null;
        if (prov && !prov.isSea) this.cbs.onRightClickProvince?.(prov);
        return;
      }
      if (e.button !== 0) return;

      if (this.orderToolMode === 'arrow') {
        const pid = this.pickAtScreen(e.clientX, e.clientY);
        if (pid) {
          this.arrowStartProvId = pid;
          this.capturePointer(canvas, e.pointerId);
        }
        return;
      }

      if (e.shiftKey && this.orderToolMode === 'select') {
        this.marqueeActive = true;
        this.marqueeStartX = sx;
        this.marqueeStartY = sy;
        this.capturePointer(canvas, e.pointerId);
        return;
      }

      if (this.orderToolMode === 'select') {
        const hit = this.counters.hitTestPoint(sx, sy);
        if (hit && hit.owner === this.playerTag && this.counters.hasMultipleOwnStacksInProvince(hit.provinceId)) {
          this.mergeDragSource = hit;
          this.downPtrX = e.clientX;
          this.downPtrY = e.clientY;
          this.dragMoved = false;
          this.capturePointer(canvas, e.pointerId);
          return;
        }
      }

      this.dragging = true;
      this.dragMoved = false;
      this.downPtrX = e.clientX;
      this.downPtrY = e.clientY;
      this.lastPtrX = e.clientX;
      this.lastPtrY = e.clientY;
      this.capturePointer(canvas, e.pointerId);
      canvas.style.cursor = 'grabbing';
    }, { passive: false });

    canvas.addEventListener(
      'pointermove',
      (e) => {
      const prev = this.activePointers.get(e.pointerId);
      if (prev) this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY, typ: prev.typ });
      if (this.pinchActive) {
        if (e.pointerType === 'touch') e.preventDefault();
        this.applyActivePinch(canvas);
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (this.arrowStartProvId !== null) {
        const pid = this.pickAtScreen(e.clientX, e.clientY);
        if (pid && pid !== this.arrowStartProvId) {
          this.frontlines.setArrowPreview({
            startProvId: this.arrowStartProvId,
            targetProvId: pid,
            color: '#C84B31',
          });
        }
        return;
      }

      if (this.marqueeActive) {
        this.marqueeG.clear();
        const x = Math.min(this.marqueeStartX, sx);
        const y = Math.min(this.marqueeStartY, sy);
        const w = Math.abs(sx - this.marqueeStartX);
        const h = Math.abs(sy - this.marqueeStartY);
        if (w > 4 || h > 4) {
          this.marqueeG.rect(x, y, w, h).fill({ color: 0xe2be74, alpha: 0.16 }).stroke({ width: 1.4, color: 0xf2c86b });
        }
        return;
      }

      if (this.mergeDragSource) {
        this.marqueeG.clear();
        if (Math.hypot(e.clientX - this.downPtrX, e.clientY - this.downPtrY) > 4) {
          this.dragMoved = true;
          this.marqueeG
            .moveTo(this.mergeDragSource.sx, this.mergeDragSource.sy)
            .lineTo(sx, sy)
            .stroke({ width: 2.2, color: 0xf2c86b, alpha: 0.9, cap: 'round' });
          this.marqueeG.circle(sx, sy, 5).fill({ color: 0xf2c86b, alpha: 0.85 });
        }
        return;
      }

      if (this.dragging) {
        const dx = e.clientX - this.lastPtrX;
        const dy = e.clientY - this.lastPtrY;
        if (Math.hypot(e.clientX - this.downPtrX, e.clientY - this.downPtrY) > 4) this.dragMoved = true;
        this.lastPtrX = e.clientX;
        this.lastPtrY = e.clientY;
        this.setCamera(this.camX - dx / this.zoom, this.camY - dy / this.zoom, this.zoom);
      } else {
        this.hoverScreenPtr = { x: sx, y: sy };
        const clusterChanged = this.combatBubbles.setHoverScreenPoint(sx, sy);
        const prevHov = this.hoveredProvId;
        const pid = this.pickAtScreen(e.clientX, e.clientY);
        this.hoverProvince(pid);
        if (pid !== prevHov || clusterChanged) this.emitOverlayBoxes();
      }
    },
      { passive: false },
    );

    const endDrag = (e: PointerEvent) => {
      this.activePointers.delete(e.pointerId);
      if (this.pinchActive) {
        if (!this.twoTouchPoints()) {
          this.pinchActive = false;
          this.lastPinch = null;
          const rem = [...this.activePointers.values()][0];
          if (rem) {
            this.dragging = true;
            this.dragMoved = true;
            this.lastPtrX = rem.x;
            this.lastPtrY = rem.y;
          }
        }
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (this.arrowStartProvId !== null) {
        const startProv = this.provById.get(this.arrowStartProvId) ?? null;
        const endPid = this.pickAtScreen(e.clientX, e.clientY);
        const endProv = endPid ? (this.provById.get(endPid) ?? null) : null;
        this.arrowStartProvId = null;
        this.frontlines.setArrowPreview(null);
        if (startProv && endProv && !endProv.isSea && startProv.id !== endProv.id) {
          this.cbs.onArrowDragComplete?.(startProv, endProv);
        } else if (endProv && !endProv.isSea) {
          this.cbs.onOrderClickProvince?.(endProv);
        }
        return;
      }

      if (this.marqueeActive) {
        this.marqueeActive = false;
        this.marqueeG.clear();
        if (Math.hypot(sx - this.marqueeStartX, sy - this.marqueeStartY) <= 4) {
          const pid = this.pickAtScreen(e.clientX, e.clientY);
          const prov = pid ? (this.provById.get(pid) ?? null) : null;
          if (this.cbs.onLeftClickProvince?.(prov, true)) return;
        }
        const ids = this.counters.hitTestMarquee(this.marqueeStartX, this.marqueeStartY, sx, sy, this.playerTag);
        this.cbs.onMarqueeSelect?.(ids);
        return;
      }

      if (this.mergeDragSource) {
        const src = this.mergeDragSource;
        const moved = this.dragMoved;
        this.mergeDragSource = null;
        this.marqueeG.clear();
        if (moved) {
          const dropHit = this.counters.hitTestPoint(sx, sy);
          if (
            dropHit &&
            dropHit.owner === this.playerTag &&
            dropHit.provinceId === src.provinceId &&
            dropHit.armyId !== src.armyId
          ) {
            this.cbs.onMergeCounters?.(src, dropHit);
          }
          return;
        }
        const now = performance.now();
        const cKey = `${src.provinceId}:${src.armyId ?? 'i'}`;
        if (cKey === this.lastCounterClickKey && now - this.lastCounterClickMs < 360 && this.cbs.onDoubleClickCounter) {
          this.lastCounterClickKey = '';
          this.cbs.onDoubleClickCounter(src);
        } else {
          this.lastCounterClickKey = cKey;
          this.lastCounterClickMs = now;
          this.cbs.onClickCounter?.(src, { altKey: e.altKey, shiftKey: e.shiftKey });
        }
        return;
      }

      if (!this.dragging) return;
      this.dragging = false;
      canvas.style.cursor = this.orderToolMode === 'select' ? 'grab' : 'crosshair';
      if (!this.dragMoved) {
        if (this.orderToolMode !== 'select') {
          const pid = this.pickAtScreen(e.clientX, e.clientY);
          const prov = pid ? (this.provById.get(pid) ?? null) : null;
          if (prov && !prov.isSea) this.cbs.onOrderClickProvince?.(prov);
          return;
        }
        const battleHit = this.combatBubbles.hitTestPoint(sx, sy);
        if (battleHit && this.cbs.onClickBattle) {
          this.cbs.onClickBattle(battleHit);
          return;
        }
        const clusterHit = this.combatBubbles.hitTestCluster(sx, sy);
        if (clusterHit) {
          const vw = this.app.screen.width || 1440;
          const vh = this.app.screen.height || 900;
          const wx = this.camX + (clusterHit.sx - vw * 0.5) / this.zoom;
          const wy = this.camY + (clusterHit.sy - vh * 0.5) / this.zoom;
          this.setCamera(wx, wy, Math.min(this.maxZoom, Math.max(this.zoom * 1.45, 1.92)));
          return;
        }
        const hit = this.counters.hitTestPoint(sx, sy);
        if (hit && this.cbs.onClickCounter) {
          const now = performance.now();
          const cKey = `${hit.provinceId}:${hit.owner}:${hit.armyId ?? 'i'}`;
          if (
            hit.owner === this.playerTag &&
            cKey === this.lastCounterClickKey &&
            now - this.lastCounterClickMs < 360 &&
            this.cbs.onDoubleClickCounter
          ) {
            this.lastCounterClickKey = '';
            this.cbs.onDoubleClickCounter(hit);
          } else {
            this.lastCounterClickKey = cKey;
            this.lastCounterClickMs = now;
            this.cbs.onClickCounter(hit, { altKey: e.altKey, shiftKey: e.shiftKey });
          }
          return;
        }
        const pid = this.pickAtScreen(e.clientX, e.clientY);
        const prov = pid ? (this.provById.get(pid) ?? null) : null;
        if (this.cbs.onLeftClickProvince?.(prov, e.shiftKey)) return;
        this.selectProvince(pid === this.selectedProvId ? null : pid);
      }
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('pointerleave', () => {
      if (!this.dragging) {
        this.hoverProvince(null);
        this.combatBubbles.setHoverScreenPoint(null, null);
      }
    });

    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        // Safari pinch also fires gesture* events; skip ctrl+wheel while a gesture is active.
        if (this.safariGestureStart) return;
        const rect = canvas.getBoundingClientRect();
        const vw = this.app.screen.width || 1440;
        const vh = this.app.screen.height || 900;
        const { cam } = applyWheelToCamera(
          { x: this.camX, y: this.camY, zoom: this.zoom },
          e,
          e.clientX - rect.left,
          e.clientY - rect.top,
          vw,
          vh,
        );
        this.setCamera(cam.x, cam.y, cam.zoom);
      },
      { passive: false },
    );

    const onGestureStart = (e: Event) => {
      e.preventDefault();
      this.safariGestureStart = { x: this.camX, y: this.camY, zoom: this.zoom };
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const ge = e as Event & { scale: number; clientX: number; clientY: number };
      if (!this.safariGestureStart) {
        this.safariGestureStart = { x: this.camX, y: this.camY, zoom: this.zoom };
      }
      const rect = canvas.getBoundingClientRect();
      const vw = this.app.screen.width || 1440;
      const vh = this.app.screen.height || 900;
      const next = applyGestureScaleToCamera(
        this.safariGestureStart,
        ge.scale || 1,
        ge.clientX - rect.left,
        ge.clientY - rect.top,
        vw,
        vh,
      );
      this.setCamera(next.x, next.y, next.zoom);
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      this.safariGestureStart = null;
    };
    canvas.addEventListener('gesturestart', onGestureStart, { passive: false } as AddEventListenerOptions);
    canvas.addEventListener('gesturechange', onGestureChange, { passive: false } as AddEventListenerOptions);
    canvas.addEventListener('gestureend', onGestureEnd, { passive: false } as AddEventListenerOptions);
    // Stop the browser from pinch-zooming the page if a gesture starts off-canvas.
    const preventPageZoom = (e: Event) => e.preventDefault();
    document.addEventListener('gesturestart', preventPageZoom, { passive: false });
    document.addEventListener('gesturechange', preventPageZoom, { passive: false });

    window.addEventListener('resize', () => {
      this.setCamera(this.camX, this.camY, this.zoom);
    });
  }
}
