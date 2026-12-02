/**
 * Bottom-left Army Cards Bar (Combat Batch B):
 * Shows army ribbon, name, brigade count, "托管 N / 亲率 M" split, and a single
 * 推进 / 坚守 posture toggle button (no retreat posture in Batch B).
 */
import { MAX_ARMY_DIVISIONS } from '../../sim/data/divisionKinds';
import { getCommanderDef } from '../../sim/data/commanders1936';
import {
  selectedArmyGroupIdSig,
  selectedArmyIdSig,
  simArmySig,
  simPlayerTagSig,
  type AppActions,
} from '../store/simStore';

interface Props {
  actions: AppActions;
}

export function ArmyCardsBar({ actions }: Props) {
  const armySnap = simArmySig.value;
  const tag = simPlayerTagSig.value;
  const selArmyId = selectedArmyIdSig.value;
  const selArmyGroupId = selectedArmyGroupIdSig.value;
  if (!armySnap) return null;

  const ownArmies = armySnap.armies.filter((a) => a.owner === tag);
  if (ownArmies.length === 0) return null;

  const brigById = new Map(armySnap.brigades.map((b) => [b.id, b]));

  return (
    <div class="army-cards-bar" role="region" aria-label="集团军快捷卡片">
      {ownArmies.map((a) => {
        const isSel = selArmyId === a.id || (selArmyGroupId !== null && a.armyGroupId === selArmyGroupId);
        const cmd = getCommanderDef(a.commanderId);
        let manualCount = 0;
        let autoCount = 0;
        for (const bid of a.brigadeIds) {
          const b = brigById.get(bid);
          if (!b) continue;
          if (b.manualOverride) manualCount += 1;
          else autoCount += 1;
        }
        const isAdvance = a.posture === 'advance';
        const nextPosture = isAdvance ? 'hold' : 'advance';
        return (
          <div
            key={a.id}
            class={`army-mini-card${isSel ? ' is-selected' : ''}`}
            onClick={() => {
              selectedArmyGroupIdSig.value = null;
              actions.selectBrigades(a.brigadeIds, a.id);
            }}
            title={`点击选中${a.nameZh}并高亮战线`}
          >
            <span class="army-card-ribbon" style={`background:${a.color}`} />
            <div class="army-cmd-seal" aria-hidden="true">
              <span class="army-cmd-mono mono-num">{cmd ? cmd.monogram : '参'}</span>
            </div>
            <div class="army-mini-body">
              <div class="army-mini-top">
                <span class="army-mini-name">{a.nameZh}</span>
                <span class="army-mini-cnt mono-num">
                  {a.divisionIds.length}/{MAX_ARMY_DIVISIONS}师
                </span>
              </div>
              <div class="army-mini-sub">
                <span class="army-mini-cmd">{cmd ? cmd.nameZh : '未委任'}</span>
                <span class="army-mini-split mono-num" title="托管旅数 / 亲率直令旅数">
                  托管 {autoCount} / 亲率 {manualCount}
                </span>
              </div>
            </div>
            <button
              type="button"
              class={`army-posture-btn ${isAdvance ? 'is-advance' : 'is-hold'}`}
              title={
                isAdvance
                  ? '当前：推进（非亲率旅沿箭头进攻）· 点击切为坚守'
                  : '当前：坚守（不主动进攻，守线累积堑壕与筹备）· 点击切为推进'
              }
              onClick={(e) => {
                e.stopPropagation();
                actions.setArmyPosture(a.id, nextPosture);
              }}
            >
              {isAdvance ? '推进' : '坚守'}
            </button>
          </div>
        );
      })}
    </div>
  );
}
