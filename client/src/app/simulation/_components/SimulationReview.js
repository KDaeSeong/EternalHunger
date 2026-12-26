'use client';

import { useMemo, useState } from 'react';
import { buildObserverReview, reviewAround } from './observerReview.js';
import { formatClock } from '../_lib/simulationFormattingRuntime.js';

const label = cue => [cue.clock, cue.zone, [cue.source?.name, cue.target?.name].filter(Boolean).join(' → '), cue.text].filter(Boolean).join(' · ');

function ReviewBody({ events, survivors, dead, zoneName }) {
  const data = useMemo(() => buildObserverReview({ events, survivors, dead, zoneName }), [events, survivors, dead, zoneName]);
  const [index, setIndex] = useState(0);
  const { teams, members, leaders, moments, duration } = data;
  const moment = moments[index];
  const maximum = Math.max(1, ...teams.map(team => team.crafts));
  const context = useMemo(() => reviewAround(data, moment), [data, moment]);
  return <div className="observer-review">
    {moment && <section>
      <h4>결정적 순간 · {index + 1}/{moments.length}</h4>
      <div className="observer-review-picker">
        <button type="button" disabled={!index} onClick={() => setIndex(index - 1)}>이전</button>
        <select aria-label="경기 주요 장면" value={index} onChange={e => setIndex(Number(e.target.value))}>
          {moments.map((cue, i) => <option key={cue.key} value={i}>{label(cue)}</option>)}
        </select>
        <button type="button" disabled={index >= moments.length - 1} onClick={() => setIndex(index + 1)}>다음</button>
      </div>
      <ol>{context.map(cue => <li key={cue.key}>{label(cue)}</li>)}<li><strong>{label(moment)}</strong></li></ol>
    </section>}
    <h4>부문별 기여자</h4>
    {leaders.map(leader => <p key={leader.label}>{leader.label} · {leader.name} <b>{leader.value.toLocaleString('ko-KR')}</b></p>)}
    <details>
      <summary>개인별 기여 보기 · {members.length}명</summary>
      <div className="observer-review-table" role="region" aria-label="개인별 전투와 제작 비교" tabIndex={0}>
        <table><thead><tr>{['소속 · 이름', '처치', '도움', '대인 피해', '보호막 흡수', '목표 사건', '4등급 이상 제작'].map(title => <th key={title}>{title}</th>)}</tr></thead>
          <tbody>{members.map(person => <tr key={person.id}>
            <th scope="row">{person.teamName} · {person.name}</th><td>{person.kills}</td><td>{person.assists}</td>
            <td>{Math.round(person.damage)}</td><td>{Math.round(person.absorbed)}</td>
            <td>{person.objectives}</td><td>{person.crafts}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>
    <h4>팀 비교 · 우승 팀 우선, 이후 처치 순</h4>
    <div className="observer-review-table" role="region" aria-label="팀별 전투와 제작 비교" tabIndex={0}>
      <table><thead><tr>{['팀', '생존', '처치', '도움', '대인 피해', '보호막 흡수', '목표 사건', '제작 추이'].map(title => <th key={title}>{title}</th>)}</tr></thead>
        <tbody>{teams.map(team => <tr key={team.id} data-winner={team.winner}>
          <th scope="row">{team.winner ? '우승 · ' : ''}{team.name}</th><td>{team.alive}</td><td>{team.kills}</td>
          <td>{team.assists}</td><td>{Math.round(team.damage)}</td><td>{Math.round(team.absorbed)}</td><td>{team.objectives}</td>
          <td><svg viewBox="0 0 80 24" width="80" height="24" role="img" aria-label={'누적 제작 추이 ' + team.curve.join(', ')}>
            <polyline fill="none" stroke="currentColor" strokeWidth="2" points={'0,22 ' + team.curve.map((n, i) => (i + 1) * 10 + ',' + (22 - n * 20 / maximum)).join(' ')} />
          </svg> {team.crafts}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <small>그래프는 경기 시작부터 {formatClock(duration)}까지 8구간의 4등급 이상 누적 제작 횟수입니다. 목표 사건은 오브젝트 관련 기록 수입니다. 대인 피해에는 보호막과 야생동물 피해를 포함하지 않습니다.</small>
  </div>;
}

export default function SimulationReview(props) {
  const [open, setOpen] = useState(false);
  if (!props.events?.length) return null;
  return <details className="result-details" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>주요 장면 돌아보기 · 팀 비교</summary>
    {open && <ReviewBody {...props} />}
  </details>;
}
