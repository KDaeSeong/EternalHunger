// 이 경로는 브라우저의 경기 보고만 받는다. 경쟁 기록 인증은 별도 경로가 마련될 때까지 비활성 상태다.
const RECORD_NOTICE = '브라우저에서 보고한 개인 플레이 기록입니다. 검증된 경쟁 순위는 제공하지 않습니다.';

function simulationRecordPolicy(context = {}) {
  const exclusion = context.devRunTainted ? 'manual'
    : context.replayMode || context.restart ? 'replay'
      : context.evaluationMode ? 'evaluation'
        : context.guestMode ? 'guest'
          : !context.winnerId ? 'no_winner' : '';
  const personal = !exclusion;
  const reward = personal && context.participantCount >= 2;
  return {
    personal, achievements: personal, reward, competitive: false, trustedOutcome: false,
    reason: exclusion || (reward ? 'client_reported' : 'too_few_participants'),
  };
}

const SIMULATION_RECORD_CASES = [
  ['계정 경기 · 기본 규칙', {}],
  ['계정 경기 · 후원 적용', { sponsored: true }],
  ['계정 경기 · 조건 변경', { modified: true }],
  ['계정 경기 · 참가자 1명', { participantCount: 1 }],
  ['전원 탈락', { winnerId: '' }],
  ['손님', { guestMode: true }],
  ['개발자 도구로 조작', { devRunTainted: true }],
  ['동일 재경기 · 중단 후 재시작', { replayMode: true }],
  ['평가용 경기', { evaluationMode: true }],
].map(([label, options]) => ({ label, ...simulationRecordPolicy({ participantCount: 2, winnerId: 'winner', ...options }) }));

module.exports = { RECORD_NOTICE, SIMULATION_RECORD_CASES, simulationRecordPolicy };
