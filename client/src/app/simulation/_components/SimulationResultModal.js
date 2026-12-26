'use client';

import Image from 'next/image';
import SimulationReview from './SimulationReview';
import SimulationRecordPanel from './SimulationRecordPanel';
import SimulationWatchedOutcome from './SimulationWatchedOutcome';
import { useAuthUser } from '../../../utils/client-auth';
import { resolveCosmeticPerks } from '../../../utils/cosmeticPerks';
import '../../../styles/PerkCosmetics.css';
import { buildErBehaviorModifier } from '../../../utils/erMeta';
import GameActionIcon from '../../games/_components/GameActionIcon';
import { formatClock } from '../_lib/simulationFormattingRuntime';
import { describeDimensionRiftMatchClosure } from '../_lib/dimensionRiftRewardPresentation.js';

function saveLabel(value) {
  if (value === 'success') return '완료';
  if (value === 'local') return '로컬 완료';
  if (value === 'error') return '실패';
  if (value === 'unverified') return '미검증';
  if (value === 'skipped_devtools') return '개발자 도구 제외';
  if (value === 'skipped') return '건너뜀';
  return '대기';
}

function compactText(value) {
  return String(value || '').trim();
}

function DetailRow({ label, children }) {
  if (!children) return null;
  return (
    <div className="result-detail-row">
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  );
}

