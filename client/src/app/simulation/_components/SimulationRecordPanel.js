'use client';

import { useState } from 'react';
import policy from '../../../../../shared/simulationRecordPolicy.cjs';

function settlementText(summary) {
  if (summary?.devRunTainted) return '수동 조작으로 전적과 LP가 제외되었습니다.';
  switch (summary?.rewardStatus) {
    case 'replay': return '다시 관전한 경기에는 전적과 LP를 추가하지 않습니다.';
    case 'evaluation': return '평가용 경기에는 전적과 LP를 추가하지 않습니다.';
    case 'local_unverified': return '손님 경기는 기기에만 보관하며 계정 LP가 지급되지 않습니다.';
    case 'no_winner': return '생존자가 없어 계정 전적과 LP를 지급하지 않습니다.';
    case 'owner_changed': return '계정이 변경되었거나 세션이 만료되었습니다. 시작한 계정의 기록소에서 정산 여부를 확인하세요.';
    case 'save_failed': return '계정에 저장되었는지 확인하지 못했습니다. 같은 경기로 다시 확인할 수 있습니다.';
    case 'client_reported': return (summary.receiptDuplicate ? '기존 영수증 확인 · 중복 지급 없음' : '개인 경기 영수증 확인')
      + (summary.eligibility?.reason === 'too_few_participants' ? ' · 참가자 수가 2명 미만이라 LP 미지급' : ' · 지급 ' + summary.rewardLP + ' LP');
    default: return '계정 정산을 확인하는 중입니다.';
  }
}

export default function SimulationRecordPanel({ resultSummary, onExportBattleLog }) {
  const [busy, setBusy] = useState(false);
  async function retry() {
    if (busy) return;
    setBusy(true);
    try { await resultSummary.retryAccountSave(); } finally { setBusy(false); }
  }
  return <section className="sim-replay-result" aria-label="개인 경기와 보상 기준">
    <p role="status">{settlementText(resultSummary)}</p>
    {resultSummary?.retryAccountSave ? <button type="button" disabled={busy} onClick={retry}>
      {busy ? '정산 확인 중' : '같은 경기 저장 다시 시도'}</button> : null}
    <details>
      <summary>개인 기록 · 업적 · LP 자격표</summary>
      <p>{policy.RECORD_NOTICE} 이전 전적도 개인 기록으로 유지합니다.</p>
      <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', lineHeight: 1.7, fontSize: '0.9em' }}>
        <thead><tr><th scope="col">경기</th><th scope="col">계정 전적</th><th scope="col">업적 집계</th>
          <th scope="col">LP</th><th scope="col">경쟁 순위</th></tr></thead>
        <tbody>{policy.SIMULATION_RECORD_CASES.map((row) => <tr key={row.label}>
          <th scope="row">{row.label}</th>
          {[row.personal, row.achievements, row.reward, row.competitive].map((enabled, index) =>
            <td key={index}>{enabled ? '대상' : '제외'}</td>)}
        </tr>)}</tbody>
      </table>
      </div>
      <p>계정 경기의 참가자가 2명 이상이고 우승자가 명단에 있으면 기본 50 LP를 지급합니다. 우승자 또는 우승 팀원 예측 적중 시 100 LP를 더합니다. 경기 크레딧은 계정에 지급하지 않습니다.</p>
    </details>
    <details>
      <summary>파일별 용도와 오류 신고 자료</summary>
      <p>버튼을 누르면 브라우저 다운로드 폴더에 저장을 요청합니다. 자동으로 전송하지 않습니다. 공유 전 시드와 직접 입력한 이름을 확인하세요.</p>
      <ul>
        <li>진단 JSON · diagnostic · 엔진 버전, 시드, 시각, 최근 사건, 정산 상태를 담습니다. 이름·계정·잔액과 원문 로그는 제외합니다.</li>
        <li>경기 JSON · log · 시작 조건과 전체 사건을 담습니다. 상세 재현에 쓰이며 참가자 이름과 사용자 제작 자료를 포함할 수 있습니다.</li>
        <li>MD · log · 읽기용 전투 기록입니다. 시작 조건을 담지 않습니다.</li>
        <li>성능 JSON · observer · 관전 성능 진단 패널에서 측정 후 받습니다. 화면 지연 분석용입니다.</li>
      </ul>
      <p>파일을 직접 불러오는 기능은 없습니다. 같은 엔진에서 다시 관전하려면 기기의 경기 보관함에서 동일 재경기를 선택하세요.</p>
      {onExportBattleLog ? <button type="button" onClick={() => onExportBattleLog('diagnostic')}>문제 진단 JSON 저장</button> : null}
    </details>
  </section>;
}
