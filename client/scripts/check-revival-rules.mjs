import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';

// Exercise actual dependencies as well as the phase function. Import-stripping
// previously hid integration errors and replaced production revival behavior.
const { runPhaseRevival } = await import('../src/app/simulation/_lib/phaseRevivalRuntime.js');
const { worldPhaseIndex: phaseIndex } = await import('../src/app/simulation/_lib/worldTime.js');
const { withSimulationRandom } = await import('../src/utils/simulationRandom.js');
const { initializeSpatialPosition } = await import('../src/app/simulation/_lib/combatSpatialRuntime.js');

const reviveCfg = {
  corpseWindowSec: 30,
  corpseInteractSec: 5,
  autoCutoff: { day: 2, timeOfDay: 'night' },
  teamWipeProtectionCutoff: { day: 2, timeOfDay: 'day' },
  paidStart: { day: 3, timeOfDay: 'day' },
  paidCutoff: { day: 5, timeOfDay: 'day' },
  paidCostBase: 200,
  paidCostPerUse: 0,
  hpRatio: 0.65,
};

const mapObj = {
  zones: [
    { zoneId: 'alley' },
    { zoneId: 'temple' },
    { zoneId: 'hotel' },
  ],
};

function actor(id, teamId, fields = {}) {
  return {
    _id: id,
    name: id,
    teamId,
    teamName: teamId,
    hp: 100,
    maxHp: 100,
    zoneId: 'alley',
    ...fields,
  };
}

function runCase({ dead, survivors = [], day, phase, kiosks = [], forbiddenIds = new Set(), ruleset }) {
  const logs = [];
  const events = [];
  let deadState = dead;
  const result = runPhaseRevival({
    state: {
      canReviveThisMatch: true,
      dead: deadState,
      forbiddenIds,
      ruleset,
      kiosks,
      mapObj,
      phaseIdxNow: phaseIndex(day, phase),
      phaseStartSec: 0,
      reviveCfg,
      survivors,
    },
    actions: {
      addLog: (msg, kind) => logs.push({ msg, kind }),
      emitRunEvent: (kind, payload) => events.push({ kind, payload }),
      setDead: (updater) => {
        deadState = typeof updater === 'function' ? updater(deadState) : updater;
      },
    },
  });
  return { result, logs, events, deadState, survivors };
}

{
  const dead = [actor('dead-a', 'A', { hp: 0, deadAtPhaseIdx: phaseIndex(2, 'morning') })];
  const out = runCase({ dead, day: 2, phase: 'morning' });
  assert.equal(out.result.revivedNow.length, 1, '2일차 낮까지는 전멸이어도 부활해야 합니다.');
  assert.equal(out.events[0]?.payload?.method, 'auto');
}

{
  const dead = [actor('dead-a', 'A', { hp: 0, deadAtPhaseIdx: phaseIndex(2, 'morning') })];
  const survivors = [actor('alive-a', 'A', { zoneId: 'temple' })];
  const out = runCase({ dead, survivors, day: 2, phase: 'night' });
  assert.equal(out.result.revivedNow.length, 1, '2일차 밤에는 팀 생존 시 자동 부활해야 합니다.');
  assert.equal(out.events[0]?.payload?.method, 'auto');
}

{
  const dead = [actor('dead-a', 'A', { hp: 0, deadAtPhaseIdx: phaseIndex(2, 'morning') })];
  const out = runCase({ dead, day: 2, phase: 'night' });
  assert.equal(out.result.revivedNow.length, 0, '2일차 밤 전멸 상태에서는 자동 부활하면 안 됩니다.');
}

{
  const dead = [actor('dead-a', 'A', { hp: 0, deadAtPhaseIdx: phaseIndex(2, 'night'), simCredits: 80 })];
  const survivors = [actor('alive-a', 'A', { zoneId: 'hotel', simCredits: 150 })];
  const out = runCase({ dead, survivors, day: 3, phase: 'morning', kiosks: [{ zoneId: 'hotel' }] });
  assert.equal(out.result.revivedNow.length, 1, '3일차 낮부터 키오스크 유료 부활이 가능해야 합니다.');
  assert.equal(out.events[0]?.payload?.method, 'kiosk_paid');
  assert.equal(out.result.revivedNow[0].zoneId, 'hotel');
  assert.equal(out.result.revivedNow[0].simCredits, 0, '사망자 크레딧이 먼저 차감되어야 합니다.');
  assert.equal(out.survivors[0].simCredits, 30, '부족분은 팀원 크레딧에서 차감되어야 합니다.');
}

{
  const dead = [actor('dead-a', 'A', { hp: 0, deadAtPhaseIdx: phaseIndex(4, 'night'), simCredits: 200 })];
  const survivors = [actor('alive-a', 'A', { zoneId: 'hotel', simCredits: 0 })];
  const out = runCase({ dead, survivors, day: 5, phase: 'morning', kiosks: [{ zoneId: 'hotel' }] });
  assert.equal(out.result.revivedNow.length, 1, '5일차 낮까지는 유료 부활이 가능해야 합니다.');
  assert.equal(out.events[0]?.payload?.method, 'kiosk_paid');
}

