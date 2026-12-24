import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';

const { actor, runCombatScenario } = await import('./lib/run-combat-scenario.mjs');
const { buildGuestSimulationRoster, loadGuestSimulationItemCatalog, resolveSimulationBootstrapData } =
  await import('../src/app/simulation/_lib/guestSimulationBootstrap.js');
const { getCharacterSkillDef } = await import('../src/app/simulation/_lib/characterSkillDefinitionRuntime.js');
const { readGuestCharacterProfiles, saveGuestCharacterProfile } =
  await import('../src/app/simulation/_lib/guestCharacterProfileRuntime.js');
const { buildInitialSimulationRoster } = await import('../src/app/simulation/_lib/simulationInitialRosterRuntime.js');
const { getDefaultSimulationSettings } = await import('../src/app/simulation/_lib/simulationPageRuntime.js');
const { createSimulationRunInput, prepareSimulationRunInput } = await import('../src/app/simulation/_lib/simulationReplayRuntime.js');
const { createSeedRng } = await import('../src/app/simulation/_lib/randomSeedRuntime.js');
const { withSimulationRandom } = await import('../src/utils/simulationRandom.js');

const slots = ['q', 'w', 'e', 'r'];
const roster = buildGuestSimulationRoster();
const byRole = new Map(roster.map(row => [row.erRole, row]));
assert.equal(roster.length, 24);
assert.equal(byRole.size, 8);
assert.equal(new Set(roster.flatMap(row => slots.map(slot => getCharacterSkillDef(row, slot)?.name))).size, 32);

const memory = new Map();
const storage = { setItem: (k, v) => memory.set(k, v), getItem: k => memory.get(k) ?? null };
for (const row of roster) {
  for (const slot of slots) {
    const skill = row.characterSkills[slot];
    assert.ok(skill.enabled && skill.cooldownSec > 0 && skill.castDelaySec > 0 && skill.recoveryDelaySec > 0);
    assert.equal(skill.resourceCost, 0);
    assert.ok(getCharacterSkillDef(row, slot)?.name);
  }
  const saved = saveGuestCharacterProfile({ id: row._id, name: row.name, characterSkills: row.characterSkills }, storage);
  assert.ok(saved.ok, saved.error);
}
const profiles = readGuestCharacterProfiles(storage).profiles;
assert.equal(profiles.length, 24);
const reloaded = resolveSimulationBootstrapData({ guestMode: true, guestProfiles: profiles }).charList;
for (const [i, row] of reloaded.entries()) {
  for (const slot of slots) {
    // Saved profiles explicitly mark the unit for HP-based damage (all zero here).
    assert.deepEqual(getCharacterSkillDef(row, slot), { ...getCharacterSkillDef(roster[i], slot), hpDamagePercentUnit: 'percent' });
  }
}
const tanks = buildGuestSimulationRoster().filter(row => row.erRole === 'tank');
tanks[0].characterSkills.q.flatDamage[0] = 0;
tanks[0].characterSkills.e.statusEffects[0].durationSec = 99;
assert.deepEqual(tanks[1].characterSkills, byRole.get('tank').characterSkills);
assert.deepEqual(buildGuestSimulationRoster(), roster);

const custom = { ...profiles[0], characterSkills: { q: { ...profiles[0].characterSkills.q, name: '직접 지정한 기술' },
  w: { ...profiles[0].characterSkills.w, enabled: false } } };
const guestProfiles = [custom, { ...profiles[1], characterSkills: {} }];
const edited = resolveSimulationBootstrapData({ guestMode: true, guestProfiles }).charList;
assert.equal(getCharacterSkillDef(edited[0], 'q').name, '직접 지정한 기술');
for (const slot of ['w', 'e', 'r']) assert.equal(getCharacterSkillDef(edited[0], slot), null);
for (const slot of slots) assert.equal(getCharacterSkillDef(edited[1], slot), null);
assert.deepEqual(edited.slice(2), roster.slice(2));
function withoutSkills(row) {
  const copy = { ...row };
  delete copy.characterSkills;
  return copy;
}
const provided = [withoutSkills(roster[0]), { ...roster[1], characterSkills: {} }];
assert.deepEqual(resolveSimulationBootstrapData({ guestMode: false, charList: provided, guestProfiles }).charList, provided);
assert.deepEqual(resolveSimulationBootstrapData({ guestMode: true, charList: provided }).charList, provided);

// Reproduce the evaluation bootstrap and its isolated setup RNG before the first action.
const boot = resolveSimulationBootstrapData({ guestMode: true, guestProfiles, isolatedEvaluation: true,
  defaultSettings: getDefaultSimulationSettings() });
assert.deepEqual(boot.charList, roster);
const settings = { ...boot.settingValue, skills: { ...boot.settingValue.skills,
  enabled: true, characterSkills: true, aiUseSkills: true } };
