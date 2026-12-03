import { GameControlButton } from '../../_components/GamePlayPrimitives';

function ProjectTradeComparison({ comparison, rivalName }) {
  if (!comparison) return null;
  return <div className="primitive-annual-policy-receipt">
    <table>
      <caption>{rivalName} 교역 배치 비교 · 최대 {comparison.limit}년 중 같은 {comparison.years}년 정산</caption>
      <thead><tr><th scope="col">전용 일손</th><th scope="col">첫해 사업 작업 / 연구</th><th scope="col">사업 진척</th><th scope="col">완공 전망</th><th scope="col">기록대 누적 연구</th></tr></thead>
      <tbody>{comparison.options.map(row => <tr key={row.jobId}>
        <th scope="row">{row.jobName} 1명</th>
        <td>{row.firstReceipt ? <>{row.firstReceipt.projectWork} / {row.firstReceipt.researchPoints}RP
          {row.firstReceipt.tradeRoute?.status === 'skipped' ? <small>{row.firstReceipt.tradeRoute.reason}</small> : null}</> : '정산 전'}</td>
        <td>{row.progress}</td><td>{row.completedYear === null ? '비교 기간 내 미완공' : `정착 ${row.completedYear}년`}</td>
        <td>{row.researchPoints}RP</td>
      </tr>)}</tbody>
    </table>
    {comparison.stop?.kind === 'food' ? <p>정착 {comparison.stop.year}년 배식 위험 직전까지 비교했습니다. {comparison.stop.shortages.map(row => `${row.job} 배치 ${row.amount}단위 부족`).join(' · ')}</p> : null}
    {comparison.stop?.kind === 'ended' ? <p>운영을 이어갈 수 있는 해까지 비교했습니다.</p> : null}
  </div>;
}

function GrainTradeComparison({ comparison }) {
  const yearLabel = year => year === null ? '기간 내 없음' : `정착 ${year}년`;
  return <div className="primitive-annual-policy-receipt">
    <p>비축 유지안은 비교 기간 동안 교역을 쉬는 경우입니다.</p>
    <table>
      <caption>{comparison.projectName} · 같은 {comparison.years}년 운영 비교 (최대 {comparison.limit}년)</caption>
      <thead><tr><th scope="col">운영안</th><th scope="col">기간 끝 식량 비축</th><th scope="col">교역으로 받은 돌</th>
        <th scope="col">착수 전망</th><th scope="col">완공 전망</th><th scope="col">사업 진척</th></tr></thead>
      <tbody>{comparison.options.map(row => <tr key={row.id}>
        <th scope="row">{row.label}
          {row.firstTrade?.status === 'skipped' ? <small>첫해 교역 보류 · {row.firstTrade.reason}</small> : null}</th>
        <td>{row.foodStock}단위</td><td>{row.stoneReceived}개</td>
        <td>{comparison.alreadyStarted ? '이미 착수' : yearLabel(row.startedYear)}</td>
        <td>{yearLabel(row.completedYear)}</td><td>{row.progress}</td>
      </tr>)}</tbody>
    </table>
    {comparison.stop?.kind === 'food' ? <p>정착 {comparison.stop.year}년 배식 부족 직전까지 비교했습니다. {comparison.stop.shortages
      .map(row => `${row.job} ${row.amount}단위 부족`).join(' · ')}</p> : null}
    {comparison.stop?.kind === 'ended' ? <p>공동체가 운영할 수 있는 마지막 해까지 비교했습니다.</p> : null}
  </div>;
}

