import { GameControlButton } from '../../_components/GamePlayPrimitives';
import { RIVAL_TRIBES } from '../_lib/primitiveArchiveData';
import { itemName } from '../_lib/primitiveArchiveEngine';
import { archivePersonRecordId } from '../_lib/primitiveArchiveIdentity';
import { ANNUAL_TRADE_JOBS } from '../_lib/primitiveArchiveTradeRoute';
import { TRIBE_WORK_POLICIES } from '../_lib/primitiveArchiveWorkPolicy';

const gainsText = gains => Object.entries(gains || {}).filter(([, qty]) => Number(qty) > 0)
  .map(([id, qty]) => `${itemName(id)} ${qty}개`).join(' · ') || '생산 없음';

export function PrimitiveArchiveAnnualTransition({ annual, control, onNavigate, blocked = false, ended = false }) {
  if (!annual || annual.annualMode || blocked || ended) return null;
  const requirements = annual.startRequirements || [];
  const completed = requirements.filter(row => row.done).length;
  const openRequirement = (row) => {
    if (row.kind === 'research') onNavigate?.('growth', { technologyId: row.id });
    else if (row.kind === 'camp') onNavigate?.('camp', { elementId: `primitive-archive-camp-action-${row.id}` });
    else onNavigate?.('tribe', { elementId: 'primitive-archive-workforce' });
  };
  return <div className="primitive-annual-transition">
    <strong>{annual.canStart ? '정착 기반 완성 · 공동체 운영으로 전환' : '공동체 연간 운영을 위한 준비'}</strong>
    <p>준비 완료 {completed}/{requirements.length} · 전환 뒤에는 공동체의 생산·배식·교육을 1년씩 운영합니다.</p>
    <ul className="primitive-annual-checklist">
      {requirements.map(row => <li key={row.id} data-ready={row.done}>
        <GameControlButton action={row.kind === 'research' ? 'research' : row.kind === 'camp' ? 'camp' : 'primitive-job'}
          cue="off" disabled={typeof onNavigate !== 'function'}
          aria-label={`${row.label} 확인`} onClick={() => openRequirement(row)}>
          {row.label} · {row.done ? '완료' : '미완료'}
        </GameControlButton>
      </li>)}
    </ul>
    {!annual.canStart && completed === requirements.length && annual.startReason ? <p>{annual.startReason}</p> : null}
    {annual.canStart ? <>
      <p>{annual.lineageMode === 'legacy' ? '이전 런의 생애 정책을 이어갑니다.' : '20년 활동 뒤 인계를 안내하고, 25년이 되면 준비된 후계에게 인계합니다. 관찰 생애는 60년입니다.'}</p>
      <p>전환 자체는 시간·행동력·자원을 쓰지 않습니다. 기존 일차 기록은 보존하며 직접 선택할 때만 전환합니다.</p>
      {control}
    </> : null}
  </div>;
}

function AnnualPolicyReceipt({ receipt }) {
  const comparison = receipt?.policyComparison;
  if (!comparison) return null;
  const policy = TRIBE_WORK_POLICIES.find(row => row.id === receipt.workPolicy);
  const { balanced } = comparison;
  const rows = [
    ['foodProduction', '생산 식량', comparison.foodProduction, balanced.foodProduction, '단위'],
    ['foodStock', '정산 후 식량', comparison.foodStock, balanced.foodStock, '단위'],
    ['shortage', '배식 부족', receipt.shortage, balanced.shortage, '단위'],
    ['projectWork', '사업 작업량', receipt.projectWork, balanced.projectWork, ''],
    ['researchPoints', '기록대 연구', receipt.researchPoints, balanced.researchPoints, 'RP'],
  ];
  const products = new Set([...Object.keys(receipt.gains), ...Object.keys(balanced.gains)]);
  for (const id of products) {
    const actual = receipt.gains[id] || 0;
    const forecast = balanced.gains[id] || 0;
    if (actual !== forecast) rows.push([`production:${id}`, `${itemName(id)} 생산`, actual, forecast, '개']);
  }
  const amount = value => value.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  return <div className="primitive-annual-policy-receipt">
    <table>
      <caption>{policy?.label || '운영 방침'} 실제 정산 · 같은 시작 조건의 균형 운영 전망과 비교</caption>
      <thead><tr><th scope="col">항목</th><th scope="col">실제</th><th scope="col">균형 전망</th><th scope="col">차이</th></tr></thead>
      <tbody>{rows.map(([id, label, actual, forecast, unit]) => {
        const difference = actual - forecast;
        return <tr key={id}><th scope="row">{label}</th><td>{amount(actual)} {unit}</td><td>{amount(forecast)} {unit}</td>
          <td>{difference > 0 ? '+' : ''}{amount(difference)} {unit}</td></tr>;
      })}</tbody>
    </table>
  </div>;
}

