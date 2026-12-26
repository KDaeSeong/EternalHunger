'use client';

import { useMemo } from 'react';
import { watchedOutcome } from './watchedOutcome.js';
import './observerOutcome.css';

export default function SimulationWatchedOutcome({ events, survivors, dead, observedTeamId, publicItems, zoneName }) {
  const result = useMemo(() => watchedOutcome({ events, survivors, dead, observedTeamId, publicItems, zoneName }),
    [events, survivors, dead, observedTeamId, publicItems, zoneName]);
  if (!result) return null;
  const { credits } = result;
  return <section aria-label="선택한 팀 결과" className="eh-watched">
    <strong>선택한 팀 · {result.title}</strong>
    {result.detail && <p>{result.detail}</p>}
    {result.reason && <p>{result.reason}</p>}
    <p>{result.suggestion}</p>
    <details>
      <summary>종료 시 장비와 지출 · 잔액 {credits.remaining} Cr</summary>
      <p>획득 기록　{credits.gains || '없음'} · 판매 {credits.sales} Cr</p>
      <p>지출 기록　제작 {credits.crafts} · 구매 및 교환 {credits.orders} · 부활 {credits.revives} Cr</p>
      <small>해당 팀의 기록된 거래만 합산합니다. 초기 자금과 정기 지급 등은 잔액에 별도로 반영됩니다.</small>
      {result.equipment.map(member => <details key={member.id}>
        <summary>{member.name} · 장착과 목표</summary>
        <ul>{member.rows.map(row => <li key={row.slot}><b>{row.label}</b>　{row.text}</li>)}</ul>
      </details>)}
    </details>
  </section>;
}
