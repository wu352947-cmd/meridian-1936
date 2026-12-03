import { useEffect } from 'preact/hooks';
import type { DrawerTab } from '../debug/urlHarness';
import { getLodLabelZh, resolveUnitLod } from '../render/lodDefines';
import type { MapMode } from '../types/map';
import { CreditsModal } from './CreditsModal';
import { ProvinceInfoCard } from './ProvinceInfoCard';
import { ScenarioSelectModal } from './ScenarioSelectModal';
import { RightDossierDrawer } from './drawers/RightDossierDrawer';
import { DeclareWarPreviewModal } from './modals/DeclareWarPreviewModal';
import { DirectiveTreeModal } from './modals/DirectiveTreeModal';
import { DispatchEventModal } from './modals/DispatchEventModal';
import { PeaceConferenceModal } from './modals/PeaceConferenceModal';
import { TechBlueprintModal } from './modals/TechBlueprintModal';
import { VictoryLedgerModal } from './modals/VictoryLedgerModal';
import { ArmyCardsBar } from './hud/ArmyCardsBar';
import { AttackOddsHoverCard } from './hud/AttackOddsHoverCard';
import { BattleReportCard } from './hud/BattleReportCard';
import { BottomCommandDock } from './hud/BottomCommandDock';
import { DispatchTicker } from './hud/DispatchTicker';
import { OrderModeCapsule } from './hud/OrderModeCapsule';
import { PerfBadge } from './hud/PerfBadge';
import { SeasonalMapOverlay } from './hud/SeasonalMapOverlay';
import { StackSelectionBar } from './hud/StackSelectionBar';
import { TopLeftNationBrief } from './hud/TopLeftNationBrief';
import { TopRightClockBar } from './hud/TopRightClockBar';
import { WipeoutBanner } from './hud/WipeoutBanner';
import {
  cameraSig,
  hoveredProvSig,
  loadErrorSig,
  mapModeSig,
  selectedProvSig,
  showCreditsSig,
} from './mapStore';
import {
  activeDrawerSig,
  colorblindModeSig,
  controlGroupsSig,
  directiveModalOpenSig,
  screenModeSig,
  selectedBrigadeIdsSig,
  simPlayerTagSig,
  simSpeedSig,
  simWarPreviewSig,
  type AppActions,
} from './store/simStore';

const DIPLO_LEGEND_STD: Array<{ label: string; color: string; hatch?: boolean }> = [
  { label: '本国', color: '#349658' },
  { label: '同阵营', color: '#2472DA' },
  { label: '军事通行', color: '#1AB2A8' },
  { label: '宣战/目标', color: '#C83B32' },
  { label: '担保/连锁', color: '#D98C2B' },
];

const DIPLO_LEGEND_CB: Array<{ label: string; color: string; hatch?: boolean }> = [
  { label: '本国', color: '#1A5CA8' },
  { label: '同阵营', color: '#38B0F2' },
  { label: '军事通行', color: '#009E73' },
  { label: '宣战/目标', color: '#D55E00' },
  { label: '担保/连锁', color: '#E69F00' },
];

const SUPPLY_LEGEND_STD: Array<{ label: string; color: string; hatch?: boolean }> = [
  { label: '充裕 (80–100)', color: 'linear-gradient(90deg, #62D678, #587434)' },
  { label: '吃紧 (40–79)', color: 'linear-gradient(90deg, #F0D26C, #A65E2A)' },
  { label: '缺粮 (<40)', color: 'linear-gradient(90deg, #D0603E, #6C1E1C)' },
  { label: '断粮 (0)', color: '#A82A22', hatch: true },
];

const SUPPLY_LEGEND_CB: Array<{ label: string; color: string; hatch?: boolean }> = [
  { label: '充裕 (80–100)', color: 'linear-gradient(90deg, #5ABCF4, #366088)' },
  { label: '吃紧 (40–79)', color: 'linear-gradient(90deg, #D8DAD4, #8E765C)' },
  { label: '缺粮 (<40)', color: 'linear-gradient(90deg, #F09834, #90340E)' },
  { label: '断粮 (0)', color: '#DE6614', hatch: true },
];

