'use client';

export default function SimulationObserverBrief({ model, goal, pace, onTeamChange, contact, recap, decision }) {
  if (!model.team) return null;
  return (
    <section className="observer-brief" aria-label="관전 팀 상황">
      <label className="team-observer-select">
        <span>관전 팀</span>
        <select aria-label="관전 팀" value={model.team.id} onChange={(event) => onTeamChange(event.target.value)}>
          {model.teams.map((team) => <option key={team.id} value={team.id}>{team.name} · 생존 {team.alive}/{team.members.length}</option>)}
        </select>
        {pace && <span className="observer-pace">자동 ×{pace.speed} · {pace.reason}</span>}
      </label>
      {goal && <div className="observer-plan">
        <strong><span>목표</span> {goal.title}</strong>
        <p>{goal.reason}</p>
      </div>}
      {decision && <div className="observer-decision" role="group" aria-label="전투 판단">
        <strong>{decision.label}</strong>
        <span>{decision.text}</span>
        <small>{decision.clock}</small>
      </div>}
      {contact && <div className="observer-contact" data-risk={contact.risk}
        title="같은 전장의 해당 지역에서 생존한 아군과 적군의 인원 및 추정 전력을 비교합니다. 체력·장비·능력치가 반영되며 승률을 뜻하지 않습니다.">
        <strong>{contact.zone} · {contact.label} · 위험도 {contact.risk}</strong>
        <p>추정 전력　아군 {contact.allyCount}명 <b>{contact.allyPower}</b>　/　적군 {contact.enemyCount}명 <b>{contact.enemyPower}</b></p>
      </div>}
      {recap && <div className="observer-recap"
        title="관전 팀이 같은 지역에서 주고받은 공격을 묶어 집계합니다. 6초간 추가 교전이 없으면 표시하며, 전리품은 처치로 상대에게서 가져온 수량입니다.">
        <strong>직전 교전 · {recap.clock} {recap.zone} · {recap.outcome}</strong>
        <p>{recap.score} · <span>{recap.gains}</span></p>
        {recap.evidence.length > 0 && <p>{recap.evidence.join(' · ')}</p>}
      </div>}
    </section>
  );
}
