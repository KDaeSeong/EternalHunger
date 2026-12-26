// A label describes an observed choice. It never supplies an AI decision.
const focusLabels = {
  focus_fire: '집중 공격', finish_switch: '마무리로 전환',
  protected_switch: '보호받는 표적 변경', range_fallback: '사거리 안 표적으로 전환',
};

export function squadDecisionLabel(event) {
  if (event.reason === 'taunted_target') return '';
  if (event.aiReason === 'preemptive_heal') return '선제 치유';
  if (event.aiReason === 'recent_wound') return '피격 직후 치유';
  if (event.aiReason === 'revival_aid') return '부활 후 동료 치료';
  if (event.afterBattle && event.kind === 'skill_cast') return '교전 후 동료 치료';
  if (event.aiReason === 'ally_shield') return '아군 보호막 지원';
  if (event.aiReason === 'ally_intercept') return '아군을 노리는 적 제어';
  if (event.aiReason === 'ally_control') return '아군 제어기 연계';
  const key = event.focusReason || (event.reason === 'focus_fire' ? 'focus_fire' : '');
  return Object.hasOwn(focusLabels, key) ? focusLabels[key] : '';
}

export function squadMotionLabel(motion) {
  if (motion?.reason === 'battle_line') {
    if (motion.squadReason === 'front_cover') return '후열 앞에서 전열 정비';
    if (motion.squadReason === 'rear_spacing') return '전열 뒤에서 사격 거리 확보';
    if (motion.squadReason === 'support_spacing') return '지원 사거리를 유지하며 이동';
  }
  if (motion?.reason === 'keep_distance') return '공격 후 거리 확보';
  if (motion?.reason === 'assist_position') return '치유 사거리로 접근';
  if (motion?.reason === 'approach') {
    if (motion.squadReason === 'guard_rear') return '후열 보호';
    if (motion.squadReason === 'avoid_crossfire') return '다른 팀의 공격 범위를 피해 추격';
    if (motion.squadReason === 'close_on_mark') return '집중 표적에 접근';
  }
  return '';
}
