/**
 * F6 Army & Frontline Dossier Drawer (<=380px right context drawer).
 * Sandbox Batch S1: adds "序列" (OOB Tree & Overseas Account) alongside Armies & Training.
 */
import { getFlagDataUri } from '../../assets/flags/neutralFlags';
import { getCountryInfo } from '../../data/countries1936';
import { getNationalEquipmentDisplay } from '../../sim/data/equipmentGenerations';
import { armySubTabSig, simArmySig, simIndustrySig, simPlayerTagSig, type AppActions } from '../store/simStore';
import { ArmyEditorTab } from './ArmyEditorTab';
import { ArmyForcesTab } from './ArmyForcesTab';
import { ArmyOobTab } from './ArmyOobTab';
import { ArmyTrainingTab } from './ArmyTrainingTab';

interface Props {
  actions: AppActions;
}

export function ArmyDrawer({ actions }: Props) {
  const subtab = armySubTabSig.value;
  const tag = simPlayerTagSig.value;
  const info = getCountryInfo(tag);
  const armySnap = simArmySig.value;

  if (!armySnap || armySnap.playerTag !== tag) {
    return <div class="drawer-body">正在同步集团军与兵力编成…</div>;
  }

  const ownDivisions = armySnap.divisions.filter((d) => d.owner === tag);
  const ownBrigades = armySnap.brigades.filter((b) => b.owner === tag);
  const ownArmies = armySnap.armies.filter((a) => a.owner === tag);
  const deployedWan = (armySnap.deployedManpower / 10_000).toFixed(1);
  const indSnap = simIndustrySig.value;
  const armLine = indSnap && indSnap.tag === tag ? indSnap.lines.find((l) => l.type === 'ARM_EQ') : null;
  const infLine = indSnap && indSnap.tag === tag ? indSnap.lines.find((l) => l.type === 'INF_EQ') : null;
  const armActiveDisp = armLine ? getNationalEquipmentDisplay(tag, 'ARM_EQ', armLine.activeGen) : null;
  const infActiveDisp = infLine ? getNationalEquipmentDisplay(tag, 'INF_EQ', infLine.activeGen) : null;

  return (
    <div class="army-drawer-wrap">
      <div class="army-banner">
        <img class="gov-flag" src={getFlagDataUri(tag)} alt={info.nameZh} width={38} height={25} />
        <div class="army-banner-meta">
          <div class="army-banner-top">
            <span class="gov-country-title">{info.nameZh} · 陆军总参</span>
            <span class="army-total-pill mono-num">
              {ownDivisions.length} 师 · {ownBrigades.length} 旅 · {deployedWan}万
            </span>
          </div>
          <div class="gov-banner-sub mono-num">
            {ownArmies.length} 个集团军 · 训练队列 {armySnap.trainingQueue.length} 项 · 点军牌选整师（Alt单旅）
          </div>
          {armActiveDisp && infActiveDisp && (
            <div class="army-active-gen-bar mono-num">
              产线现役：装甲 <b>{armActiveDisp.nameZh}</b>({armActiveDisp.year}) · 步兵 <b>{infActiveDisp.nameZh}</b>
            </div>
          )}
        </div>
      </div>

      <div class="army-subtabs is-quad" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={subtab === 'oob'}
          class={`army-subtab${subtab === 'oob' ? ' active' : ''}`}
          onClick={() => { armySubTabSig.value = 'oob'; }}
        >
          序列 ({ownDivisions.length}师)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subtab === 'forces'}
          class={`army-subtab${subtab === 'forces' ? ' active' : ''}`}
          onClick={() => { armySubTabSig.value = 'forces'; }}
        >
          集团军 ({ownArmies.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subtab === 'training'}
          class={`army-subtab${subtab === 'training' ? ' active' : ''}`}
          onClick={() => { armySubTabSig.value = 'training'; }}
        >
          训练 ({armySnap.trainingQueue.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subtab === 'editor'}
          class={`army-subtab${subtab === 'editor' ? ' active' : ''}`}
          onClick={() => { armySubTabSig.value = 'editor'; }}
        >
          编制桌
        </button>
      </div>

      {subtab === 'oob' ? (
        <ArmyOobTab tag={tag} armySnap={armySnap} actions={actions} />
      ) : subtab === 'training' ? (
        <ArmyTrainingTab tag={tag} armySnap={armySnap} actions={actions} />
      ) : subtab === 'editor' ? (
        <ArmyEditorTab tag={tag} armySnap={armySnap} actions={actions} />
      ) : (
        <ArmyForcesTab tag={tag} armySnap={armySnap} actions={actions} />
      )}
    </div>
  );
}