export default function SimulationResultModal({
  review,
  open,
  gameEndReason,
  winner,
  resultSummary,
  specialSourceSummary,
  gainSourceSummary,
  creditSourceSummary,
  gainDetailSummary,
  runSupportSummary,
  runActionSummary,
  runProgressSummary,
  objectiveSummary,
  topRankedCharacters,
  killCounts,
  assistCounts,
  onExportBattleLog,
  replayStatus,
  onObserverReportTargetChange,
  onRetryReplaySave,
  canReplayCurrent,
  onReplayCurrent,
  canVariantCurrent,
  onVariantCurrent,
  evaluationMode = false,
  canOpenEvaluation = false,
  onOpenEvaluation,
  onClose,
}) {
  const cosmetics = resolveCosmeticPerks(useAuthUser());
  const frameClass = cosmetics.portraitFrame ? `perk-frame--${cosmetics.portraitFrame.value}` : '';
  if (!open) return null;

  const ranked = Array.isArray(topRankedCharacters) ? topRankedCharacters.slice(0, 3) : [];
  const winnerKills = winner?._id ? (killCounts?.[winner._id] || 0) : (resultSummary?.myKills || 0);
  const winnerAssists = winner?._id ? (assistCounts?.[winner._id] || 0) : (resultSummary?.myAssists || 0);
  const winnerTeam = resultSummary?.winnerTeam || null;
  const winnerTeamMembers = Array.isArray(winnerTeam?.members) ? winnerTeam.members : [];
  const winnerTeamRosterNames = Array.isArray(winnerTeam?.rosterNames) && winnerTeam.rosterNames.length
    ? winnerTeam.rosterNames.map((name) => String(name || '').trim()).filter(Boolean)
    : winnerTeamMembers.map((m) => String(m?.name || '').trim()).filter(Boolean);
  const winnerTeamAliveCount = Math.max(0, Number(winnerTeam?.aliveCount ?? winnerTeamMembers.length ?? 0));
  const winnerTeamOriginalSize = Math.max(
    winnerTeamAliveCount,
    Number(winnerTeam?.originalSize ?? winnerTeamRosterNames.length ?? winnerTeamMembers.length ?? 0)
  );
  const winnerTeamCapacity = Math.max(
    winnerTeamOriginalSize,
    Number(winnerTeam?.capacity ?? resultSummary?.teamSize ?? winnerTeamOriginalSize)
  );
  const winnerTeamMissingCount = Math.max(0, Number(winnerTeam?.missingCount ?? (winnerTeamOriginalSize - winnerTeamAliveCount)));
  const matchMode = String(resultSummary?.matchMode || '').toLowerCase();
  const isSoloMatch = matchMode === 'solo';
  const hasAssistStats = !isSoloMatch && Object.keys(assistCounts || {}).length > 0;
  const matchModeText = isSoloMatch
    ? `솔로 · ${resultSummary?.participantsCount || 0}명 / ${resultSummary?.teamCount || 0}팀`
    : `스쿼드 · ${resultSummary?.participantsCount || 0}명 / ${resultSummary?.teamCount || 0}팀 · 팀당 ${resultSummary?.teamSize || 3}명`;
  const winnerTeamStatusText = !isSoloMatch && winnerTeam
    ? [
      `생존 ${winnerTeamAliveCount}/${winnerTeamOriginalSize}`,
      winnerTeamCapacity > winnerTeamOriginalSize ? `정원 ${winnerTeamCapacity}` : '',
      winnerTeamMissingCount > 0 ? `탈락 ${winnerTeamMissingCount}명` : '전원 생존',
    ].filter(Boolean).join(' · ')
    : '';
  const winnerTeamRosterText = !isSoloMatch
    ? compactText(winnerTeamRosterNames.join(', '))
    : '';
  const winnerLine = winner
    ? (isSoloMatch ? '최후의 1인! 생존을 축하합니다.' : `${winnerTeam?.teamName || '우승 팀'} 생존을 축하합니다. ${winnerTeamStatusText}`)
    : '이번 경기에는 생존자가 남지 않았습니다.';
  const ending = resultSummary?.ending;
  const riftEndingLine = describeDimensionRiftMatchClosure(ending?.dimensionRifts);
  const endingLine = ending
    ? `${formatClock(ending.atSec)} · ${ending.outcome === 'no_survivors' ? '전원 탈락 · 우승 팀 없음' : '최후의 팀 생존'}${ending.causeName ? ` · 마지막 탈락: ${ending.causeName}` : ''}`
    : '';
  const winnerGroupLabel = isSoloMatch ? '최후 생존자' : '우승 생존자';
  const winnerGroupText = isSoloMatch
    ? compactText(winner?.name)
    : compactText(winnerTeamMembers.map((m) => m?.name).filter(Boolean).join(', '));
  const topKillLeader = resultSummary?.topKillLeader || null;
  const saveStatus = resultSummary?.saveStatus || {};
  const userProgress = resultSummary?.userProgress || null;
  const rewardBreakdown = resultSummary
    ? [
      Number(resultSummary?.rewardBaseLP || 0) > 0 ? `기본 ${Number(resultSummary.rewardBaseLP || 0)} LP` : '',
      Number(resultSummary?.rewardPredictionBonusLP || 0) > 0 ? `예측 성공 ${Number(resultSummary.rewardPredictionBonusLP || 0)} LP` : '',
    ].filter(Boolean).join(' + ') || '보상 없음'
    : '';
  const prediction = resultSummary?.winnerPrediction || null;
  const predictionText = prediction?.predictedId
    ? `${prediction.predictedName || '선택한 참가자'} · ${prediction.correct ? '성공' : '실패'}`
    : '예측 안 함';
  const winnerEr = winner ? buildErBehaviorModifier(winner) : null;
  const winnerErText = winnerEr
    ? [
      winnerEr.role,
      winnerEr.weaponType,
      winnerEr.masteryLevel ? `숙련 Lv.${winnerEr.masteryLevel}` : '',
      winnerEr.traitName,
      winnerEr.weaponSkill,
      winnerEr.signatureName,
    ].map((x) => String(x || '').trim()).filter(Boolean).join(' / ')
    : '';

  const detailCount = [
    specialSourceSummary,
    gainSourceSummary,
    creditSourceSummary,
    gainDetailSummary,
    resultSummary?.devRunTainted ? 'devtools' : '',
    matchModeText,
    rewardBreakdown,
    predictionText,
    winnerTeamStatusText,
    winnerTeamRosterText,
    objectiveSummary?.line,
    objectiveSummary?.detailLine,
    runSupportSummary?.line,
    runSupportSummary?.combatLine,
    runActionSummary?.line,
    runActionSummary?.chaseLine,
  ].filter(Boolean).length;

  return (
    <div className="result-modal-overlay">
      <div className="result-modal">
        {gameEndReason?.type === 'timelimit6night' ? (
          <div className="result-alert">타임리밋 종료: 6일차 밤 도달</div>
        ) : null}
        {resultSummary?.devRunTainted ? (
          <div className="result-alert">개발자 도구 조작 감지: 명예의 전당 기록과 보상 지급에서 제외됩니다.</div>
        ) : null}

        <section className={`result-hero ${winner && cosmetics.victoryEffect ? `perk-victory--${cosmetics.victoryEffect.value}` : ''}`}>
          {winner ? (
            <Image
              src={winner.previewImage || '/Images/default_image.svg'}
              alt=""
              width={86}
              height={86}
              aria-hidden="true"
              className={`winner-img ${frameClass}`}
              unoptimized
            />
          ) : null}
          <div className="result-hero-copy">
            <div className="result-kicker">게임 종료</div>
            <h1>{winner ? winner.name : '생존자 없음'}</h1>
            {cosmetics.title || cosmetics.badges.length ? <div className="result-viewer-cosmetics" aria-label="관전자 치장">
              <span>관전자 치장</span>
              {cosmetics.title ? <span className="perk-title">{cosmetics.title.name}</span> : null}
              {cosmetics.badges.length ? <span className="perk-badges">{cosmetics.badges.map((badge) => <span className="perk-badge" key={badge.code}>{badge.name}</span>)}</span> : null}
            </div> : null}
            <p>{winnerLine}</p>
            {endingLine ? <p>{endingLine}</p> : null}
            {riftEndingLine ? <p>{riftEndingLine}</p> : null}
          </div>
        </section>

        {replayStatus ? <section className="sim-replay-result" aria-label="동일 재경기 결과">
          <p role="status">{replayStatus.text}</p>
          {onObserverReportTargetChange ? (
            <div ref={onObserverReportTargetChange} className="result-observer-performance-slot" data-testid="observer-performance-result-slot" />
          ) : null}
          {replayStatus.canRetrySave ? <button type="button" onClick={onRetryReplaySave}>보관 다시 시도</button> : null}
          {canReplayCurrent ? <button type="button" onClick={onReplayCurrent}>동일 조건으로 재경기</button> : null}
          {canVariantCurrent ? <button type="button" onClick={onVariantCurrent}>편성·전략 바꿔 새 경기</button> : null}
        </section> : null}

        {review && <SimulationWatchedOutcome {...review} />}

        {evaluationMode ? <section className="sim-evaluation-result-callout" aria-label="5분 평가 다음 단계">
          <strong>경기 관찰이 끝났습니다.</strong>
          <p>추측으로 채우지 말고, 실제로 이해하거나 느낀 항목만 기록하세요. 미관측 항목은 비워 둘 수 있습니다.</p>
          <button type="button" onClick={onOpenEvaluation} disabled={!canOpenEvaluation}>
            {canOpenEvaluation ? '5분 평가 작성' : '완주 기록 준비 중…'}
          </button>
        </section> : null}

        {resultSummary ? (
          <section className="result-core">
            <div className="result-core-grid">
              <div>
                <span>참가자</span>
                <strong>{resultSummary.participantsCount || 0}명</strong>
              </div>
              <div>
                <span>LP 보상</span>
                <strong>LP {resultSummary.rewardLP || 0}</strong>
              </div>
              {!isSoloMatch && winnerTeamStatusText ? (
                <div>
                  <span>우승 팀 상태</span>
                  <strong>{winnerTeamStatusText}</strong>
                </div>
              ) : null}
              <div>
                <span>대표 K/A</span>
                <strong>{hasAssistStats ? `${winnerKills} / ${winnerAssists}` : winnerKills}</strong>
              </div>
              <div>
                <span>최다 킬</span>
                <strong>{topKillLeader ? `${topKillLeader.name} ${topKillLeader.kills || 0}킬` : '-'}</strong>
              </div>
            </div>

            {review && <SimulationReview {...review} />}
            <details className="result-details">
              <summary>상세 통계 {detailCount ? `(${detailCount})` : ''}</summary>
              <div className="result-detail-grid">
                <DetailRow label="저장 상태">
                  명예의 전당 {saveLabel(saveStatus.hallOfFame)} / 유저 전적 {saveLabel(saveStatus.userStats)}
                </DetailRow>
                <DetailRow label="로컬 완주 기록">{saveLabel(saveStatus.localRun)}</DetailRow>
                {resultSummary?.devRunTainted ? (
                  <DetailRow label="개발자 도구">명예의 전당/보상 제외</DetailRow>
                ) : null}
                {userProgress ? (
                  <DetailRow label="누적 전적">
                    {userProgress.statistics?.totalGames || 0}전 / {userProgress.statistics?.totalWins || 0}승 / {userProgress.statistics?.totalKills || 0}킬 · LP {userProgress.lp || 0} · 크레딧 {userProgress.credits || 0}
                  </DetailRow>
                ) : null}
                <DetailRow label="매치 모드">{compactText(matchModeText)}</DetailRow>
                <DetailRow label="LP 보상 내역">{compactText(rewardBreakdown)}</DetailRow>
                <DetailRow label="승자 예측">{compactText(predictionText)}</DetailRow>
                <DetailRow label="우승자 ER 프로필">{compactText(winnerErText)}</DetailRow>
                <DetailRow label={winnerGroupLabel}>
                  {winnerGroupText}
                </DetailRow>
                <DetailRow label="우승 팀 상태">{compactText(winnerTeamStatusText)}</DetailRow>
                <DetailRow label="원래 팀원">{compactText(winnerTeamRosterText)}</DetailRow>
                <DetailRow label="오브젝트">{compactText(objectiveSummary?.line)}</DetailRow>
                <DetailRow label="오브젝트 상세">{compactText(objectiveSummary?.detailLine)}</DetailRow>
                <DetailRow label="특수 보상">{compactText(specialSourceSummary)}</DetailRow>
                <DetailRow label="아이템 획득">{compactText(gainSourceSummary)}</DetailRow>
                <DetailRow label="레시피 제작">{`${Number(runProgressSummary?.craftCount || 0)}회 · 시작 장비 지급 제외`}</DetailRow>
                <DetailRow label="크레딧 획득">{compactText(creditSourceSummary)}</DetailRow>
                <DetailRow label="획득 상세">{compactText(gainDetailSummary)}</DetailRow>
                <DetailRow label="사용/상태">{compactText(runSupportSummary?.line)}</DetailRow>
                <DetailRow label="ER 전투 기여">{compactText(runSupportSummary?.combatLine)}</DetailRow>
                <DetailRow label="주요 전술 스킬">{compactText(runSupportSummary?.topTacticalSkills)}</DetailRow>
                <DetailRow label="주요 무기 스킬">{compactText(runSupportSummary?.topWeaponSkills)}</DetailRow>
                <DetailRow label="주요 소모품">{compactText(runSupportSummary?.topItems)}</DetailRow>
                <DetailRow label="주요 효과">{compactText(runSupportSummary?.topEffects)}</DetailRow>
                <DetailRow label="행동 요약">{compactText(runActionSummary?.line)}</DetailRow>
                <DetailRow label="팀 판단">{compactText(runActionSummary?.teamLine)}</DetailRow>
                <DetailRow label="팀 교전">{compactText(runActionSummary?.teamCombatLine)}</DetailRow>
                <DetailRow label="자원 경쟁">{compactText(runActionSummary?.fieldResourceLine)}</DetailRow>
                <DetailRow label="성장 행동">{compactText(runActionSummary?.growthLine)}</DetailRow>
                <DetailRow label="목표 이동">{compactText(runActionSummary?.topObjectiveMoves)}</DetailRow>
                <DetailRow label="추격/도주">{compactText(runActionSummary?.chaseLine)}</DetailRow>
                <DetailRow label="추격 지표">{compactText(runActionSummary?.tuningLine)}</DetailRow>
                <DetailRow label="많이 막힌 이유">{compactText(runActionSummary?.topBlocked)}</DetailRow>
                <DetailRow label="자주 밀린 행동">{compactText(runActionSummary?.topDeferred)}</DetailRow>
              </div>
            </details>
          </section>
        ) : null}

        <section className="stats-summary">
          <h3>킬 랭킹 Top 3</h3>
          <ul>
            {ranked.map((char, idx) => (
              <li key={char._id}>
                <span>{idx + 1}위. {char.name}</span>
                <strong>{hasAssistStats ? `${killCounts?.[char._id] || 0}킬 / ${assistCounts?.[char._id] || 0}어시` : `${killCounts?.[char._id] || 0}킬`}</strong>
              </li>
            ))}
          </ul>
        </section>

        <SimulationRecordPanel resultSummary={resultSummary} onExportBattleLog={onExportBattleLog} />
        {typeof onExportBattleLog === 'function' ? (
          <div className="result-export-actions">
            <button type="button" data-game-sfx="archive" onClick={() => onExportBattleLog('md')}>
              <GameActionIcon action="download" label="MD 저장" />
              MD 저장
            </button>
            <button type="button" data-game-sfx="archive" onClick={() => onExportBattleLog('json')}>
              <GameActionIcon action="download" label="JSON 저장" />
              JSON 저장
            </button>
          </div>
        ) : null}

        <button className="close-btn" type="button" data-game-sfx="click" onClick={onClose}>
          <GameActionIcon action="close" label="닫기" />
          닫기
        </button>
      </div>
    </div>
  );
}
