import { getDirectiveStampDataUri } from '../../assets/icons/directiveStamps';
import { STANDING_DIRECTIVES } from '../../sim/data/directives1936';
import { STANDING_UNLOCK_THRESHOLD } from '../../sim/systems/directiveTypes';

interface Props {
  completedCount: number;
  unlocked: boolean;
  activeStandingId: string | null;
  onSelect: (standingId: string | null) => void;
}

export function DirectiveStandingBar({ completedCount, unlocked, activeStandingId, onSelect }: Props) {
  return (
    <section class="dir-standing-bar" aria-label="常设方略栏">
      <div class="dir-standing-head">
        <div class="dir-standing-title">
          <strong>常设方略</strong>
          <span class="dir-standing-badge mono-num">
            {unlocked
              ? '已解锁 · 不限时长持续生效'
              : `完成 ${completedCount}/${STANDING_UNLOCK_THRESHOLD} 项方略解锁`}
          </span>
        </div>
        {unlocked && activeStandingId && (
          <button
            type="button"
            class="dir-standing-clear"
            onClick={() => onSelect(null)}
          >
            停用常设
          </button>
        )}
      </div>

      <div class="dir-standing-grid">
        {STANDING_DIRECTIVES.map((st) => {
          const isActive = activeStandingId === st.id;
          const accent = isActive ? '#B83A2D' : unlocked ? '#2B2520' : '#7B7062';
          return (
            <button
              key={st.id}
              type="button"
              class={`dir-standing-card${isActive ? ' is-active' : unlocked ? ' is-open' : ' is-locked'}`}
              disabled={!unlocked}
              title={
                unlocked
                  ? `${st.title}：${st.summaryZh}${st.noteZh ? `（${st.noteZh}）` : ''}`
                  : `需先完成至少 ${STANDING_UNLOCK_THRESHOLD} 项国家方略方可启用`
              }
              onClick={() => {
                if (unlocked) onSelect(isActive ? null : st.id);
              }}
            >
              <img
                class="dir-standing-icon"
                src={getDirectiveStampDataUri(st.icon, accent)}
                alt=""
                width={24}
                height={24}
              />
              <div class="dir-standing-meta">
                <div class="dir-standing-row">
                  <span class="dir-standing-name">{st.title}</span>
                  {isActive && <span class="dir-standing-pill">生效中</span>}
                  {!isActive && st.noteZh && <span class="dir-standing-soon">{st.noteZh}</span>}
                </div>
                <div class="dir-standing-desc">{st.summaryZh}</div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