function AnnualBatchReport({ report, onNavigate, blocked }) {
  if (!report) return null;
  const count = report.records.length;
  const stopLinks = {
    food: ['tribe', 'primitive-archive-workforce', '일손·비축 확인'],
    project: ['tribe', 'primitive-archive-public-works', '공공사업 확인'],
    succession: ['founders', 'primitive-archive-active-people', '후계 준비 확인'],
  };
  return <section className="primitive-annual-batch-report" aria-label="연속 운영 정산">
    <strong role="status">{count ? `${count}년 운영 완료` : '다음 해 운영 전 확인'}</strong>
    <ul>{report.stops.map(stop => {
      const link = stopLinks[stop.kind];
      const message = stop.kind === 'food' ? `정착 ${stop.year}년 배식 전망 ${stop.foodProvided}/${stop.foodNeed} · ${stop.shortage}단위 부족`
        : stop.kind === 'project' ? `정착 ${stop.year}년 완공 · ${stop.projects.map(row => row.name).join(' · ')}`
          : stop.kind === 'harvest-warning' ? `정착 ${stop.year}년 흉작 예고 · 그 전에 한 해 동안 준비할 수 있습니다.`
          : stop.kind === 'harvest' ? `정착 ${stop.year}년 흉작 정산 직전에 멈췄습니다. 대응을 고르고 1년 운영으로 진행하세요.`
          : stop.kind === 'succession' ? `정착 ${stop.year}년 후계 준비 · ${stop.people.map(row => row.name).join(' · ')}`
            : stop.kind === 'handover' ? `정착 ${stop.year}년 세대 인계 · ${stop.people.map(row => `${row.name} → ${row.successorName}`).join(' · ')}`
              : stop.kind === 'ended' ? '문명 운영이 종료되었습니다.' : `정착 ${stop.year}년까지 정산했습니다.`;
      return <li key={stop.kind}>{message} {link ? <GameControlButton action="target" cue="off" disabled={blocked}
        onClick={() => onNavigate?.(link[0], { elementId: link[1] })}>{link[2]}</GameControlButton> : null}</li>;
    })}</ul>
    {count > 1 ? <details>
      <summary>연도별 방침 정산 · {count}년</summary>
      {report.records.map(({ year, receipt }) => <div key={year}><strong>정착 {year}년</strong><AnnualPolicyReceipt receipt={receipt} /></div>)}
    </details> : null}
  </section>;
}

function HarvestResponseComparison({ comparison }) {
  if (!comparison) return null;
  const yearText = year => year === null ? '기간 내 없음' : `정착 ${year}년`;
  return <div className="primitive-annual-policy-receipt">
    <table>
      <caption>정착 {comparison.year}년 흉작 대응 전망 · 같은 조건의 {comparison.years}년 정산{comparison.projectName ? ` · ${comparison.projectName}` : ''}</caption>
      <thead><tr><th scope="col">대응</th><th scope="col">흉작 해 식량 비축</th><th scope="col">흉작 해 곡물 교역</th>
        {comparison.projectName ? <><th scope="col">착수 전망</th><th scope="col">완공 전망</th></> : null}</tr></thead>
      <tbody>{comparison.options.map(option => <tr key={option.id}>
        <th scope="row">{option.label}</th>
        <td>{option.harvest ? `${option.harvest.foodStock}단위 · 배식 부족 ${option.harvest.shortage}단위` : '전망 범위 밖'}</td>
        <td>{option.harvest ? option.harvest.trade?.status === 'applied'
          ? `받은 돌 ${option.harvest.trade.received.stone || 0}개`
          : option.harvest.trade?.reason || '교역 없음'
          : '전망 범위 밖'}</td>
        {comparison.projectName ? <>
          <td>{comparison.alreadyStarted ? '이미 착수' : yearText(option.startedYear)}</td><td>{yearText(option.completedYear)}</td>
        </> : null}
      </tr>)}</tbody>
    </table>
    {comparison.stop?.kind === 'food' ? <p>사업 일정은 정착 {comparison.stop.year}년의 배식 부족 직전까지 계산했습니다.</p> : null}
    {comparison.stop?.kind === 'ended' ? <p>운영할 수 있는 마지막 해까지 계산했습니다.</p> : null}
  </div>;
}

