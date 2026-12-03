/**
 * Sandbox Batch S4: Original "兵器年表" (Weapons Chronicle) Comparison Card.
 * Non-fullscreen parchment archival dossier tab inside F3 Industry Drawer.
 * X-axis: 1936–1945 with current-date vermilion line; Rows: GER/FRA/GBR/SOV/POL/ITA;
 * Switchable EquipmentType (default ARM_EQ). Zero external IP icons or nationality emblems on weapons.
 */
import { getFlagDataUri } from '../../assets/flags/neutralFlags';
import { getCountryInfo } from '../../data/countries1936';
import { tickToDate } from '../../sim/core/ClockCalendar';
import {
  CHRONICLE_NATION_TAGS,
  getEquipmentGenList,
  getNationalEquipmentDisplay,
} from '../../sim/data/equipmentGenerations';
import { EQUIPMENT_LIST, EQUIPMENT_SPECS, type EquipmentType } from '../../sim/systems/industryTypes';
import { chronicleEqSig, simPlayerTagSig, simTickSig } from '../store/simStore';

const START_YEAR = 1936;
const END_YEAR = 1945;
const YEAR_SPAN = END_YEAR - START_YEAR;
const AXIS_YEARS = [1936, 1937, 1938, 1939, 1940, 1941, 1942, 1943, 1944, 1945] as const;

function yearToPct(year: number): number {
  return Math.max(0, Math.min(100, ((year - START_YEAR) / YEAR_SPAN) * 100));
}

function formatSpecMultSummary(eqType: EquipmentType): string {
  const specs = getEquipmentGenList(eqType);
  return specs
    .map((s) => {
      if (s.genIndex === 0) return `G0(${s.year}) 基线100%`;
      if (eqType === 'ARM_EQ') return `G${s.genIndex}(${s.year}) 攻${Math.round(s.attackMult / 10)}%/甲${Math.round(s.armorMult / 10)}%`;
      if (eqType === 'INF_EQ') return `G${s.genIndex}(${s.year}) 攻${Math.round(s.attackMult / 10)}%/防${Math.round(s.defenseMult / 10)}%`;
      if (eqType === 'ART_EQ') return `G${s.genIndex}(${s.year}) 攻${Math.round(s.attackMult / 10)}%/突${Math.round(s.breakthroughMult / 10)}%`;
      if (eqType === 'MOT_EQ') return `G${s.genIndex}(${s.year}) 速${Math.round(s.speedMult / 10)}%/突${Math.round(s.breakthroughMult / 10)}%`;
      return `G${s.genIndex}(${s.year}) 造价${Math.round(s.unitCostPermille / 10)}%`;
    })
    .join(' · ');
}

