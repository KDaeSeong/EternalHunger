'use client';

import { useMemo } from 'react';
import { buildPhaseHighlights } from '../_lib/phaseHighlightsRuntime.js';
import { SQUAD_STRATEGIES, squadStrategy } from '../_lib/squadStrategyRuntime.js';
import { otherTeamMoments } from './observerBattle.js';
import { reviewAround } from './observerReview.js';

export default function SimulationPhaseHighlights({ model, events, survivors, dead, day, phase, matchSec, zoneName, battle, timeline, roster }) {
  const rows = useMemo(() => buildPhaseHighlights({ model, events, survivors, dead, day, phase, matchSec, zoneName }),
    [model, events, survivors, dead, day, phase, matchSec, zoneName]);
  const others = useMemo(() => roster && timeline ? otherTeamMoments(timeline, roster, matchSec, zoneName)
    .map(cue => ({ cue, before: reviewAround({ rows: timeline, actors: roster.actors, zoneName }, cue) })) : [],
  [roster, timeline, matchSec, zoneName]);
  if (!model?.team || !day) return null;
  return <section className="simulation-phase-highlights" aria-label="이번 페이즈 핵심 사건">
    {battle?.groups?.length > 0 && <div className="observer-live-fights" aria-label="현재 전투">
      {battle.groups.map(({ cue, teams }) => <div key={cue.key}>
        <b>{cue.zone} {teams.length >= 3 ? '· 다팀 교전' : ''}</b>
        {teams.map(team => <span key={team.teamId} style={{ color: team.color }}>{team.teamName}</span>)}
        <small>{[cue.source?.name, cue.target?.name].filter(Boolean).join(' → ')} · {cue.text}</small>
      </div>)}
    </div>}
    <h3>{day}일차 {phase === 'morning' ? '낮' : '밤'} · 핵심 사건
      {survivors?.find(a => a.teamId === model.team.id)?.squadStrategy &&
        ' · ' + SQUAD_STRATEGIES[squadStrategy(survivors.find(a => a.teamId === model.team.id))]}</h3>
    <p>{model.team.name} 관전 · 이번 페이즈의 주요 기록을 최대 3가지로 모았습니다.</p>
    {rows.length ? <ol>{rows.map((row) => <li key={row.key}>
      <strong>{row.label}</strong>{row.clock ? <time>{row.clock}</time> : null}<span>{row.text}</span>
    </li>)}</ol> : <p>아직 주요 사건이 없습니다. 제작·회복·후퇴·탈락이 발생하면 여기에 표시됩니다.</p>}
    {others.length > 0 && <aside className="observer-world-events" aria-label="다른 팀 주요 사건">
      <h4>다른 팀 소식 · 최근 35초</h4>
      {others.map(({ cue, before }) => <details key={cue.key}>
        <summary>{[cue.clock, cue.zone, cue.source?.teamName, cue.text].filter(Boolean).join(' · ')}</summary>
        {before.length ? <ol>{before.map(row => <li key={row.key}>
          <time>{row.clock}</time><span>{[row.source?.name, row.target?.name].filter(Boolean).join(' → ')} {row.text}</span>
        </li>)}</ol> : <p>직전 4초간 관련 전투 기록이 없습니다.</p>}
      </details>)}
    </aside>}
  </section>;
}
