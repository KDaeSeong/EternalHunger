'use client';

import { useMemo, useState } from 'react';
import { getErSubjectPreset } from '../../../utils/erMeta.js';
import { applyQuickSetup, describeSkillSupport, hasFixedWeapon, quickSetupChoices, QUICK_SETUP_OPTIONS } from '../_lib/characterQuickSetup.js';
import { roleName } from '../_lib/characterRoles.js';
import { getGuestEquipmentGoalOptions } from '../../simulation/_lib/guestEquipmentGoalRuntime.js';
import './characterQuickSetup.css';

const noItems = [];

export default function CharacterQuickSetup({ draft, items = noItems, onApply }) {
  const [option, setOption] = useState(() => {
    const preset = getErSubjectPreset(draft.erSubject || draft.name);
    return preset ? `subject/${preset.code}` : QUICK_SETUP_OPTIONS.find(row => row.id === draft.erRole)?.id || 'tank';
  });
  const [selected, setSelected] = useState([]);
  const [receipt, setReceipt] = useState('');
  const choices = useMemo(() => quickSetupChoices(option), [option]);
  const fixed = hasFixedWeapon(draft);
  const weapon = selected.includes('weaponType') && !fixed ? choices[1].value : draft.weaponType || draft.erWeapons?.[0] || choices[1].value;
  const examples = useMemo(() => getGuestEquipmentGoalOptions({ weaponType: weapon }, items, 'hero', 'weapon')
    .slice(0, 2).map(item => item.name), [weapon, items]);
  const current = (key) => {
    if (key === 'erRole') return roleName(draft.erRole);
    if (key === 'weaponType') return draft.erWeapons?.join('·') || draft.weaponType || '자동';
    if (key === 'tacticalSkill') return draft.tacticalSkill || '미지정';
    const skill = draft.characterSkills?.[key];
    return skill?.enabled ? (skill.name || '이름 미정') : skill?.name ? `${skill.name} (중지)` : '미사용';
  };
  function apply() {
    const patch = applyQuickSetup(draft, option, selected);
    if (!Object.keys(patch).length) return;
    onApply(patch);
    setReceipt(`${choices.filter(row => selected.includes(row.key)).map(row => row.label).join('·')} 변경 · 저장 전에는 취소할 수 있습니다.`);
    setSelected([]);
  }
  return <details className="eh-quick-setup">
    <summary>무료 간편 설정 · 역할과 추천 기술</summary>
    <p>교체할 항목만 선택합니다. 선택하지 않은 칸과 패시브·능력치·직접 지정 장비는 그대로 둡니다.</p>
    <label>추천 기준
      <select value={option} onChange={event => { setOption(event.target.value); setSelected([]); setReceipt(''); }}>
        {['role', 'subject'].map(group => <optgroup key={group} label={group === 'role' ? '사용자 역할' : '이터널 리턴 실험체 참고'}>
          {QUICK_SETUP_OPTIONS.filter(row => row.source === group).map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
        </optgroup>)}
      </select>
    </label>
    <small>실험체를 고르면 비슷한 역할의 기본 Q·W·E·R을 제안합니다. 원작 고유 기술·능력치 보정은 추가하지 않습니다.</small>
    <div className="eh-quick-options">
      {choices.map(row => <label key={row.key}>
        <input type="checkbox" disabled={row.key === 'weaponType' && fixed} checked={selected.includes(row.key)}
          onChange={event => setSelected(event.target.checked ? [...selected, row.key] : selected.filter(key => key !== row.key))} />
        <span><b>{row.label}</b> {current(row.key)} → {row.text}</span>
      </label>)}
    </div>
    <p>{fixed ? '지정 무기 목표 유지 · 목표를 해제한 뒤 무기를 변경할 수 있습니다.'
      : `장비 예시 · 영웅 ${weapon}${examples.length ? ' (' + examples.join('·') + ')' : ''} → 전설 → 초월. 빈 칸만 경기 시작 시 자동 추천합니다.`}</p>
    <button type="button" disabled={!selected.length} onClick={apply}>선택한 {selected.length}개 항목 적용</button>
    {receipt && <p role="status">{receipt}</p>}
  </details>;
}

export function CharacterSkillSupport({ skill, slot, resource }) {
  const { details, warnings } = describeSkillSupport(skill, slot, resource);
  return <section className="eh-skill-support" aria-label="경기 적용 미리보기">
    <b>경기 적용 · {slot === 'passive' ? '패시브' : slot.toUpperCase()}</b>
    {details.map((line, i) => <span key={i}>{line}</span>)}
    {warnings.length > 0 && <div role="status">{warnings.map((line, i) => <p key={i}>{line}</p>)}</div>}
    <details>
      <summary>기술별 지원 범위</summary>
      <p>기본 공격 강화는 다음 기본 공격에 실립니다. 공격 스킬은 대상 주위 적에게 광역 피해를 줄 수 있습니다.</p>
      <p>돌진·후퇴는 같은 전장 안에서 발동합니다. 회복·보호막·정화는 허용된 대상 한 명을 고릅니다.</p>
      <p>지속 효과는 상태와 시간을 직접 지정합니다. 패시브는 상시 능력치에 적용됩니다. 설명에만 적은 효과는 발동하지 않습니다.</p>
      <p>시전 시 자원을 소비하며, 대상 사망·거리 이탈 등으로 취소되면 돌려받지 못합니다.</p>
    </details>
  </section>;
}
