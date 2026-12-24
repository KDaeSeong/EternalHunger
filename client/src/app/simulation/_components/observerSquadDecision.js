import { getCombatSpaceId, shareCombatSpace } from '../../../utils/combatSpaceLogic.js';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import { canMoveByStatus, getForcedControlEffect } from '../../../utils/statusLogic.js';
import { squadDecisionLabel, squadMotionLabel } from '../_lib/squadDecisionDisplay.js';
import { formatClock } from '../_lib/simulationFormattingRuntime.js';

const kinds = new Set(['team_strike', 'skill_cast', 'skill', 'skill_cancel', 'team_cover']);
const active = actor => actor?.hp > 0 && !isDimensionRiftDefeated(actor);

// Work on the selected team's journal, not the full match. Keep this separate
// from the pace cues so presentation cannot change director timing.
export function orderSquadDecisions(rows, memberIds) {
  return rows.filter(({ event }) => kinds.has(event.kind) && memberIds.has(String(event.who)))
    .sort((a, b) => a.sec - b.sec || a.index - b.index);
}

function liveMovement(living, actors) {
  for (const actor of living) {
    const motion = actor._spatialMotion;
    const label = squadMotionLabel(motion);
    if (!label || !active(actor) || actor._pendingCharacterCast || !canMoveByStatus(actor)
        || getForcedControlEffect(actor) || actor.zoneId !== motion.zoneId
        || motion.combatSpaceId !== getCombatSpaceId(actor)) continue;
    const local = other => active(other) && actor.zoneId === other.zoneId && shareCombatSpace(actor, other);
    const target = actors.get(String(motion.targetId));
    if (!local(target)) continue;
    const guarding = motion.reason === 'approach' && motion.squadReason === 'guard_rear';
    const guard = guarding && actors.get(String(motion.guardId));
    if (guarding && !local(guard)) continue;
    const detail = guard ? guard.name + ' 쪽으로 접근한 ' + target.name + ' 견제' : target.name;
    return { label, text: actor.name + ' → ' + detail, clock: '이동 계획' };
  }
  return null;
}

export function describeSquadDecision({ rows, actors, living, matchSec, isGameOver }) {
  if (isGameOver || !Number.isFinite(matchSec)) return null;
  const motion = liveMovement(living, actors);
  if (motion) return motion;
  const name = id => actors.get(String(id))?.name;
  const ended = new Set();
  for (let i = rows.length - 1; i >= 0; i--) {
    const { event: e, sec } = rows[i];
    if (sec > matchSec) continue;
    if (matchSec - sec > 5) break;
    const who = name(e.who);
    if (!who) continue;
    const show = (label, text) => ({ label, text, clock: formatClock(sec) });
    if (e.kind === 'team_cover') {
      const helpers = e.helpers?.map(name).filter(Boolean);
      if (helpers?.length) return show('퇴로 엄호', helpers.join('·') + ' → ' + who);
      continue;
    }
    if (e.castId && (e.kind === 'skill_cancel' || e.kind === 'skill')) ended.add(e.castId);
    const target = name(e.targetId);
    if (!target) continue;
    const label = squadDecisionLabel(e);
    const pair = who + ' → ' + target;
    if (e.kind === 'skill_cancel') {
      return show('시전 취소', pair + ' · ' + (e.skill || '스킬') + ' · ' + ({
        dead: '시전자 사망', target_dead: '대상 사망', status: '행동 제한',
        out_of_range: '사거리 이탈', out_of_sight: '시야 이탈', target_moved: '대상 이동',
        moved: '지역 이동', combat_space: '전장 변경', hunt_end: '사냥 종료',
      }[e.reason] || '시전 조건 해제'));
    }
    if (e.kind === 'skill' && e.heal > 0 && e.who !== e.targetId) {
      return show(label || '아군 치유', pair + ' · 실제 회복 ' + e.heal);
    }
    if (!label) continue;
    const old = e.previousFocusId !== e.targetId && name(e.previousFocusId);
    const change = old ? ' · 이전 표적 ' + old : '';
    if (e.kind === 'team_strike') return show(label, pair + change + ' · HP 감소 ' + e.damage);
    if (e.kind === 'skill_cast') {
      if (ended.has(e.castId) || !(e.releaseAtSec > matchSec)) continue;
      const danger = e.supportThreat?.estimatedDamage;
      return show(label, pair + ' · ' + e.skill + ' 시전 중' + (danger > 0 ? ' · 예상 피해 ' + Math.round(danger) : change));
    }
    if (e.kind === 'skill') return show(label, pair + ' · ' + e.skill + ' 발동' + change);
  }
  return null;
}
