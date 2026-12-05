import GameActionIcon from '../../_components/GameActionIcon';
import { ActionButton, SmallStat } from '../../_components/GamePlayPrimitives';
import {
  battleAction,
  feedStudentAction,
  nextDayAction,
} from '../_lib/tonkatsuTeacherEngine';
import { TonkatsuPanelTitle } from './TonkatsuVisuals';

export default function TonkatsuStudentsTab(props) {
  const {
    canAct,
    recipeId,
    setState,
    setStudentId,
    state,
    student,
    studentId,
    winRatePreview,
  } = props;

  return (
    <>
              <section className="games-detail-grid">
                <section className="games-panel">
                  <TonkatsuPanelTitle action="tonkatsu-service" title="학생 지원" meta={student.name} />
                  <label className="game-save-json-field tonkatsu-student-selector">
                    <span className="tonkatsu-selector-label"><GameActionIcon action="serve" label="지원 학생" />지원 학생</span>
                    <select data-game-sfx-change="tonkatsuStudentSelect" value={studentId} onChange={(event) => setStudentId(event.target.value)}>
                      {state.students.map((item) => (
                        <option value={item.id} key={item.id}>{item.name} · {item.role}</option>
                      ))}
                    </select>
                  </label>
                  <div className="games-rank-split">
                    <SmallStat label="HP" value={`${student.currentHp}/${student.hp}`} />
                    <SmallStat label="사기" value={student.morale} />
                    <SmallStat label="승률" value={student.currentHp > 0 ? `${winRatePreview}%` : '회복 필요'} />
                    <SmallStat label="치명타" value={`${Math.round(Number(student.crit || 0) * 100)}%`} />
                    <SmallStat label="회피" value={`${Math.round(Number(student.eva || 0) * 100)}%`} />
                    <SmallStat label="공격 속도" value={`x${Number(student.attackSpeed || 1).toFixed(2)}`} />
                  </div>
                  <p className="tonkatsu-student-note">
                    {student.notes} · 선호 #{student.pref} / 약점 #{student.weak}
                  </p>
                  <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
                    <ActionButton action="serve" cue="off" disabled={!canAct} onClick={() => setState((current) => feedStudentAction(current, studentId, recipeId))}>선택 메뉴 배식</ActionButton>
                    <ActionButton action="combat" cue="off" disabled={!canAct || student.currentHp <= 0} onClick={() => setState((current) => battleAction(current, studentId))}>
                      {student.currentHp > 0 ? '전투 진행' : '회복 후 전투 가능'}
                    </ActionButton>
                    <ActionButton action="advance" cue="off" disabled={!canAct} onClick={() => setState((current) => nextDayAction(current))}>다음 영업일</ActionButton>
                  </div>
                </section>
              </section>
    </>
  );
}