function HarvestNotice({ harvest, controls, yearControl, onNavigate, blocked }) {
  if (!harvest) return null;
  const { outlook } = harvest;
  return <section className="primitive-annual-harvest" aria-label="흉작 예고와 대응">
    <h3>정착 {harvest.year}년 {harvest.thisYear ? '흉작 대응' : '흉작 예고'}</h3>
    <p>{harvest.thisYear ? '대응을 정한 뒤 1년 운영으로 이 해를 정산하세요.'
      : '한 해 동안 식량을 비축하고 공공사업과 곡물 교역을 조정할 수 있습니다.'}</p>
    {outlook ? <dl className="primitive-operations__rows">
      <div><dt>곡물 수확</dt><dd>{outlook.grain + outlook.loss}개 → {outlook.grain}개 · 흉작 −{outlook.loss}개
        {outlook.irrigationGrain ? ` · 관개 수확 +${outlook.irrigationGrain}개 포함` : ''}</dd></div>
      <div><dt>정산 후 식량</dt><dd>{outlook.foodStock}단위 · 배식 부족 {outlook.shortage}단위</dd></div>
      {harvest.canChooseTrade && outlook.trade ? <div><dt>곡물 교역</dt><dd>{outlook.trade.status === 'applied'
        ? `받는 돌 ${outlook.trade.received.stone || 0}개` : outlook.trade.reason}</dd></div> : null}
      {outlook.projectName ? <div><dt>사업 작업</dt><dd>{outlook.projectName} +{outlook.projectWork}</dd></div> : null}
    </dl> : <p>공동체가 운영을 이어갈 수 있는 해까지 전망을 표시합니다.</p>}
    {harvest.canChooseTrade && controls ? <div className="primitive-annual-links">
      <GameControlButton action="primitive-job" cue="off" aria-pressed={harvest.pauseGrainTrade}
        disabled={blocked || controls.blocked || harvest.pauseGrainTrade} onClick={() => controls.onChoose?.(true)}>흉작 해 교역 쉬기</GameControlButton>
      <GameControlButton action="primitive-job" cue="off" aria-pressed={!harvest.pauseGrainTrade}
        disabled={blocked || controls.blocked || !harvest.pauseGrainTrade} onClick={() => controls.onChoose?.(false)}>곡물 교역 계속</GameControlButton>
      <GameControlButton action="target" cue="off" disabled={blocked} aria-pressed={Boolean(controls.comparison)}
        onClick={() => controls.onCompare?.()}>두 대응 비교</GameControlButton>
    </div> : typeof onNavigate === 'function' ? <GameControlButton action="target" cue="off" disabled={blocked}
      onClick={() => onNavigate?.('tribe', { elementId: 'primitive-archive-public-works' })}>공공사업·교역 확인</GameControlButton> : null}
    {yearControl ? <div className="primitive-annual-links">{yearControl}</div> : null}
    <HarvestResponseComparison comparison={harvest.canChooseTrade ? controls?.comparison : null} />
  </section>;
}