export default function PrimitiveArchiveTradeRoute({ tradeRoute, onConfigure, onCompare, onCompareGrain, comparison, onOpenMap, onOpenWorkforce, blocked = false }) {
  if (!tradeRoute) return null;
  const disabled = blocked || typeof onConfigure !== 'function';
  const project = tradeRoute.project;
  const grain = tradeRoute.grainOffer;
  const hasShortage = project?.materials.some(material => material.missing > 0);
  const hasSupplier = tradeRoute.rivals.some(rival => rival.supplies?.length);
  const shownRivals = tradeRoute.rivals.filter(rival => tradeRoute.unlocked || rival.supplies?.length);
  return <section className="primitive-operations primitive-annual-trade-route" aria-label="근세 교역로">
    {project ? <div className="primitive-project-supply" aria-label="목표 사업 자재 조달">
      <h3>{project.name} · 자재 조달</h3>
      <p>남은 작업량 {project.remainingWork}{!project.available ? ` · 필요한 연구 ${project.missingPrereqs.join(' · ')}` : ''}</p>
      {project.committed ? <p>착수 자재 투입 완료</p> : <ul>
        {project.materials.map(material => <li key={material.id}>
          {material.name} · 비축 {material.stock}/{material.required}개 · {material.missing > 0 ? `${material.missing}개 부족` : '확보'}
        </li>)}
      </ul>}
      {hasShortage && !hasSupplier ? <p>접촉한 이웃 중 부족한 자재를 제공하는 곳이 아직 없습니다.</p> : null}
      <div className="primitive-annual-links">
        {hasShortage && !hasSupplier && typeof onOpenMap === 'function' ? <GameControlButton action="map" cue="off" onClick={onOpenMap}>지도에서 이웃 접촉 확인</GameControlButton> : null}
        {tradeRoute.unlocked && typeof onOpenWorkforce === 'function' ? <GameControlButton action="primitive-job" cue="off" onClick={onOpenWorkforce}>건설대·기록대 배치 확인</GameControlButton> : null}
      </div>
    </div> : null}
    <h3>근세 교역로 · 연간 교역 최대 1회</h3>
    <p>근세 교역로가 완공되면 해마다 이웃 한 곳과 교역할 수 있습니다. 교역이 성사된 해에는 시작 비축에서 자재를 내고, 건설대 또는 기록대 일손 1명을 교역에 씁니다.</p>
    <p role="status">{tradeRoute.reason || `올해 ${tradeRoute.offerId ? '곡물 교역' : '교역'} 가능 · 제공 ${tradeRoute.costText} → 받음 ${tradeRoute.rewardText}`}</p>
    {shownRivals.length ? <div className="primitive-annual-links">
      {shownRivals.map(rival => <div key={rival.id}>
        <strong>{rival.name}</strong><p>제공 {rival.costText} → 받음 {rival.rewardText}</p>
        {rival.supplies?.length ? <p>교역 1회로 메울 수 있는 부족분 · {rival.supplies.map(item => `${item.name} ${item.amount}개`).join(' · ')}</p> : null}
        {rival.canPay === false ? <p>시작 비축에 교역비 부족</p> : null}
        {tradeRoute.unlocked ? tradeRoute.jobs.map(job => {
          const selected = !tradeRoute.offerId && tradeRoute.rivalId === rival.id && tradeRoute.fromJobId === job.id;
          return <GameControlButton key={job.id} action="primitive-job" cue="off" disabled={disabled || selected} aria-pressed={selected}
            onClick={() => onConfigure?.({ rivalId: rival.id, fromJobId: job.id })}>
            {rival.name} · {job.name}에서 1명 전용 (다음 배치 전망 {job.workers}명)
          </GameControlButton>;
        }) : null}
        {tradeRoute.unlocked && project?.available && typeof onCompare === 'function' ? <GameControlButton action="target" cue="off"
          aria-pressed={comparison?.kind !== 'grain' && comparison?.rivalId === rival.id}
          onClick={() => onCompare(rival.id)}>{rival.name} 배치 비교</GameControlButton> : null}
      </div>)}
    </div> : null}
    {grain ? <section className="primitive-project-supply primitive-grain-trade" aria-label="곡물 비축과 교역">
      <h3>{grain.rivalName} · 곡물 교역</h3>
      <p>제공 {grain.costText} → 받음 {grain.rewardText}. 지불 뒤 시작 비축으로 공동 배식 2년분을 마련할 수 있는 해에 교역합니다.</p>
      <p>시작 곡물 {grain.reserve.grain === null ? '확인 필요' : `${grain.reserve.grain}개`} · 2년 필요 식량 {grain.reserve.required}단위
        {grain.reserve.afterPayment === null ? grain.reserve.grain === null ? ' · 시작 식량 확인 필요' : ' · 교역에 쓸 곡물 부족'
          : ` · 지불 뒤 식량 ${grain.reserve.afterPayment}단위 · ${grain.reserve.safe ? '배식 비축 충족' : '두 해치 배식을 마련할 수 없어 보류'}`}</p>
      {grain.supplies.length ? <p>이번 목표에 보탤 수 있는 자재 · {grain.supplies.map(item => `${item.name} ${item.amount}개`).join(' · ')}</p> : null}
      <div className="primitive-annual-links">
        {tradeRoute.jobs.map(job => {
          const selected = tradeRoute.offerId === grain.id && tradeRoute.fromJobId === job.id;
          return <div key={job.id}>
            <GameControlButton action="primitive-job" cue="off" disabled={disabled || selected} aria-pressed={selected}
              onClick={() => onConfigure?.({ rivalId: grain.rivalId, fromJobId: job.id, offerId: grain.id })}>
              {job.name} 1명으로 곡물 교역 설정
            </GameControlButton>
            {project?.available && typeof onCompareGrain === 'function' ? <GameControlButton action="target" cue="off"
              aria-pressed={comparison?.kind === 'grain' && comparison.fromJobId === job.id}
              onClick={() => onCompareGrain(job.id)}>{job.name} 교역과 비축 비교</GameControlButton> : null}
          </div>;
        })}
      </div>
    </section> : null}
    {tradeRoute.unlocked && !tradeRoute.rivals.length ? <p>먼저 이웃 부족과 접촉해야 교역 상대를 선택할 수 있습니다.</p> : null}
    {tradeRoute.configured ? <GameControlButton action="target" cue="off" disabled={disabled}
      onClick={() => onConfigure?.({ rivalId: '' })}>{tradeRoute.offerId ? '교역 해제·비축 유지' : '연간 교역로 해제'}</GameControlButton> : null}
    {comparison?.kind === 'grain' ? <GrainTradeComparison comparison={comparison} />
      : <ProjectTradeComparison comparison={comparison} rivalName={tradeRoute.rivals.find(rival => rival.id === comparison?.rivalId)?.name} />}
    {tradeRoute.lastReceipt ? <div aria-label="최근 연간 교역 정산">
      <strong>{tradeRoute.lastReceiptRivalName}{tradeRoute.lastReceipt.offerId ? ' · 곡물 교역' : ''} · {tradeRoute.lastReceipt.status === 'applied' ? '실제 교역 완료' : '교역 건너뜀'}</strong>
      <p>{tradeRoute.lastReceiptJobName}에서 실제 전용 {tradeRoute.lastReceipt.workers}명 · 제공 {tradeRoute.lastReceiptCostText} → 받음 {tradeRoute.lastReceiptRewardText}</p>
      {tradeRoute.lastReceipt.reason ? <p>{tradeRoute.lastReceipt.reason} 자원 소비와 일손 전용은 없었습니다.</p> : null}
    </div> : null}
  </section>;
}