{
  const dead = [actor('dead-a', 'A', { hp: 0, deadAtPhaseIdx: phaseIndex(5, 'morning'), simCredits: 500 })];
  const survivors = [actor('alive-a', 'A', { zoneId: 'hotel', simCredits: 500 })];
  const out = runCase({ dead, survivors, day: 5, phase: 'night', kiosks: [{ zoneId: 'hotel' }] });
  assert.equal(out.result.revivedNow.length, 0, '5일차 밤 이후에는 부활하면 안 됩니다.');
}

for (const credit of [119, 120]) {
  const fallen = actor('dead', 'A', { hp: 0, simCredits: 80, deadAtPhaseIdx: phaseIndex(2, 'night') });
  const member = actor('friend', 'A', { zoneId: 'hotel', simCredits: credit });
  const out = runCase({ dead: [fallen, structuredClone(fallen)], survivors: [member, structuredClone(member)],
    day: 3, phase: 'morning', kiosks: [{ zoneId: 'hotel' }] });
  const paid = credit === 120;
  assert.equal(out.result.revivedNow.length, Number(paid));
  assert.equal(out.events.length, Number(paid));
  assert.equal(member.simCredits, paid ? 0 : credit);
  assert.equal(fallen.simCredits, paid ? 0 : 80);
  if (paid) assert.deepEqual(out.events[0].payload.payments, [{ who: 'dead', amount: 80 }, { who: 'friend', amount: 120 }]);
}

for (const days of [2, 3]) {
  const fallen = actor('dead', 'A', { hp: 0, zoneId: 'hotel', simCredits: 250,
    deadAtPhaseIdx: phaseIndex(1, 'night'), revivedOnce: days === 2 });
  const member = actor('friend', 'A', { zoneId: 'hotel', _combatSpaceId: 'rift:1' });
  const enemy = actor('other', 'B', { zoneId: 'hotel', _combatSpaceId: 'rift:1', attackPower: 999 });
  const out = runCase({ dead: [fallen], survivors: [member, enemy], day: days, phase: 'morning',
    kiosks: [{ zoneId: 'hotel' }] });
  assert.equal(out.result.revivedNow.length, 0);
  assert.equal(fallen.simCredits, 250);
  assert.equal(fallen.corpseRemainingSec, undefined);
}
// The credit pool pays independently of the kiosk selected. Never charge a
// different amount, redraw an automatic spawn or carry that spawn's coordinates.
function kioskCase(configure, expected) {
  const member = (id, zoneId, x, simCredits, team = 'A') => actor(id, team, {
    zoneId, simCredits, _spatial: { zoneId, x, y: 5 }, stats: { sightRange: 6 },
  });
  const fallen = actor('dead', 'A', { hp: 0, deadAtPhaseIdx: phaseIndex(2, 'night'), simCredits: 80 });
  const rich = member('rich', 'hotel', 2, 110);
  const ally = member('other', 'temple', 2, 20);
  const enemy = member('enemy', 'hotel', 6, 0, 'B');
  const input = { survivors: [rich, ally, enemy], day: 3, phase: 'morning', dead: [fallen],
    kiosks: [{ zoneId: 'hotel' }, { zoneId: 'temple' }], forbiddenIds: new Set() };
  configure({ rich, ally, enemy, input });
  let draws = 0;
  const out = withSimulationRandom(() => { draws++; return 0; }, () => runCase(input));
  assert.equal(draws, 1);
  const [revived] = out.result.revivedNow;
  const receipt = out.events.find(e => e.kind === 'revive').payload;
  assert.equal(revived.zoneId, expected);
  assert.equal(receipt.zoneId, expected);
  assert.equal(receipt.by, expected === 'temple' ? 'other' : 'rich');
  assert.deepEqual(revived._spatial, initializeSpatialPosition(revived, { reset: true }));
  assert.equal(revived.hp, 65);
  assert.equal(revived._recentCombatUntil, 8);
  assert.equal(receipt.cost, 200);
  assert.deepEqual(receipt.payments, [{ who: 'dead', amount: 80 }, { who: 'rich', amount: 110 }, { who: 'other', amount: 10 }]);
  assert.equal(ally.simCredits, 10);
}
kioskCase(() => {}, 'temple');
kioskCase(({ enemy }) => { enemy._spatial.x = 20; }, 'hotel');
kioskCase(({ enemy }) => { enemy._combatSpaceId = 'rift:1'; }, 'hotel');
kioskCase(({ enemy }) => { enemy.hp = 0; }, 'hotel');
kioskCase(({ input }) => { input.forbiddenIds.add('temple'); }, 'hotel');
kioskCase(({ ally }) => { ally.zoneId = ally._spatial.zoneId = 'field-without-a-kiosk'; }, 'hotel');
kioskCase(({ input }) => { input.ruleset = { pvp: { teamCombatEnabled: false } }; }, 'hotel');
kioskCase(({ input, enemy }) => { enemy._spatial.x = 20; input.forbiddenIds.add('hotel'); }, 'temple');
console.log('[check:revive] 10 lifecycle cases and 8 kiosk cases passed');
