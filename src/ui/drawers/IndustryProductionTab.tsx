import { formatFixedNum, formatPermillePct } from '../../sim/core/FixedMath';
import { getNationalEquipmentDisplay } from '../../sim/data/equipmentGenerations';
import {
  EQUIPMENT_LIST,
  EQUIPMENT_SPECS,
  type EquipmentType,
  type IndustrySnapshot,
  type ProductionLineSnap,
} from '../../sim/systems/industryTypes';
import type { AppActions } from '../store/simStore';

interface Props {
  ind: IndustrySnapshot;
  actions: AppActions;
}

const MIL_TYPES: readonly EquipmentType[] = EQUIPMENT_LIST.filter(
  (k) => EQUIPMENT_SPECS[k].factoryKind === 'MIL',
);

function fmtResNeeds(steel: number, oil: number, rare: number): string {
  const parts: string[] = [];
  if (steel > 0) parts.push(`钢${steel}`);
  if (oil > 0) parts.push(`油${oil}`);
  if (rare > 0) parts.push(`稀${rare}`);
  return parts.length > 0 ? parts.join(' ') : '无耗料';
}

function buildStockByGenItems(tag: string, line: ProductionLineSnap): Array<{ gen: number; nameZh: string; count: number }> {
  const buckets = line.stockByGenFixed ?? [line.stockpileFixed];
  const items: Array<{ gen: number; nameZh: string; count: number }> = [];
  for (let g = buckets.length - 1; g >= 0; g--) {
    const cnt = Math.floor((buckets[g] ?? 0) / 1000);
    if (cnt > 0) {
      items.push({ gen: g, nameZh: getNationalEquipmentDisplay(tag, line.type, g).nameZh, count: cnt });
    }
  }
  if (items.length === 0) {
    items.push({ gen: line.activeGen, nameZh: line.activeModelNameZh, count: 0 });
  }
  return items;
}