const LEGENDS: Partial<Record<MapMode, Array<{ label: string; color: string; hatch?: boolean }>>> = {
  terrain: [
    { label: '平原', color: '#E5DEC9' },
    { label: '森林', color: '#6F8260' },
    { label: '丘陵', color: '#B59E7A' },
    { label: '高山', color: '#6E5A4B' },
    { label: '沼泽', color: '#6B7D78' },
    { label: '都市', color: '#CCB298' },
    { label: '荒漠', color: '#D8C394' },
  ],
  supply: [
    { label: '补给充裕', color: '#4E8A57' },
    { label: '通畅走廊', color: '#86A866' },
    { label: '运输吃紧', color: '#C4AC68' },
    { label: '补给瓶颈', color: '#B05644' },
  ],
  diplomacy: [
    { label: '本国', color: '#4E8A57' },
    { label: '同盟阵营', color: '#5484B0' },
    { label: '紧张对手', color: '#B85244' },
    { label: '中立国', color: '#B0A89A' },
  ],
  industry: [
    { label: '重工核心(≥6厂)', color: '#9E4C3A' },
    { label: '工业区(4–5)', color: '#B87E4A' },
    { label: '轻工区(2–3)', color: '#C4AE80' },
    { label: '腹地(≤1)', color: '#DAD2C1' },
    { label: '施工中', color: '#E3AD4B' },
  ],
  air_sea: [
    { label: '战略枢纽', color: '#547CA6' },
    { label: '沿海防区', color: '#7292AA' },
    { label: '内陆空域', color: '#A8A49A' },
  ],
};

const FKEY_MAP: Record<string, DrawerTab> = {
  F1: 'directives',
  F2: 'diplomacy',
  F3: 'industry',
  F4: 'tech',
  F5: 'logistics',
  F6: 'army',
};

function lodLabel(zoom: number): string {
  return getLodLabelZh(resolveUnitLod(zoom, null));
}

interface Props {
  actions: AppActions;
}