export default function PrimitiveArchiveAnnualOperations({ annual, yearControl, batchControl, batchReport, harvestControls, onNavigate, blocked = false }) {
  if (!annual?.annualMode) return null;
  const plan = annual.plan || {};
  const census = annual.census || {};
  const receipt = annual.lastReceipt;
  const trade = receipt?.tradeRoute;
  const tradeRival = trade && RIVAL_TRIBES.find(row => row.id === trade.rivalId)?.name;
  const tradeJob = trade && ANNUAL_TRADE_JOBS.find(row => row.id === trade.fromJobId)?.name;
  const firstReceipt = receipt && annual.completedYears === 1;
  const counted = annual.lastCensus;
  const finished = !annual.canAdvance;
  const receiptContent = receipt ? <><dl className="primitive-operations__rows">
    <div><dt>정산 당시 배식 인구</dt><dd>{counted ? `${counted.total}명 · 필요 ${counted.foodNeed}단위` : '인구 기록 없음'}</dd></div>
    <div><dt>실제 생산</dt><dd>{gainsText(receipt.gains)}
      {receipt.irrigationGrain ? <><br />그중 관개로 늘어난 곡물 +{receipt.irrigationGrain}개</> : null}
      {receipt.harvestGrainLoss ? <><br />흉작으로 곡물 −{receipt.harvestGrainLoss}개{!finished ? ' · 다음 해 수확 회복' : ''}</> : null}</dd></div>
    <div><dt>실제 배식</dt><dd>제공 {receipt.foodProvided ?? 0} / 필요 {receipt.foodNeed ?? 0} · 부족 {receipt.shortage ?? 0}단위</dd></div>
    <div><dt>실제 투자·교육</dt><dd>사업 작업 +{receipt.projectWork || 0} · 연구 +{receipt.researchPoints || 0}RP{receipt.education ? ` · 공교육 +${receipt.education.appliedPoints}CP` : ' · 공교육 영수증 없음'}</dd></div>
    {trade ? <div><dt>실제 연간 교역</dt><dd>{tradeRival}{trade.offerId ? ' · 곡물 교역' : ''} · {trade.status === 'applied'
      ? `${tradeJob} ${trade.workers}명 전용 · 제공 ${gainsText(trade.spent)} → 받음 ${gainsText(trade.received)}`
      : `교역 건너뜀 · ${trade.reason}`}</dd></div> : null}
  </dl><AnnualPolicyReceipt receipt={receipt} /></> : <p>첫 1년 운영 뒤부터 이곳에 실제 연간 정산을 표시합니다.</p>;
  const successionText = annual.lineageMode === 'legacy' ? '기존 생애 정책 유지 · 새 후계·자연사 추가 없음'
    : `20년 활동 뒤 인계 안내 · 25년 활동 시 준비된 후계 인계 · ${annual.observedLifetimeYears === null ? '자동 생애 종료 없음' : `관찰 생애 ${annual.observedLifetimeYears}년`}`;
  return <article className="primitive-focus-night primitive-annual-operations" data-tone={plan.shortage > 0 ? 'warning' : 'ready'} aria-label="연간 공동체 운영">
    <span className="primitive-focus-eyebrow">{finished ? `정착 ${annual.completedYears}년 정산 완료 · 운영 종료` : `정착 ${annual.year}년 · 올해 운영`}</span>
    <h2>{finished ? '마지막 공동체 운영 기록' : plan.shortage > 0 ? `공동 배식 ${plan.shortage}단위 부족 전망` : '공동체의 생산과 다음 세대'}</h2>
    <HarvestNotice harvest={plan.harvest} controls={harvestControls}
      yearControl={plan.harvest?.thisYear ? yearControl : null} onNavigate={onNavigate} blocked={blocked} />
    {!finished && annual.completedYears === 0 ? <div className="primitive-annual-first-year">
      <strong>첫해 운영 순서</strong>
      <ol>
        <li>올해 생산·배식 전망에서 식량 부족 여부를 확인합니다.</li>
        <li><GameControlButton action="primitive-job" cue="off" disabled={blocked || typeof onNavigate !== 'function'}
          onClick={() => onNavigate?.('tribe', { elementId: 'primitive-archive-workforce' })}>일손 배치 확인</GameControlButton> 생산에 필요한 일손을 배치합니다.</li>
        <li>운영 방침을 고르고 1년 뒤 실제 정산에서 균형 운영 전망과 비교합니다.</li>
      </ol>
    </div> : null}
    {firstReceipt ? <section className="primitive-annual-receipt" aria-label="첫해 실제 정산">
      <h3>첫해 실제 정산 · 정착 {annual.receiptYear}년</h3>
      {receiptContent}
    </section> : null}
    <dl className="primitive-operations__rows">
      <div><dt>함께 살아가는 인구</dt><dd>일손 {census.workers || 0}명 · 활동 대원 {census.active || 0}명 · 준비 후계 {census.prepared || 0}명 · 생존 은퇴자 {census.retired || 0}명 · 총 {census.total || 0}명</dd></div>
      {!finished ? <div><dt>올해 생산·배식 전망</dt><dd>{plan.productionText || '생산 전망 확인 중'}<br />시작 식량 {plan.foodStock ?? 0} · 직업 생산 {plan.producedFood ?? 0}단위<br />배식 {plan.provided ?? 0}/{plan.foodNeed ?? census.foodNeed ?? 0} · 부족 {plan.shortage ?? 0}단위 · 정산 후 {plan.remainingFood ?? 0}단위</dd></div> : null}
      {!finished && plan.irrigation ? <div><dt>공동 관개수로</dt>
        <dd>곡물 총 {plan.irrigation.grain}개 · 그중 관개로 늘어나는 곡물 +{plan.irrigation.extraGrain}개</dd>
      </div> : null}
      {!finished ? <div><dt>투자와 공교육</dt><dd>{plan.investmentText || '공동체에서 일손 배치를 확인하세요.'}<br />{plan.educationText || '공교육 계획을 확인하세요.'}</dd></div> : null}
      <div><dt>세대와 계승</dt><dd>{plan.successionText || successionText}</dd></div>
    </dl>
    {!finished ? <div className="primitive-annual-links">
      <GameControlButton action="primitive-job" cue="off" disabled={blocked} onClick={() => onNavigate?.('tribe', { elementId: 'primitive-archive-work-policy' })}>
        운영 방침 · {annual.workPolicy?.label || '균형 운영'}
      </GameControlButton>
      {plan.irrigation ? <GameControlButton action="primitive-job" cue="off" disabled={blocked || typeof onNavigate !== 'function'}
        onClick={() => onNavigate?.('tribe', { elementId: 'primitive-archive-worker-comparison' })}>농경대 배치 비교</GameControlButton> : null}
      {plan.harvest?.thisYear ? null : yearControl}{batchControl}
    </div> : annual.advanceReason ? <p>{annual.advanceReason}</p> : null}
    {batchControl ? <p className="primitive-annual-note">연속 운영은 흉작 예고, 흉작·배식 부족 직전, 사업 완공, 후계 준비나 인계 시점에 멈춥니다.</p> : null}
    <AnnualBatchReport report={batchReport} onNavigate={onNavigate} blocked={blocked} />
    {annual.handovers?.length ? <section className="primitive-annual-batch-report" aria-label="최근 세대 인계">
      <strong>최근 세대 인계 · 정착 {annual.handovers[0].year}년</strong>
      <ul>{annual.handovers.map(row => <li key={row.actorId}>{row.name} → {row.successorName}{' '}
        <GameControlButton action="archive" cue="off" disabled={blocked}
          onClick={() => onNavigate?.('founders', { elementId: archivePersonRecordId(row.actorId) })}>업적·전승 기록</GameControlButton>
      </li>)}</ul>
      {!finished ? <GameControlButton action="archive" cue="off" disabled={blocked}
        onClick={() => onNavigate?.('founders', { elementId: 'primitive-archive-founder-teachings' })}>가르침과 시조신</GameControlButton> : null}
    </section> : null}
    {!firstReceipt ? <details className="primitive-annual-receipt">
      <summary>{receipt ? `최근 실제 정산 · 정착 ${annual.receiptYear}년` : '연간 실제 정산 전'}</summary>
      {receiptContent}
    </details> : null}
    <div className="primitive-annual-links">
      <GameControlButton action="map" cue="off" disabled={blocked} onClick={() => onNavigate?.('map')}>지도 보기</GameControlButton>
      <GameControlButton action="archive" cue="off" disabled={blocked} onClick={() => {
        if (finished) onNavigate?.('founders');
        else onNavigate?.('founders', { elementId: 'primitive-archive-active-people' });
      }}>현역 대원 보기</GameControlButton>
      <GameControlButton action="primitive-job" cue="off" disabled={blocked} onClick={() => onNavigate?.('tribe')}>생산·배식·교육</GameControlButton>
      <GameControlButton action="target" cue="off" disabled={blocked}
        onClick={() => onNavigate?.('tribe', { elementId: 'primitive-archive-public-works' })}>공공사업·교역</GameControlButton>
      <GameControlButton action="camp" cue="off" disabled={blocked} onClick={() => onNavigate?.('camp')}>시설 투자</GameControlButton>
    </div>
  </article>;
}
