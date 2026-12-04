'use client';

import { useState } from 'react';
import { GameControlButton } from '../../_components/GamePlayPrimitives';

function MonumentAssignment({ model, blocked, onAssign }) {
  const [deedId, setDeedId] = useState('');
  const [successorId, setSuccessorId] = useState('');
  const [targetId, setTargetId] = useState('');
  const deed = model.deeds.find(option => option.id === deedId);
  const successor = model.successors.find(option => option.id === successorId)
    || (model.successors.length === 1 ? model.successors[0] : null);
  const kind = model.record?.kind || deed?.kind;
  const targets = model.targets[kind] || [];
  const target = targets.find(option => option.id === targetId);

  if (!model.successors.length) return <p>인계를 마친 활동 후계자가 있어야 과제를 맡길 수 있습니다.</p>;
  if (!model.record && !model.deeds.length) return <p>새길 수 있는 시조의 제작·건설 또는 연구 업적이 기록되어 있으면 이곳에 표시됩니다.</p>;
  return <div className="primitive-monument-legacy__form">
    {model.canRetask ? <p>직접 참여할 수 있는 후계자와 연구 목표를 다시 지정하세요. 기념물에 새긴 업적을 이어받습니다.</p> : null}
    {!model.record ? <label className="game-save-json-field"><span>새길 시조의 업적</span>
      <select value={deed?.id || ''} disabled={blocked} onChange={event => {
        setDeedId(event.target.value);
        setTargetId('');
      }}>
        <option value="">업적 선택</option>
        {model.deeds.map(option => <option key={option.id} value={option.id}>{option.founderName} · {option.label} · {option.date}</option>)}
      </select>
    </label> : null}
    <label className="game-save-json-field"><span>담당 후계자</span>
      <select value={successor?.id || ''} disabled={blocked} onChange={event => setSuccessorId(event.target.value)}>
        <option value="">후계자 선택</option>
        {model.successors.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
    </label>
    <label className="game-save-json-field"><span>{kind === 'project' ? '공공사업' : kind === 'research' ? '연구할 기술' : '후계 과제'}</span>
      <select value={target?.id || ''} disabled={blocked || !targets.length} onChange={event => setTargetId(event.target.value)}>
        <option value="">{kind && !targets.length ? '지정 가능한 목표 없음' : '목표 선택'}</option>
        {targets.map(option => <option key={option.id} value={option.id}>{option.label} · {option.detail}</option>)}
      </select>
    </label>
    <p>과제를 맡기면 선택한 공공사업 또는 기술이 현재 운영 목표로 지정됩니다.</p>
    <GameControlButton action="archive" cue="off" disabled={blocked || !successor || !target}
      onClick={() => onAssign?.({ deedId: deed?.id, successorId: successor.id, targetId: target.id })}>
      {model.canRetask ? '연구 과제 다시 맡기기' : '업적을 새기고 과제 맡기기'}
    </GameControlButton>
  </div>;
}

export default function PrimitiveArchiveMonumentControl({ model, blocked = false, onAssign, onResearch, onSelectProject, onOpenResearch }) {
  if (!model) return null;
  const record = model.record;
  const complete = record && record.completedYear !== null;
  return <section className="primitive-monument-legacy" aria-label="석조 기념물 시조 업적과 후계 과제">
    <h3>석조 기념물 · 시조 업적과 후계 과제</h3>
    {record ? <>
      <dl className="primitive-operations__rows">
        <div><dt>새긴 업적</dt><dd>{record.founderName} · {record.deedLabel} · {record.deedDate}</dd></div>
        <div><dt>담당 후계자</dt><dd>{record.successorName} · 정착 {record.assignedYear}년 지정</dd></div>
        <div><dt>과제</dt><dd>{record.targetName} · {record.progress}/{record.total}{record.kind === 'research' ? ' RP' : ' 작업'}</dd></div>
        {record.kind === 'research' ? <div><dt>후계자의 직접 연구</dt><dd>{record.directResearchPoints} RP</dd></div>
          : <div><dt>공동체 건설</dt><dd>{record.materialPaid ? '착수 자재 투입 완료' : '착수 자재 확보 중'}</dd></div>}
        {complete ? <div><dt>실제 달성</dt><dd>{record.targetName} {record.kind === 'research' ? '연구 완료' : '공동체 완공'} · 정착 {record.completedYear}년</dd></div> : null}
      </dl>
      {!complete && !model.canRetask && !model.ended ? <div className="primitive-annual-links">
        {record.kind === 'project' && !record.targetSelected && !record.targetDone ? <GameControlButton action="target" cue="off"
          disabled={blocked} onClick={() => onSelectProject?.(record.targetId)}>과제 사업을 현재 목표로 지정</GameControlButton> : null}
        {record.kind === 'research' ? <>
          <GameControlButton action="research" cue="off" disabled={blocked || !record.canStudy}
            onClick={onResearch}>담당 후계자가 직접 연구 · 1 AP</GameControlButton>
          <GameControlButton action="target" cue="off" onClick={() => onOpenResearch?.(record.targetId)}>과제 기술 보기</GameControlButton>
        </> : null}
      </div> : null}
    </> : null}
    {model.canAssign ? <MonumentAssignment key={record ? `${record.successorId}:${record.targetId}` : 'new'}
      model={model} blocked={blocked} onAssign={onAssign} /> : null}
  </section>;
}