export function AppShell({ actions }: Props) {
  const screen = screenModeSig.value;
  const mode = mapModeSig.value;
  const cam = cameraSig.value;
  const hovered = hoveredProvSig.value;
  const selected = selectedProvSig.value;
  const showCredits = showCreditsSig.value;
  const err = loadErrorSig.value;
  const drawer = activeDrawerSig.value;
  const colorblind = colorblindModeSig.value;

  useEffect(() => {
    let lastGroupSlot = -1;
    let lastGroupMs = 0;

    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        if (showCreditsSig.value) showCreditsSig.value = false;
        else if (simWarPreviewSig.value) actions.openDeclareWarPreview(null);
        else if (directiveModalOpenSig.value) actions.openDirectiveModal(false);
        else if (activeDrawerSig.value) actions.toggleDrawer(null);
        else actions.clearSelection();
        return;
      }
      if (showCreditsSig.value) return;

      const fTab = FKEY_MAP[e.key];
      if (fTab && screenModeSig.value === 'game') {
        e.preventDefault();
        if (fTab === 'directives') {
          if (directiveModalOpenSig.value || activeDrawerSig.value === 'directives') {
            actions.openDirectiveModal(false);
            actions.toggleDrawer(null);
          } else {
            actions.openDirectiveModal(true);
          }
        } else {
          actions.openDirectiveModal(false);
          actions.toggleDrawer(activeDrawerSig.value === fTab ? null : fTab);
        }
        return;
      }

      if (e.code === 'Space' && screenModeSig.value === 'game') {
        e.preventDefault();
        actions.togglePause();
        return;
      }

      const k = e.key.toLowerCase();
      if (screenModeSig.value === 'game') {
        const digitMatch = /^([1-9])$/.exec(e.key);
        if (digitMatch) {
          const slot = Number(digitMatch[1]);
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            actions.saveControlGroup(slot);
            return;
          }
          if (e.altKey && slot >= 1 && slot <= 4) {
            e.preventDefault();
            actions.setSpeed(slot as 1 | 2 | 3 | 4);
            return;
          }
          if (!e.shiftKey) {
            const bound = (controlGroupsSig.value[slot]?.length ?? 0) > 0;
            if (bound) {
              const now = performance.now();
              const isDbl = slot === lastGroupSlot && now - lastGroupMs < 400;
              lastGroupSlot = slot;
              lastGroupMs = now;
              if (actions.recallControlGroup(slot, isDbl)) return;
            }
            if (slot >= 1 && slot <= 4) {
              actions.setSpeed(slot as 1 | 2 | 3 | 4);
              return;
            }
          }
        }

        if (e.key === '[') {
          const cur = simSpeedSig.value;
          if (cur > 1) actions.setSpeed((cur - 1) as 1 | 2 | 3 | 4);
          return;
        }
        if (e.key === ']') {
          const cur = simSpeedSig.value;
          if (cur < 4) actions.setSpeed((cur + 1) as 1 | 2 | 3 | 4);
          return;
        }
        if (k === 's' && !e.ctrlKey && !e.metaKey && !e.altKey && selectedBrigadeIdsSig.value.length >= 2) {
          e.preventDefault();
          actions.splitSelectedBrigades();
          return;
        }
        if (k === 'q') actions.setMode('political');
        else if (k === 'w') actions.setMode('terrain');
        else if (k === 'e') actions.setMode('supply');
        else if (k === 'r') actions.setMode('diplomacy');
        else if (k === 't') actions.setMode('industry');
        else if (k === 'y') actions.setMode('air_sea');
      }

      if (k === '+' || k === '=') actions.zoomIn();
      else if (k === '-') actions.zoomOut();
      else if (k === 'h' || e.key === 'Home') {
        if (screenModeSig.value === 'game') actions.focusCountry(simPlayerTagSig.value, true);
        else actions.resetView();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions]);

  const legendItems =
    mode === 'supply'
      ? (colorblind ? SUPPLY_LEGEND_CB : SUPPLY_LEGEND_STD)
      : mode === 'diplomacy'
        ? (colorblind ? DIPLO_LEGEND_CB : DIPLO_LEGEND_STD)
        : LEGENDS[mode];

  return (
    <div class="meridian-overlay">
      {screen === 'country_select' ? (
        <ScenarioSelectModal actions={actions} />
      ) : (
        <>
          <SeasonalMapOverlay />
          <TopLeftNationBrief actions={actions} />
          <TopRightClockBar actions={actions} />
          {!drawer && <DispatchTicker actions={actions} />}

          {legendItems && (
            <aside class="hud-mode-legend" aria-label="图例">
              {legendItems.map((item) => (
                <span class="legend-item" key={item.label}>
                  {item.hatch ? (
                    <span class={`legend-swatch-hatch${colorblind ? ' is-cb' : ''}`} />
                  ) : (
                    <span class="terrain-dot" style={`background:${item.color}`} />
                  )}
                  {item.label}
                </span>
              ))}
              {(mode === 'supply' || mode === 'diplomacy') && (
                <button
                  type="button"
                  class={`staff-btn${colorblind ? ' active' : ''}`}
                  style="padding:1px 6px;font-size:10px;margin-left:2px;"
                  onClick={() => actions.toggleColorblindMode()}
                  title="切换色盲安全色表 (Okabe-Ito)"
                >
                  {colorblind ? '色盲色表: 开' : '色盲色表'}
                </button>
              )}
            </aside>
          )}

          <RightDossierDrawer actions={actions} onClose={() => actions.toggleDrawer(null)} />
          <DirectiveTreeModal
            open={directiveModalOpenSig.value}
            onClose={() => actions.openDirectiveModal(false)}
            actions={actions}
          />
          <TechBlueprintModal
            open={drawer === 'tech'}
            onClose={() => actions.toggleDrawer(null)}
            actions={actions}
          />
          <DispatchEventModal actions={actions} />
          <DeclareWarPreviewModal actions={actions} />
          <PeaceConferenceModal actions={actions} />
          <VictoryLedgerModal actions={actions} />

          <ProvinceInfoCard
            hovered={hovered}
            selected={selected}
            onClearSelected={actions.clearSelection}
            actions={actions}
          />

          <WipeoutBanner />
          <BattleReportCard actions={actions} />
          <AttackOddsHoverCard />
          <StackSelectionBar actions={actions} />
          <ArmyCardsBar actions={actions} />
          <OrderModeCapsule actions={actions} />

          <BottomCommandDock actions={actions} />
          <PerfBadge />

          <div class="zoom-dock" aria-label="缩放控制">
            <div class="zoom-meta">
              <span class="zoom-lod">{lodLabel(cam.zoom)}</span>
              <span class="zoom-val mono-num">{cam.zoom.toFixed(2)}×</span>
            </div>
            <button type="button" class="staff-btn zoom-icon-btn" onClick={actions.zoomOut} title="缩小 (-)">
              −
            </button>
            <button type="button" class="staff-btn zoom-icon-btn" onClick={actions.zoomIn} title="放大 (+)">
              +
            </button>
            <button type="button" class="staff-btn" onClick={actions.resetView} title="重置全欧视角">
              全图
            </button>
          </div>
        </>
      )}

      {err && (
        <div class="meridian-error-banner">
          系统初始化失败：{err}
        </div>
      )}

      <CreditsModal
        open={showCredits}
        onClose={() => {
          showCreditsSig.value = false;
        }}
      />
    </div>
  );
}