export function IndustryProductionTab({ ind, actions }: Props) {
  const milFree = Math.max(0, ind.milTotal - ind.milAssigned);
  const docFree = Math.max(0, ind.docTotal - ind.docAssigned);

  return (
    <>
      <div class="ind-pool-row">
        <span>
          军工分配 <strong class="mono-num">{ind.milAssigned}/{ind.milTotal}</strong>
          {milFree > 0 && <em class="val-warn">（闲置 {milFree}）</em>}
        </span>
        <span>
          船坞 <strong class="mono-num">{ind.docAssigned}/{ind.docTotal}</strong>
          {docFree > 0 && <em class="val-warn">（闲 {docFree}）</em>}
        </span>
      </div>

      {ind.lines.map((line) => {
        const spec = EQUIPMENT_SPECS[line.type];
        const isDoc = spec.factoryKind === 'DOC';
        const poolFree = isDoc ? docFree : milFree;
        const maxForLine = line.factories + poolFree;
        const penaltyPct = Math.round((1000 - line.resourceMultPermille) / 10);
        const masteryPct = Math.round(line.masteryPermille / 10);
        const capPct = Math.round(line.masteryMaxPermille / 10);
        const stockInt = Math.floor(line.stockpileFixed / 1000);
        const dailyStr = formatFixedNum(line.dailyUnitsFixed, line.dailyUnitsFixed >= 10000 ? 1 : 2);
        const stockItems = buildStockByGenItems(ind.tag, line);
        const costExtraPct = Math.round((line.unitCostPermille - 1000) / 10);

        const setDelta = (delta: number) => {
          const next = Math.max(0, Math.min(maxForLine, line.factories + delta));
          if (next !== line.factories) actions.setLineFactories(line.type, next);
        };

        return (
          <div
            key={line.type}
            class={`prod-card${isDoc ? ' is-dock' : ''}${penaltyPct > 0 && line.factories > 0 ? ' has-penalty' : ''}`}
          >
            <div class="prod-head">
              <span class="prod-name">
                <span class={`prod-kind-tag${isDoc ? ' doc' : ''}`}>{isDoc ? '船坞' : '军工'}</span>
                {spec.nameZh}
              </span>
              <div style="display:inline-flex;align-items:center;gap:5px;">
                {penaltyPct > 0 && line.factories > 0 ? (
                  <span class="prod-penalty-badge mono-num" title="资源缺口每 10% 扣效率 8%，最差 -80%">
                    缺料 -{penaltyPct}%
                  </span>
                ) : (
                  <span class="mono-num" style="font-size:10px;color:#9A9082;">
                    {fmtResNeeds(line.needSteel, line.needOil, line.needRare)}
                  </span>
                )}
                {!isDoc && line.factories > 0 && (
                  <select
                    class="prod-switch-select"
                    value=""
                    aria-label={`${spec.nameZh} 改产线`}
                    title="将本产线全部车间改产至其他装备（目标线熟练度重置为 30%）"
                    onChange={(e) => {
                      const target = (e.currentTarget as HTMLSelectElement).value as EquipmentType;
                      if (target) {
                        actions.switchProductionLine(line.type, target);
                        (e.currentTarget as HTMLSelectElement).value = '';
                      }
                    }}
                  >
                    <option value="">转产</option>
                    {MIL_TYPES.filter((t) => t !== line.type).map((t) => (
                      <option key={t} value={t}>
                        →{EQUIPMENT_SPECS[t].shortZh}(熟30%)
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            <div class="prod-gen-row">
              <span class="prod-gen-cur" title={`当前世代 gen${line.activeGen} · 已解锁最高 gen${line.maxUnlockedGen}`}>
                <span class="prod-gen-label">当前世代</span>
                <strong class="prod-gen-model">{line.activeModelNameZh}</strong>
                <span class="prod-gen-year mono-num">（{line.activeModelYear}）</span>
              </span>
              <span class="prod-gen-tags mono-num">
                {costExtraPct > 0 && <span class="prod-cost-pill">造价+{costExtraPct}%</span>}
                {line.lockGen !== null && <span class="prod-lock-pill">锁gen{line.lockGen}</span>}
              </span>
            </div>

            <div class="prod-ctrl-row">
              <button type="button" class="prod-step-btn mono-num" disabled={line.factories <= 0} onClick={() => setDelta(-5)} title="减少 5 座">-5</button>
              <button type="button" class="prod-step-btn mono-num" disabled={line.factories <= 0} onClick={() => setDelta(-1)} title="减少 1 座">-1</button>
              <input
                type="range"
                class="prod-slider"
                min={0}
                max={Math.max(1, maxForLine)}
                value={line.factories}
                disabled={maxForLine === 0}
                aria-label={`${spec.nameZh} 工厂分配`}
                onInput={(e) => actions.setLineFactories(line.type, Number((e.currentTarget as HTMLInputElement).value))}
              />
              <button type="button" class="prod-step-btn mono-num" disabled={poolFree <= 0} onClick={() => setDelta(1)} title="增加 1 座">+1</button>
              <button type="button" class="prod-step-btn mono-num" disabled={poolFree <= 0} onClick={() => setDelta(5)} title="增加 5 座">+5</button>
              <span class="prod-fac-count mono-num">{line.factories}厂</span>
            </div>

            <div class="prod-meta-row">
              <div class="mastery-track" title={`产线熟练度 ${formatPermillePct(line.masteryPermille, 1)} / 上限 ${capPct}%`}>
                <div class="mastery-fill" style={`width:${masteryPct}%`} />
                <div class="mastery-cap-line" style={`left:${capPct}%`} />
                <span class="mastery-label mono-num">熟练 {masteryPct}% / {capPct}%</span>
              </div>
              <span class="mono-num" style="color:#8DC493;white-space:nowrap;">+{dailyStr}/日</span>
              <span class="mono-num" style="color:#E8DCC8;white-space:nowrap;">总库 {stockInt.toLocaleString()}</span>
            </div>

            <div class="prod-stock-gens mono-num" title="按世代分列库存（训练/补员优先消耗最新世代）">
              {stockItems.map((it, idx) => (
                <span key={it.gen} class={`prod-stock-item${it.gen === line.activeGen ? ' is-cur' : ''}`}>
                  {idx > 0 && <span class="prod-stock-sep">·</span>}
                  {it.nameZh} <strong>{it.count.toLocaleString()}</strong>
                </span>
              ))}
            </div>

            <details class="prod-adv-details">
              <summary class="prod-adv-summary">
                高级：{line.lockGen !== null ? `已锁定世代 ${line.lockGen}` : '默认跟随已解锁最高世代'}
              </summary>
              <div class="prod-adv-body">
                <label class="prod-adv-label" for={`lock-gen-${line.type}`}>世代控制</label>
                <select
                  id={`lock-gen-${line.type}`}
                  class="prod-switch-select"
                  value={line.lockGen === null ? 'auto' : String(line.lockGen)}
                  onChange={(e) => {
                    const raw = (e.currentTarget as HTMLSelectElement).value;
                    actions.setLineLockGen(line.type, raw === 'auto' ? null : Number(raw));
                  }}
                >
                  <option value="auto">自动跟随最高世代 (gen{line.maxUnlockedGen})</option>
                  {Array.from({ length: line.maxUnlockedGen + 1 }, (_, g) => {
                    const disp = getNationalEquipmentDisplay(ind.tag, line.type, g);
                    return (
                      <option key={g} value={String(g)}>
                        锁定 gen{g}：{disp.nameZh}（{disp.year}）
                      </option>
                    );
                  })}
                </select>
              </div>
            </details>
          </div>
        );
      })}
    </>
  );
}
