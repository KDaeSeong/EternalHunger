'use client';

import { useMemo, useState } from 'react';
import { capturePregameChoices, describePregameChanges, buildPregameIndex, describeTeamPlan, STRATEGY_NOTES } from '../_lib/pregameBriefRuntime.js';
import { SQUAD_STRATEGIES, squadStrategy } from '../_lib/squadStrategyRuntime.js';
import { getSponsorTeamOptions } from '../_lib/simulationSponsorPerks.js';
import { LP_REWARD_BASE, LP_REWARD_PREDICTION_BONUS } from '../_lib/lpRewardRuntime';
import './simulationPregameBrief.css';

export function TeamPlan({ members, index, strategy, solo = false }) {
  const plan = describeTeamPlan(members, index);
  return <section className="eh-team-plan" aria-label={solo ? '개인 계획' : '팀 계획'}>
    {!solo && <p><strong>{plan.composition}</strong> · {STRATEGY_NOTES[strategy] || STRATEGY_NOTES.balanced}</p>}
    {plan.rows.map(row => <div key={row.id} className="eh-plan-member">
      <b>{row.name}</b> · {[row.role, row.weapon, row.range].filter(Boolean).join(' · ')}
      <span>{row.route}{row.target && ` · ${row.target} 목표`}</span>
    </div>)}
    {!solo && <>
      <p><b>재료 중복</b> {plan.overlap.length
        ? plan.overlap.map(item => `${item.name} ×${item.qty} (${item.users.join('·')})`).join(', ')
        : '현재 경로에 겹치는 재료 없음'}</p>
      {plan.split && <p>각자 장비 재료를 찾아 다른 지역에서 출발합니다.</p>}
      <p><b>합류 후보</b> {plan.rally ? `${plan.rally.zone} · ${plan.rally.reason}` : '경로 확인 후 결정'}</p>
      <small>재료는 팀 전체 필요량입니다. 재고·적·금지구역에 따라 실제 이동과 합류 지점이 바뀝니다.</small>
    </>}
  </section>;
}

function describeSponsor({ evaluationMode, replayMode, guestMode, gameplayPerks, withoutPerks, sponsorTeamId, survivors }) {
  if (replayMode) return '기록에 담긴 조건으로 재생 · 새 특전 없음';
  if (evaluationMode || guestMode) return '계정 특전 없음';
  const options = getSponsorTeamOptions(survivors);
  const team = options.find(row => row.teamId === sponsorTeamId) || options[0];
  const selected = team?.teamName || '미정';
  if (withoutPerks) return `${selected} · 이번 경기 특전 제외`;
  if (gameplayPerks?.status === 'error') return `${selected} · 경기 설정에서 다시 불러오기 또는 특전 없이 시작 선택`;
  if (gameplayPerks?.status !== 'ready') return `${selected} · 계정 특전 확인 중`;
  const perks = (gameplayPerks.products || []).filter(product => product.gameSlug === 'eternal-hunger'
    && gameplayPerks.equippedCodes?.includes(product.code)).map(product => product.name);
  return `${selected} · ${perks.join(', ') || '장착한 경기 특전 없음'}`;
}

