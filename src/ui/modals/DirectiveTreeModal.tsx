import { useMemo, useState } from 'preact/hooks';
import { getFlagDataUri } from '../../assets/flags/neutralFlags';
import { getDirectiveStampDataUri } from '../../assets/icons/directiveStamps';
import { getCountryInfo } from '../../data/countries1936';
import { getDirectiveTreeForTag } from '../../sim/data/directives1936';
import type { DirectiveBranchId, DirectiveNodeDef } from '../../sim/schema/directiveEventSchema';
import { formatEffectPreviewZh } from '../../sim/systems/effectFormatter';
import { simDirectivesSig, simNationsSig, simPlayerTagSig, type AppActions } from '../store/simStore';
import {
  buildDirectiveTreeGeometry,
  DIR_CARD_W,
  DIR_COL_PITCH,
  DIR_PAD_X,
} from './directiveOrthogonalLayout';
import { DirectiveStandingBar } from './DirectiveStandingBar';

interface Props {
  open: boolean;
  onClose: () => void;
  actions: AppActions;
}

const BRANCH_TITLES: Record<DirectiveBranchId, string> = {
  economy: '一、经济重整',
  military: '二、三军改革',
  diplomacy: '三、地缘外交与战争',
};

export function DirectiveTreeModal({ open, onClose, actions }: Props) {
  const [selectedId, setSelectedId] = useState<string>('');
  const tag = simPlayerTagSig.value;
  const dir = simDirectivesSig.value;
  const tree = useMemo(() => getDirectiveTreeForTag(tag), [tag]);
  const geo = useMemo(() => buildDirectiveTreeGeometry(tree.nodes), [tree]);

  if (!open || !dir) return null;

  const info = getCountryInfo(tag);
  const nation = simNationsSig.value[tag];
  const apVal = nation ? Math.floor(nation.apPermille / 1000) : 0;

  const selectedNode: DirectiveNodeDef =
    tree.nodes.find((n) => n.id === selectedId) ??
    (dir.active ? tree.nodes.find((n) => n.id === dir.active!.id) : undefined) ??
    tree.nodes[0]!;
  const selSnap = dir.nodeStatuses[selectedNode.id] ?? { id: selectedNode.id, status: 'locked', blockReasonZh: null };

  // Compute branch header spans cleanly from node columns
  const branchSpans: Array<{ id: DirectiveBranchId; minCol: number; maxCol: number }> = [];
  for (const bId of ['economy', 'military', 'diplomacy'] as const) {
    const cols = tree.nodes.filter((n) => n.branch === bId).map((n) => n.col);
    if (cols.length > 0) {
      branchSpans.push({ id: bId, minCol: Math.min(...cols), maxCol: Math.max(...cols) });
    }
  }

  return (
    <div
      class="dir-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="F1 国家方略树"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div class="dir-sheet">
        <header class="dir-header">
          <div class="dir-title-block">
            <img class="dir-flag" src={getFlagDataUri(tag)} alt={info.nameZh} width={36} height={24} />
            <div>
              <div class="dir-title-row">
                <h2>{tree.titleZh}</h2>
                <span class="dir-code mono-num">DIRECTIVES // {tree.treeId}</span>
              </div>
              <div class="dir-subtitle mono-num">
                {info.nameZh} · 已签批 {dir.completedIds.length}/{tree.nodes.length} · 行政点 {apVal} AP（推进日耗 0.5 AP）
                {dir.bankedDays > 0 ? ` · 中止留存 ${dir.bankedDays} 天` : ''}
              </div>
            </div>
          </div>

          <div class="dir-active-pill-wrap">
            {dir.active ? (
              <div class="dir-active-status">
                <div class="dir-active-top">
                  <span>正在签批：{tree.nodes.find((n) => n.id === dir.active!.id)?.title ?? dir.active.id}</span>
                  <strong class="mono-num">
                    {dir.active.elapsedDays}/{dir.active.totalDays} 天
                  </strong>
                </div>
                <div class="dir-active-bar">
                  <div class="dir-active-fill" style={`width:${Math.round(dir.active.progressPermille / 10)}%`} />
                </div>
              </div>
            ) : (
              <div class="dir-idle-status">当前无签批方略 · 请于下方公文树点选启程</div>
            )}
          </div>

          <div class="dir-header-actions">
            <label class="dir-hist-toggle" title="关闭后各国 AI 按架空权重随机分叉">
              <input
                type="checkbox"
                checked={dir.historicalAi}
                onChange={(e) => actions.setHistoricalAi((e.target as HTMLInputElement).checked)}
              />
              <span>史实 AI</span>
            </label>
            <button
              type="button"
              class="staff-btn"
              onClick={() => {
                actions.openDirectiveModal(false);
                actions.toggleDrawer('directives');
              }}
              title="切换至右侧三槽政务法令与人力卷宗"
            >
              政务法令 ▸
            </button>
            <button type="button" class="dir-close-btn" onClick={onClose} title="关闭方略树 (Esc)">
              ×
            </button>
          </div>
        </header>

        <div class="dir-canvas-scroll">
          <div class="dir-canvas" style={`width:${geo.width}px;height:${geo.height}px;`}>
            {branchSpans.map((sp) => {
              const left = DIR_PAD_X + sp.minCol * DIR_COL_PITCH;
              const width = (sp.maxCol - sp.minCol) * DIR_COL_PITCH + DIR_CARD_W;
              return (
                <div
                  key={sp.id}
                  class={`dir-branch-band dir-branch-${sp.id}`}
                  style={`left:${left}px;width:${width}px;`}
                >
                  <span>{BRANCH_TITLES[sp.id]}</span>
                </div>
              );
            })}

            <svg class="dir-edges-svg" width={geo.width} height={geo.height} aria-hidden="true">
              {geo.edges.map((e) => {
                const srcDone = dir.nodeStatuses[e.fromId]?.status === 'completed';
                const dstStat = dir.nodeStatuses[e.toId]?.status;
                const cls =
                  srcDone && (dstStat === 'completed' || dstStat === 'active')
                    ? 'dir-edge is-done'
                    : srcDone
                      ? 'dir-edge is-open'
                      : 'dir-edge is-locked';
                return (
                  <path
                    key={e.key}
                    d={e.d}
                    class={`${cls}${e.isAnyOf ? ' is-anyof' : ''}`}
                    fill="none"
                  />
                );
              })}

              {geo.mutexLinks.map((m) => (
                <g key={m.key} class="dir-mutex-svg">
                  <line x1={m.x1 + 2} y1={m.y} x2={m.x2 - 2} y2={m.y} class="dir-mutex-line" />
                  <rect x={m.midX - 24} y={m.y - 10} width={48} height={20} rx={3} class="dir-mutex-pill-bg" />
                  <text x={m.midX} y={m.y + 4} text-anchor="middle" class="dir-mutex-pill-txt">
                    [!] 互斥
                  </text>
                </g>
              ))}
            </svg>

            {tree.nodes.map((node) => {
              const box = geo.boxes.get(node.id)!;
              const st = dir.nodeStatuses[node.id]?.status ?? 'locked';
              const isSel = selectedNode.id === node.id;
              const isAct = dir.active?.id === node.id;
              const isMutex = node.mutuallyExclusive.length > 0;
              const stampColor =
                st === 'completed' ? '#B83A2D' : st === 'active' ? '#9C6B1E' : st === 'available' ? '#2B2520' : '#7C7265';

              return (
                <button
                  key={node.id}
                  type="button"
                  class={`dir-node is-${st}${isSel ? ' is-selected' : ''}`}
                  style={`left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;`}
                  onClick={() => setSelectedId(node.id)}
                  onDblClick={() => {
                    if (st === 'available' && !dir.active) actions.startDirective(node.id);
                  }}
                >
                  <img
                    class="dir-node-stamp"
                    src={getDirectiveStampDataUri(node.icon, stampColor)}
                    alt=""
                    width={28}
                    height={28}
                  />
                  <div class="dir-node-text">
                    <div class="dir-node-title">{node.title}</div>
                    <div class="dir-node-meta mono-num">
                      <span>{node.days}天</span>
                      {st === 'completed' && <span class="dir-seal-mini">已签批</span>}
                      {st === 'active' && dir.active && (
                        <span class="dir-act-mini">{dir.active.elapsedDays}/{dir.active.totalDays}</span>
                      )}
                      {st === 'available' && <span class="dir-avail-mini">可签批</span>}
                      {st === 'excluded' && <span class="dir-excl-mini">已互斥</span>}
                    </div>
                  </div>
                  {isMutex && <span class="dir-mutex-badge" title="历史/架空互斥分叉">[!]</span>}
                  {isAct && dir.active && (
                    <div class="dir-node-prog">
                      <div style={`width:${Math.round(dir.active.progressPermille / 10)}%`} />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <DirectiveStandingBar
          completedCount={dir.completedIds.length}
          unlocked={dir.standingUnlocked}
          activeStandingId={dir.activeStandingId}
          onSelect={actions.setStandingDirective}
        />

        <footer class="dir-inspector">
          <div class="dir-insp-left">
            <div class="dir-insp-head">
              <strong>{selectedNode.title}</strong>
              <span class="dir-insp-days mono-num">耗时 {selectedNode.days} 天 · 日耗 0.5 AP</span>
              {selectedNode.mutuallyExclusive.length > 0 && (
                <span class="dir-insp-mutex">[!] 互斥战略路线</span>
              )}
            </div>
            <div class="dir-insp-effects">
              {selectedNode.effects.map((eff, i) => {
                const pv = formatEffectPreviewZh(eff, tag);
                return (
                  <span key={`${selectedNode.id}-${i}`} class={`dir-eff-chip tone-${pv.tone}`}>
                    {pv.text}
                  </span>
                );
              })}
              {selSnap.blockReasonZh && <span class="dir-eff-chip tone-neg">{selSnap.blockReasonZh}</span>}
            </div>
          </div>

          <div class="dir-insp-right">
            {selSnap.status === 'completed' ? (
              <span class="dir-done-stamp">✓ 已归档生效</span>
            ) : selSnap.status === 'active' ? (
              <button type="button" class="dir-act-btn is-abort" onClick={actions.cancelDirective}>
                中止方略（退还 50% 天数 · 不退 AP）
              </button>
            ) : (
              <button
                type="button"
                class="dir-act-btn"
                disabled={selSnap.status !== 'available' || dir.active !== null}
                title={dir.active ? '同一时刻只能签批 1 项国家方略' : (selSnap.blockReasonZh ?? '立即签批此方略')}
                onClick={() => actions.startDirective(selectedNode.id)}
              >
                {dir.active ? '已有推进中方略' : `签批方略 · ${selectedNode.days} 天`}
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
