import { STUDENTS, normalizeEquipment } from '../primitiveArchiveData.js';
import { topicParticle } from '../primitiveArchiveText.js';
import { normalizeFounderHistory } from '../primitiveArchiveFounders.js';
import { LINEAGE_RULES, retireLineageActor, observeLineageArrival } from '../primitiveArchiveLineage.js';
import { runAncestralRite } from '../primitiveArchiveAncestralFaith.js';
import { normalizeState, addLog, hasTechPassive, passiveStackCount } from './state.js';

export function getPartyCap(state) {
  const current = normalizeState(state);
  return 3
    + (hasTechPassive(current, 'PARTY_CAP_UP') ? 1 : 0)
    + (hasTechPassive(current, 'PARTY_CAP_UP_2') ? 1 : 0)
    + (hasTechPassive(current, 'CIVIC_LAW_PARTY_CAP_UP') ? 1 : 0)
    + (hasTechPassive(current, 'FEUDAL_PARTY_CAP_UP') ? 1 : 0)
    + (hasTechPassive(current, 'ESTATES_PARTY_CAP_UP') ? 1 : 0)
    + (hasTechPassive(current, 'STANDING_ARMY_PARTY_CAP_UP') ? 1 : 0)
    + (hasTechPassive(current, 'SOCIAL_CONTRACT_PARTY_CAP_UP') ? 1 : 0)
    + Math.ceil(passiveStackCount(current, 'MODERN_MILITARY_CIVIC_STACK') / 2);
}

function makePartyMember(student) {
  return {
    ...student,
    hp: 100,
    hunger: 12,
    stamina: 100,
    bodyTemp: 37,
  };
}

export function recruitablePartyRows(state) {
  const current = normalizeState(state);
  const joinedIds = new Set([...current.party.map((member) => member.id),
    ...(current.lineage?.mode === 'hybrid' ? current.lineage.members.map(member => member.actorId) : [])]);
  const partyCap = getPartyCap(current);
  return STUDENTS
    .filter((student) => !joinedIds.has(student.id))
    .map((student) => ({
      ...student,
      canRecruit: !current.ended && current.party.length < partyCap
        && (current.lineage.mode !== 'hybrid' || current.lineage.members.length + current.lineage.prepared.length < LINEAGE_RULES.memberLimit),
      partyCap,
      currentPartySize: current.party.length,
    }));
}

export function recruitPartyMemberAction(state, studentId = '') {
  const current = normalizeState(state);
  if (current.ended) return addLog(current, '종료된 런에는 대원을 합류시킬 수 없습니다. 새 런을 시작해 주세요.');
  const partyCap = getPartyCap(current);
  if (current.party.length >= partyCap) {
    return addLog(current, `파티 인원이 이미 최대입니다. (${current.party.length}/${partyCap})`);
  }
  if (current.lineage.mode === 'hybrid' && current.lineage.members.length + current.lineage.prepared.length >= LINEAGE_RULES.memberLimit) {
    return addLog(current, '생애 기록 정원에 도달하여 새 대원을 합류시킬 수 없습니다.');
  }

  const joinedIds = new Set([...current.party.map((member) => member.id),
    ...(current.lineage?.mode === 'hybrid' ? current.lineage.members.map(member => member.actorId) : [])]);
  const student = studentId
    ? STUDENTS.find((entry) => entry.id === studentId)
    : STUDENTS.find((entry) => !joinedIds.has(entry.id));
  if (!student) return addLog(current, '합류시킬 학생 후보가 없습니다.');
  if (joinedIds.has(student.id)) return addLog(current, `${topicParticle(student.name)} 이미 파티에 있습니다.`);

  const member = makePartyMember(student);
  const party = [...current.party, member];
  const next = observeLineageArrival({
    ...current,
    party,
    equipment: normalizeEquipment(current.equipment, party),
  }, member);
  return addLog({ ...next, founderHistory: normalizeFounderHistory(next.founderHistory, next) },
    `${member.name} 파티 합류. (파티 ${party.length}/${partyCap})`);
}

export function retireFounderAction(state, actorId) {
  const current = state;
  const result = retireLineageActor(current, actorId);
  return addLog(result.ok ? result.state : current, result.ok ? result.message : result.reason);
}

export function ancestralRiteAction(state, actorId, founderId, domain) {
  const current = state;
  const result = runAncestralRite(current, { actorId, founderId, domain });
  // The offering consumes real stock; it is not a free research/action turn.
  return addLog(result.ok ? result.state : current, result.ok ? result.message : result.reason);
}