export default function SimulationPregameBrief(props) {
  const { activeMap, teams, observedTeamId, onTeamChange, survivors, matchMode, settings,
    characterSkillsEnabled, runSeed, participantSelectionMode, publicItems,
    draftMode, guestMode, evaluationMode, replayMode, devRunTainted,
    startBlocked, startBlockedText, winnerPredictionId } = props;
  const now = capturePregameChoices(props);
  const [initial] = useState(() => now);
  const changes = describePregameChanges(initial, now);
  const index = useMemo(() => buildPregameIndex(activeMap, publicItems), [activeMap, publicItems]);
  const solo = matchMode === 'solo';
  const watched = teams.find(team => team.id === observedTeamId) || teams[0];
  const strategy = squadStrategy(watched?.members[0]);
  const predicted = survivors.find(actor => winnerPredictionId && String(actor._id || actor.id) === winnerPredictionId);
  const excluded = replayMode || guestMode || evaluationMode || devRunTainted;
  const mode = replayMode ? '기록 재생' : draftMode ? '변경 경기' : evaluationMode ? '평가판' : guestMode ? '손님' : '계정';
  const composition = replayMode ? '기록 고정' : draftMode ? '기록에서 변경' : evaluationMode ? '평가용 편성'
    : participantSelectionMode === 'custom' ? '직접 편성' : participantSelectionMode === 'preset' ? '저장 편성' : '무작위 편성';
  return <details className="eh-pregame-brief" name="simulation-tools"
    onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.currentTarget.open = false;
      event.currentTarget.querySelector('summary')?.focus();
    }}>
    <summary>{replayMode ? '재생 조건' : '첫 경기 안내'}<span>{watched?.name} · {solo ? '솔로' : SQUAD_STRATEGIES[strategy]}</span></summary>
    <section className="eh-pregame-body" aria-label="시작 조건 요약">
      {!replayMode && <ol className="eh-start-guide">
        <li>{evaluationMode && !draftMode ? '평가 시작' : '경기 설정에서 편성 또는 바로 시작'}</li>
        <li>{solo ? '관전 대원 선택' : '관전 팀 선택'}</li>
        <li>{solo ? '장비·전투 확인' : '합류·전투 확인'}</li>
        <li>결과에서 조건을 바꿔 비교</li>
      </ol>}
      {startBlocked && <p role="alert">{startBlockedText} · 경기 설정에서 명단을 다시 편성해 주세요.</p>}
      <strong>{mode} · {composition} · {survivors.length}명{!solo && ` · ${teams.length}팀`} · 자율 생존 경기</strong>
      <p>마지막까지 남은 {solo ? '대원' : '팀'}이 승리합니다. {solo ? '팀 전술·동료 구조는 적용되지 않습니다.' : '전술은 선택 순서에만 영향을 줍니다.'}</p>
      <dl>
        <dt>경기 조건</dt><dd>{activeMap?.name || '지도 준비 중'} · {settings?.rulesetId || '기본 규칙'} · 스킬 {characterSkillsEnabled ? '켬' : '끔'} · 시드 {runSeed ?? '자동'}</dd>
        <dt>준비 중 변경</dt><dd>{changes.join(', ') || '없음'}</dd>
        <dt>관전</dt><dd><select value={watched?.id || ''} aria-label="관전할 대상" onChange={event => onTeamChange?.(event.target.value)}>
          {teams.map((team, i) => <option key={team.id} value={team.id}>
            {solo ? `${i + 1}번 · ${team.name}` : `${team.name} · ${SQUAD_STRATEGIES[squadStrategy(team.members[0])]} · ${team.members.map(actor => actor.name).join(', ')}`}
          </option>)}
        </select></dd>
        <dt>후원</dt><dd>{describeSponsor(props)}</dd>
        <dt>승자 예측</dt><dd>{replayMode || evaluationMode ? '제외' : predicted ? [predicted.name, !solo && predicted.teamName].filter(Boolean).join(' · ') : '예측 안 함'}</dd>
        <dt>계정 보상</dt><dd>{excluded ? '지급 없음' : `저장 성공 시 ${LP_REWARD_BASE}LP · 예측 적중 시 +${LP_REWARD_PREDICTION_BONUS}LP · 서버 확인`}</dd>
      </dl>
      {!solo && <p>팀 전술 · {teams.map(team => `${team.name} ${SQUAD_STRATEGIES[squadStrategy(team.members[0])]}`).join(' / ')}</p>}
      {watched && <TeamPlan members={watched.members} strategy={strategy} index={index} solo={solo} />}
      <small>출발지와 초반 경로는 장비 목표에 따라 자동 배정됩니다. 직접 지정한 장비는 해당 장비를 확보해야 합니다.</small>
      {draftMode && <p>변경한 편성·캐릭터·경기 방식·스킬 설정은 이 경기에만 적용됩니다.</p>}
    </section>
  </details>;
}
