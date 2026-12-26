import assert from 'node:assert/strict';
import './register-simulation-modules.mjs';

const { actor, effect, skill, runCombatScenario } = await import('./run-combat-scenario.mjs');
const lib = '../../src/app/simulation/_lib/';
const { runHuntAction } = await import(lib + 'phaseHuntActionRuntime.js');
const { runPvpActionLoop } = await import(lib + 'phasePvpActionLoopRuntime.js');
const { advanceTimedWildlifeEffects, getWildlifeCombatRoster } = await import(lib + 'wildlifeCombatRuntime.js');
const { advanceSpatialMovement } = await import(lib + 'combatSpatialRuntime.js');
const { createSeedRng } = await import(lib + 'randomSeedRuntime.js');
const { getRuleset } = await import('../../src/utils/rulesets.js');
const { updateEffects } = await import('../../src/utils/statusLogic.js');
const { withSimulationRandom } = await import('../../src/utils/simulationRandom.js');

// 첫 담당자가 알파의 실제 타격으로 사망하게 한다. 사망·인계·시전·정산 사건은
// 모두 경기 코드가 발행하며 관측용 함수는 명단이나 사냥 상태를 바꾸지 않는다.
export async function runCastingBossHandoff(ultimateType) {
  const start = 100, duration = 22;
  const ruleset = structuredClone(getRuleset('ER_S11'));
  Object.assign(ruleset.ai, { escapeHpBelow: 0, recoverHpBelow: 0, huntRetreatHpRatio: 0.05 });
  Object.assign(ruleset.pvp, { criticalFleeChance: 0, criticalFleeHpBelow: 0 });
  const hunter = (who, attackSpeed) => actor(who, {
    teamId: 'team:1', mapId: 'hunt-map', _actionCycleKey: '2:100',
    activeEffects: [], equipped: {}, simCredits: 0,
    stats: { maxHp: 1000, attackPower: 45, defense: 20, attackSpeed, moveSpeed: 3.5, attackRange: 2, sightRange: 12 },
  });
  const owner = hunter('owner', 1), successor = hunter('fast', 1.5);
  successor.characterSkills = {
    q: skill({ name: '사냥 일반 기술', flatDamage: [25], range: 8, cooldownSec: 2, castDelaySec: 0.25 }),
    r: skill({ name: '대인전 전용 궁극기', type: ultimateType, range: 8, cooldownSec: 60, castDelaySec: 0.25,
      ...(ultimateType === 'shield_skill'
        ? { shield: [120], flatDamage: [0], supportTargetScope: 'self', durationSec: 4 }
        : { flatDamage: [2000] }) }),
  };
  const roster = [owner, successor, hunter('slow', 0.5)];
  const world = { bosses: { alpha: { alive: true, zoneId: 'zone' } },
    wildlife: { zone: 0 }, wildlifeSpecies: { zone: [] } };
  const material = { _id: 'mithril', name: '미스릴', type: 'material', tier: 4 };
  const state = { phaseSurvivors: roster, updatedSurvivors: roster, nextDay: 2, nextPhase: 'morning', phaseIdxNow: 2,
    ruleset, nextSpawn: world, mapObj: { zones: [{ zoneId: 'zone', name: '알파 출현 지역' }] },
    publicItems: [material], itemMetaById: { mithril: material }, itemNameById: { mithril: material.name },
    craftables: [], forbiddenIds: new Set(), battleSettings: { characterSkillsEnabled: true } };
  const events = [], deaths = [];
  let offset = 0, advanced = 0, frames = 0;
  const clock = () => start + offset;
  const actions = {
    atNow: () => ({ day: 2, phase: 'morning', sec: clock() }),
    emitRunEvent: (kind, payload, at) => events.push(structuredClone({ ...payload, subkind: payload.kind, kind, at })),
    emitDeathRunEventOnce: who => deaths.push(who._id),
    reserveActionSecond: seconds => { offset = Math.min(duration, Math.round((offset + seconds) * 1e6) / 1e6); },
    advanceWorld: ({ survivorMap }) => {
      const elapsedSec = offset - advanced;
      if (elapsedSec <= 0) return;
      const timing = { elapsedSec, startSec: start + advanced };
      advanceSpatialMovement(getWildlifeCombatRoster([...survivorMap.values()]), timing.startSec, elapsedSec);
      for (const [id, row] of survivorMap) survivorMap.set(id, updateEffects(row, timing));
      advanceTimedWildlifeEffects([...survivorMap.values()], timing);
      advanced = offset;
    },
    publishActionFrame: async () => { assert.ok(++frames < 2000, '보스 교전 시계가 진행되어야 한다.'); },
  };
  const started = withSimulationRandom(() => 0, () => runHuntAction({ state: { ...state,
    actor: owner, rewardRoster: roster, currentActionSec: clock, deferHuntSettlement: true, didMove: true }, actions }));
  assert.equal(started.pending, true);
  const target = owner._wildlifeHunt.target;
  owner.hp = 30;
  owner.activeEffects = [effect('기절', 5)];
  target._spatial = { ...owner._spatial };
  target.stats.attackPower = 100;
  target._basicAttackReadyAtSec = start;
  const random = createSeedRng('boss-team-combat');
  let combat;
  withSimulationRandom(random, () => {
    combat = runPvpActionLoop({ state: { ...state,
      phaseDurationSec: duration, currentActionSec: clock, getPhaseRuntimeOffsetSec: () => offset }, actions });
  });
  const result = await combat;
  assert.deepEqual(deaths, [owner._id]);
  assert.deepEqual(result.newDeadIds, [owner._id]);
  const handoffs = events.filter(row => row.kind === 'hunt_transfer');
  assert.equal(handoffs.length, 1);
  const transfer = handoffs[0];
  assert.equal(transfer.reason, '사망');
  assert.equal(transfer.previousOwnerId, owner._id);
  assert.equal(transfer.who, successor._id);
  assert.equal(transfer.wildlifeId, target._id);
  assert.equal(transfer.subkind, 'alpha');
  const after = events.slice(events.indexOf(transfer) + 1);
  const ends = events.filter(row => row.kind === 'hunt_end');
  assert.equal(ends.length, 1);
  assert.equal(ends[0].who, successor._id);
  assert.equal(ends[0].encounterId, transfer.encounterId);
  assert.equal(ends[0].outcome, 'victory');
  assert.equal(events.filter(row => row.kind === 'hunt_settlement' && row.defeated).length, 1);
  const inherited = after.slice(0, after.indexOf(ends[0])).filter(row => row.who === successor._id);
  const q = inherited.find(row => row.kind === 'skill_cast' && row.slot === 'q' && row.targetId === target._id);
  assert.ok(q, '인계 후 새 담당자가 일반 기술을 실제 시전해야 한다.');
  assert.ok(inherited.some(row => row.kind === 'damage' && row.castId === q.castId && row.type === 'skill'));
  assert.ok(!events.some(row => ['skill_cast', 'skill', 'skill_armed'].includes(row.kind) && row.slot === 'r'),
    '인계 후에도 공격·자기 보호 궁극기를 사냥에 쓰면 안 된다.');

  // 사냥을 마친 동일 대원과 동일 기술을 그대로 대인전에 넣어 비활성 R로 통과하는 일을 막는다.
  const survivor = result.survivorMap.get(successor._id);
  assert.ok(survivor.hp > 0 && !survivor._wildlifeHunt);
  assert.ok(!survivor.skillState?.r?.cooldownUntil);
  const enemy = actor('enemy', { mapId: 'hunt-map', teamId: 'team:2', _spatial: { ...survivor._spatial },
    hp: 3000, maxHp: 3000, stats: { ...survivor.stats, maxHp: 3000, attackPower: 80 } });
  const pvp = await runCombatScenario([survivor, enemy], { startSec: start + duration, duration: 5,
    settings: { characterSkillsEnabled: true } });
  const cast = pvp.events.find(row => row.kind === 'skill_cast' && row.slot === 'r' && row.who === successor._id);
  assert.ok(cast, '사냥을 마친 담당자는 적 팀과 싸울 때 같은 궁극기를 쓸 수 있어야 한다.');
  assert.equal(cast.targetId, ultimateType === 'shield_skill' ? successor._id : enemy._id);
  assert.ok(pvp.events.some(row => row.kind === 'skill' && row.castId === cast.castId
    && (ultimateType === 'shield_skill' ? row.shield > 0 : row.damage > 0)), '실제 피해 또는 보호막이 반영되어야 한다.');
  return { events, witness: { ultimateType, owner: transfer.previousOwnerId, successor: transfer.who,
    transferredAt: transfer.at.sec, normalCastAt: q.at.sec, settledAt: ends[0].at.sec, pvpUltimateAt: cast.at.sec } };
}