const items = await loadGuestSimulationItemCatalog({ includeLocal: false });
const map = boot.mapsList[0];
const setup = (charList, preset) => withSimulationRandom(createSeedRng('EVALUATION_SETUP:1789192220412'), () =>
  buildInitialSimulationRoster({ charList, routeItems: items, initialMap: map, initialZoneIds: map.zones.map(z => z.zoneId),
    loadedSettings: settings, participantPresets: preset ? [preset] : [], selectedParticipantPresetId: preset?.id || '' }).shuffledChars);
const survivors = setup(boot.charList);
assert.equal(survivors.length, 24);
assert.equal(new Set(survivors.map(row => row.teamId)).size, 8);
assert.deepEqual(survivors.map(withoutSkills), setup(roster.map(withoutSkills)).map(withoutSkills));
const preset = { id: 'reverse', name: '역순', characterIds: edited.map(row => row._id).reverse() };
const picked = setup(edited, preset);
assert.deepEqual(picked.map(row => row._id), preset.characterIds);
assert.deepEqual(picked.map(row => row.characterSkills), edited.map(row => row.characterSkills).reverse());
const input = createSimulationRunInput({ activeMap: map, settings, survivors, publicItems: items, runSeed: '1101' }, storage);
const restored = prepareSimulationRunInput(JSON.parse(JSON.stringify(input))).state.survivors;
assert.deepEqual(restored.map(row => row.characterSkills), survivors.map(row => row.characterSkills));
assert.deepEqual(restored.map(row => row.characterSkills), restored.map(row => roster.find(r => r._id === row._id).characterSkills));

const legacy = structuredClone(input);
legacy.initialFrame.survivors = legacy.initialFrame.survivors.map(withoutSkills);
assert.ok(prepareSimulationRunInput(legacy).state.survivors.every(row => !row.characterSkills));

// Make each slot compete only with basic attacks so another ready skill cannot mask a broken definition.
const position = x => ({ zoneId: 'zone', x, y: 4 });
async function combat(row, characterSkills, enabled = true) {
  const hero = actor('hero', { teamId: 'blue', _spatial: position(7), hp: 450,
    erRole: row.erRole, characterSkills: structuredClone(characterSkills) });
  const ally = actor('ally', { teamId: 'blue', _spatial: position(6), hp: 375, _actionReadyAtSec: 140 });
  const enemy = actor('enemy', { teamId: 'red', _spatial: position(8), hp: 390, _actionReadyAtSec: 140 });
  const foe = actor('foe', { teamId: 'red', _spatial: position(8.5), hp: 440, _actionReadyAtSec: 140 });
  return runCombatScenario([hero, enemy, ally, foe], { duration: .55, seed: 'guest-kit-test',
    settings: { skills: { characterSkills: enabled } } });
}
const hardControl = [];
for (const [role, row] of byRole) {
  for (const slot of slots) {
    const skill = row.characterSkills[slot];
    const result = await combat(row, { [slot]: skill });
    const cast = result.events.find(e => e.kind === 'skill_cast' && e.who === 'hero' && e.slot === slot);
    const hit = result.events.find(e => e.kind === 'skill' && e.who === 'hero' && e.slot === slot);
    assert.ok(cast && hit && hit.at.sec > cast.at.sec, role + ' ' + slot);
    assert.equal(hit.resourceCost, 0);
    if (skill.type === 'attack_skill') assert.ok(hit.damage > 0 && hit.targetId === 'enemy');
    else {
      assert.equal(hit.targetId, skill.supportTargetScope === 'self' ? 'hero' : 'ally');
      assert.ok(skill.type === 'heal_skill' ? hit.heal > 0 : hit.shield > 0);
    }
    if (skill.radius) assert.ok(hit.splashCount > 0);
    if (skill.includesMovement) assert.ok(hit.movementDistance > 0);
    for (const status of skill.statusEffects || []) {
      assert.ok(result.survivorMap.get('enemy').activeEffects.some(effect => effect.name === status.name));
      if (status.name === '이동 속도 감소') continue;
      assert.ok(!skill.radius && status.durationSec <= 1);
      hardControl.push(role);
    }
  }
}
assert.deepEqual(hardControl.sort(), ['mage', 'tank']);
const original = await combat(survivors[0], survivors[0].characterSkills);
const replay = await combat(restored[0], restored[0].characterSkills);
assert.ok(original.events.some(e => e.kind === 'skill'));
assert.deepEqual(original.events, replay.events);
assert.deepEqual(original.randomState, replay.randomState);
const off = await combat(roster[0], roster[0].characterSkills, false);
assert.ok(!off.events.some(e => e.kind === 'skill_cast' || e.kind === 'skill'));
console.log('PASS guest defaults, profile overrides, presets, evaluation setup, 32 casts and bounded replay');
