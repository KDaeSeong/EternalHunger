import { formatClock } from '../_lib/simulationFormattingRuntime.js';

// These are observer segments, not match victories. Group local exchanges only
// after six game seconds without another strike. Never inspect a future row.
export const CLASH_QUIET_SECONDS = 6;
const resultKinds = new Set(['battle', 'elimination', 'dimension_rift_defeat']);

function participants(event) {
  if (event.kind === 'battle') return [event.a, event.b];
  if (event.kind === 'elimination') return [event.who, event.victimId];
  return [event.by, event.who];
}

function targetHpLoss(event) {
  const target = event.health?.target;
  if (event.health?.version !== 1 || target?.id !== String(event.b)
    || !Number.isFinite(target.before?.hp) || !Number.isFinite(target.after?.hp)) return null;
  return Math.max(0, target.before.hp - target.after.hp);
}

export function describeLastClash({ rows, members, matchSec, isGameOver, zoneName = String, nameOf = () => '' }) {
  const watched = id => members.has(String(id));
  let first, last;
  const hits = [];
  const loot = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const { event, sec } = rows[i];
    if (sec > matchSec) continue;
    if (first ? first.sec - sec > CLASH_QUIET_SECONDS : !isGameOver && matchSec - sec > 45) break;
    if (event.kind === 'gain' && event.source === 'pvp' && watched(event.who) && event.qty > 0 && Number.isFinite(event.qty)) {
      loot.push({ event, sec });
      continue;
    }
    if (!resultKinds.has(event.kind) || !event.zoneId) continue;
    const [attacker, target] = participants(event);
    if (!attacker || !target || watched(attacker) === watched(target)) continue;
    if (!last && !isGameOver && matchSec - sec < CLASH_QUIET_SECONDS) return null;
    if (last && last.event.zoneId !== event.zoneId) continue;
    first = rows[i];
    last ||= first;
    hits.push({ event, sec, dealt: watched(attacker) });
  }
  if (!last) return null;

  let kills = 0, losses = 0, credits = 0, items = 0, alliedHp = 0, enemyHp = 0;
  let enemyDown = 0, allyDown = 0, healthSamples = 0;
  const claims = new Set();
  let turningPoint = '';
  for (const { event, sec, dealt } of hits) {
    if (event.kind === 'elimination') {
      if (dealt) {
        kills++;
        claims.add(JSON.stringify([sec, event.who, event.victimId]));
      } else losses++;
      const side = dealt ? '아군' : '적군';
      if (!turningPoint) {
        const finish = { critical_flee: '빈사 추격', character_skill_splash: '스킬 피해', equipment_effect: '장비 효과' }[event.reason];
        const detail = finish || (event.assistIds?.length ? `협공 · 처치 지원 ${event.assistIds.length}명` : '');
        const attacker = nameOf(event.who), target = nameOf(event.victimId);
        const kill = attacker && target ? `${attacker} → ${target} 처치` : '';
        turningPoint = [detail && side + ' ' + detail, kill].filter(Boolean).join(' · ');
      }
    } else if (event.kind === 'dimension_rift_defeat') {
      if (dealt) enemyDown++;
      else allyDown++;
    } else {
      const loss = targetHpLoss(event);
      if (loss == null) continue;
      healthSamples++;
      if (dealt) enemyHp += loss;
      else alliedHp += loss;
    }
  }
  for (const { event, sec } of loot) {
    // Only item transfers linked to a kill count. No assumed kill bonus, shop or account credits.
    if (!claims.has(JSON.stringify([sec, event.who, event.from]))) continue;
    if (event.itemId === 'CREDITS') credits += event.qty;
    else if (event.itemId) items += event.qty;
  }
  const outcome = kills > losses ? '처치 우세' : losses > kills ? '처치 열세' : kills ? '동수 교환'
    : enemyDown || allyDown ? '차원의 틈' : '처치 없이 종료';
  const drops = [credits && `+${credits} Cr`, items && `아이템 ${items}개`].filter(Boolean);
  const evidence = [turningPoint,
    healthSamples && `피격 시 체력 감소 · 아군 ${Math.round(alliedHp)} / 적군 ${Math.round(enemyHp)}`,
    (enemyDown || allyDown) && `전투 불능 · 아군 ${allyDown}명 / 적군 ${enemyDown}명`,
  ].filter(Boolean);
  return {
    lastSec: last.sec, clock: formatClock(last.sec), zoneId: last.event.zoneId, zone: zoneName(last.event.zoneId), outcome,
    score: `${kills}처치 · ${losses}사망`, evidence,
    gains: drops.length ? '전리품 ' + drops.join(' · ') : '전리품 기록 없음',
  };
}