export function WeaponsChronicleTab() {
  const eqType = chronicleEqSig.value;
  const playerTag = simPlayerTagSig.value;
  const tick = simTickSig.value;
  const d = tickToDate(tick);
  const fracYear = d.year + (d.month - 1 + (d.day - 1) / 31) / 12;
  const datePct = yearToPct(fracYear);
  const dateBadge = `${d.year}.${String(d.month).padStart(2, '0')}`;
  const specs = getEquipmentGenList(eqType);

  return (
    <section class="chronicle-card" aria-label="各国兵器世代对照年表">
      <div class="chronicle-head">
        <div>
          <div class="chronicle-kicker mono-num">参谋军械处 · 1936–1945 兵器世代年表</div>
          <h3 class="chronicle-title">主要国家制式装备世代对照 · {EQUIPMENT_SPECS[eqType].nameZh}</h3>
        </div>
        <span class="chronicle-seal">档案对照</span>
      </div>

      <div class="chronicle-eq-tabs" role="tablist" aria-label="装备大类切换">
        {EQUIPMENT_LIST.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={eqType === t}
            class={`chronicle-eq-btn${eqType === t ? ' active' : ''}`}
            onClick={() => {
              chronicleEqSig.value = t;
            }}
          >
            {EQUIPMENT_SPECS[t].shortZh}
          </button>
        ))}
      </div>

      <div class="chronicle-board">
        {/* Year Ruler */}
        <div class="chronicle-axis-row">
          <div class="chronicle-nation-col chronicle-axis-label">国家 / 世代</div>
          <div class="chronicle-track-col chronicle-axis-track mono-num">
            {AXIS_YEARS.map((yr) => (
              <span
                key={yr}
                class="chronicle-yr-tick"
                style={`left:${yearToPct(yr)}%`}
              >
                {yr}
              </span>
            ))}
            <span
              class="chronicle-now-flag"
              style={`left:${datePct}%`}
              title={`当前战区日期：${d.year}年${d.month}月${d.day}日`}
            >
              {dateBadge}
            </span>
          </div>
        </div>

        {/* 6 Nation Rows with Vertical Current-Date Line */}
        <div class="chronicle-rows">
          <div class="chronicle-now-overlay" aria-hidden="true">
            <div class="chronicle-now-line" style={`left:${datePct}%`} />
          </div>

          {CHRONICLE_NATION_TAGS.map((tag) => {
            const info = getCountryInfo(tag);
            const isPlayer = tag === playerTag;
            return (
              <div key={tag} class={`chronicle-row${isPlayer ? ' is-player' : ''}`}>
                <div class="chronicle-nation-col">
                  <img
                    class="chronicle-flag"
                    src={getFlagDataUri(tag)}
                    alt={info.nameZh}
                    width={24}
                    height={16}
                  />
                  <div class="chronicle-nation-txt">
                    <span class="chronicle-nation-name">{info.shortZh}</span>
                    <span class="chronicle-nation-tag mono-num">{tag}</span>
                  </div>
                </div>

                <div class="chronicle-track-col">
                  <div class="chronicle-grid-lines" aria-hidden="true">
                    {AXIS_YEARS.map((yr) => (
                      <span key={yr} class="chronicle-grid-v" style={`left:${yearToPct(yr)}%`} />
                    ))}
                  </div>
                  <div class="chronicle-rail" aria-hidden="true" />

                  {specs.map((spec) => {
                    const disp = getNationalEquipmentDisplay(tag, eqType, spec.genIndex);
                    const pct = yearToPct(disp.year);
                    const isLower = spec.genIndex % 2 === 1;
                    const isRightAnchor = pct >= 84;
                    const isReached = disp.year <= fracYear + 0.05;
                    return (
                      <div
                        key={spec.id}
                        class={`chronicle-item${isLower ? ' is-lower' : ' is-upper'}${isRightAnchor ? ' is-right' : ''}${disp.isNational ? ' is-national' : ' is-generic'}${isReached ? ' is-reached' : ''}`}
                        style={`left:${pct}%`}
                        title={`${info.nameZh} G${spec.genIndex}：${disp.nameZh}（${disp.year}，${disp.isNational ? '历史通称' : '通用制式'}） · 造价 ${Math.round(spec.unitCostPermille / 10)}%`}
                      >
                        <span class="chronicle-dot" />
                        <span class="chronicle-pill">
                          <span class="chronicle-pill-name">{disp.nameZh}</span>
                          <em class="chronicle-pill-yr mono-num">{disp.year}</em>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div class="chronicle-foot">
        <div class="chronicle-legend">
          <span><i class="chronicle-sw is-nat" />本国历史型号</span>
          <span><i class="chronicle-sw is-gen" />通用制式后备</span>
          <span><i class="chronicle-sw is-now" />当前战区日期 ({d.year}-{String(d.month).padStart(2, '0')}-{String(d.day).padStart(2, '0')})</span>
        </div>
        <div class="chronicle-mults mono-num">
          原创倍率：{formatSpecMultSummary(eqType)}
        </div>
      </div>
    </section>
  );
}
