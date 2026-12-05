import { GameControlButton } from '../../_components/GamePlayPrimitives';

function OutpostOperation({ option, current, regionId, blocked, onConfigure }) {
  const selected = current?.fromJobId === option.fromJobId;
  const { jobName, previousWorkers, availableWorkers, projectWork, researchPoints, educationPoints } = option;
  return <div className="primitive-outpost__option">
    <strong>{jobName} {previousWorkers}명 → {availableWorkers}명</strong>
    <span>예상 반입 · {option.receipt.workers ? option.receivedText : '일손 부족'}</span>
    <span>공공사업 {projectWork.join(' → ')} 작업 · 기록대 {researchPoints.join(' → ')} RP</span>
    {educationPoints.some(points => points > 0) ? <span>공교육 {educationPoints.join(' → ')} CP</span> : null}
    <GameControlButton action="target" cue="off" disabled={blocked || selected}
      onClick={() => onConfigure?.({ regionId, fromJobId: option.fromJobId })}>
      {selected ? '현재 배정' : current ? `${jobName} 배정` : `건설 · ${jobName} 배정`}
    </GameControlButton>
  </div>;
}

export default function PrimitiveArchiveOutpostControl({ model, site, blocked, onConfigure }) {
  if (!model) return null;
  const { current, receipt } = model;
  return <section className="primitive-outpost" aria-label="지방 거점">
    <h3>{site && model.unlocked ? `${site.name} · 지방 거점` : '첫 지방 거점'}</h3>
    {!model.unlocked ? <p>사회 제도 「제국 행정」을 완료하면 지도에서 지방 거점 후보를 고를 수 있습니다.</p> : null}
    {model.unlocked && site ? <>
      <p>일손 1명당 연간 반입 · {site.stockText}</p>
      {current ? <p>정착 {current.builtYear}년 건설 · 투입 자재 {model.costText}</p>
        : <p>건설 자재 · {model.cost.map(item => `${item.name} ${item.current}/${item.required}`).join(' · ')}</p>}
      {receipt ? <p className="primitive-outpost__receipt">
        정착 {receipt.year}년 정산 · {receipt.status === 'operated'
          ? `${model.receiptJobName} ${receipt.workers}명 · ${model.receiptText}`
          : receipt.status === 'paused' ? '운영 휴식' : `${model.receiptJobName} 일손 부족`}
      </p> : null}
      {site.operations.length ? <>
        <p>다음 연간 정산 · 거점 운영 전후 비교{model.tradeFirst ? ' · 교역 일손 먼저 배정' : ''}</p>
        <div className="primitive-outpost__options">
          {site.operations.map(option => <OutpostOperation key={option.fromJobId} option={option}
            current={current} regionId={site.regionId} blocked={blocked} onConfigure={onConfigure} />)}
        </div>
        {current?.fromJobId ? <GameControlButton action="target" cue="off" disabled={blocked}
          onClick={() => onConfigure?.({ regionId: site.regionId, fromJobId: '' })}>거점 운영 쉬기</GameControlButton> : null}
      </> : null}
    </> : null}
  </section>;
}
