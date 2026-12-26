import { getActorGrowthObservation } from '../_lib/growthObservationRuntime.js';
import { describeObserverReason } from '../_lib/teamObserverRuntime.js';
import { getTeamSurvivalContext, getTeamSurvivalStates } from '../_lib/teamSurvivalObservationRuntime.js';
import { describeTeamRegroupDecision } from '../_lib/teamRegroupRuntime.js';
import { formatClock } from '../_lib/simulationFormattingRuntime.js';
import { getCombatSpaceId, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';
import { latestCue } from './observerPace.js';

const idOf = actor => String(actor._id || actor.id);
const named = actor => actor.name || idOf(actor);

function currentPlan({ living, objectives, endgame, zoneName, matchSec, contact, rows, observedMembers,
  publicItems, forbiddenIds, fieldResources, ruleset }) {
  if (endgame?.stage === 'closed') return '전 구역 폐쇄 · 마지막 생존 경쟁';
  if (endgame?.stage === 'final') return `마지막 안전구역 · ${zoneName(endgame.finalZoneId)}`;
  if (endgame?.stage === 'approach') return '최종 안전구역 축소에 대비';
  const fight = latestCue(rows, matchSec, 3, event => event.kind === 'battle');
  if (fight && living.some(actor => actor.zoneId === fight.event.zoneId)) {
    return `${zoneName(fight.event.zoneId)} 교전 대응`;
  }
  const shared = objectives.reduce((best, item) =>
    !best || item.members.length > best.members.length ? item : best, null);
  if (shared) {
    const owner = shared.members.length > 1 ? `${shared.members.length}명 공동` : shared.members[0];
    return `${owner} · ${shared.label} → ${shared.zone}`;
  }
  const regroup = living.find(actor => {
    const plan = actor._teamRegroup;
    return plan && plan.at?.sec <= matchSec && getCombatSpaceId(actor) === plan.combatSpaceId
      && ['joining', 'waiting', 'enemy_path', 'forbidden_path', 'rotation_wait', 'growth_wait'].includes(plan.status);
  });
  if (regroup) {
    const plan = regroup._teamRegroup;
    const reason = describeTeamRegroupDecision(plan, zoneName).split(' · ')[0];
    if (reason) return `${named(regroup)} · ${reason}${plan.targetZoneId ? ' → ' + zoneName(plan.targetZoneId) : ''}`;
  }
  const hunter = living.find(actor => actor._wildlifeHunt?.target?.name);
  if (hunter) return `${named(hunter)} · ${hunter._wildlifeHunt.target.name} 사냥`;
  for (const actor of living) {
    if (getCombatSpaceId(actor) !== WORLD_COMBAT_SPACE || !actor._growthPlan?.targetName) continue;
    // A plan may still be present on a frame where the target was already obtained.
    const growth = observedMembers ? observedMembers.find(row => row.id === idOf(actor))?.growth
      : getActorGrowthObservation(actor, publicItems || [], { forbiddenIds, fieldResources, zoneName, ruleset });
    if (growth?.targetName) return `${named(actor)} · ${growth.targetName} 준비`;
  }
  if (contact?.visible) return `${contact.zone} · 적과 조우`;
  return '다음 목표 탐색';
}

export function describeObserverGoal({ roster, living, rows, matchSec, day, phase, isGameOver, settings,
  zoneName = String, endgame, objectives = [], survivors, dead, contact, observedMembers,
  publicItems, forbiddenIds, fieldResources, ruleset }) {
  const { team, teams } = roster;
  if (isGameOver) return { title: '경기 종료', reason: `팀 생존 ${team.alive}/${team.members.length} · 남은 팀 ${teams.filter(t => t.alive).length}` };
  if (!living.length) {
    const state = getTeamSurvivalStates({ survivors, dead, ...getTeamSurvivalContext(settings, day, phase) })
      .find(row => row.teamId === team.id);
    if (state?.status === 'revival_pending') return { title: '전멸 · 부활 대기', reason: `전멸 보호 적용 ${state.protectedCount}명` };
    return { title: state?.status === 'eliminated' ? '팀 최종 탈락' : '현재 전원 사망', reason: '다른 생존 팀으로 관전을 전환할 수 있습니다.' };
  }

  const members = new Map(living.map(actor => [idOf(actor), actor]));
  const move = latestCue(rows, matchSec, 18, e => e.kind === 'move' && members.has(String(e.who)) && e.from && e.to && e.from !== e.to);
  let reason = '최근 이동 기록 없음';
  if (move) {
    const { event: e, sec } = move;
    const route = `${zoneName(e.from)} → ${zoneName(e.to)}`;
    // The historical move is distinct from the current objective, which can disappear mid-route.
    const why = describeObserverReason(e).split(' · ')[0];
    reason = `${formatClock(sec)} ${named(members.get(String(e.who)))} · ${route} · ${why}`;
  } else {
    const decision = latestCue(rows, matchSec, 10, e => members.has(String(e.who))
      && (e.kind === 'team_decision' || e.kind === 'growth_plan' || e.kind === 'retreat'));
    if (decision) reason = `${formatClock(decision.sec)} 판단 · ${describeObserverReason(decision.event).split(' · ')[0]}`;
  }
  const title = currentPlan({ living, objectives, endgame, zoneName, matchSec, contact, rows, observedMembers,
    publicItems, forbiddenIds, fieldResources, ruleset });
  const rally = living.map(actor => actor._teamRegroup?.rallyWindow).find(window =>
    window && !window.reason && window.issuedAtSec <= matchSec && matchSec < window.expectedAtSec
    && matchSec <= window.deadlineSec && !forbiddenIds?.has?.(window.targetZoneId)
    && !forbiddenIds?.includes?.(window.targetZoneId)
    && window.arrivals?.some(leg => members.has(leg.who) && members.get(leg.who).zoneId !== window.targetZoneId));
  if (rally && !['approach', 'final', 'closed'].includes(endgame?.stage) && !contact?.imminent) {
    reason = `합류 예상 ${formatClock(rally.expectedAtSec)} · ${zoneName(rally.targetZoneId)} / ${reason}`;
  }
  return { title, reason };
}
