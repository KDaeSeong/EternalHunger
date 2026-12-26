import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { createHandlerHarness } from './lib/hook-handler-harness.mjs';

const { buildGuestSimulationRoster, resolveSimulationBootstrapData } = await import('../src/app/simulation/_lib/guestSimulationBootstrap.js');
const { GUEST_ARCHETYPES, buildGuestDefaultSkills } = await import('../src/app/simulation/_lib/guestDefaultSkills.js');
const { applyGuestCharacterProfiles, saveGuestCharacterBeforeMatch } = await import('../src/app/simulation/_lib/guestCharacterProfileRuntime.js');
const { buildInitialSimulationRoster } = await import('../src/app/simulation/_lib/simulationInitialRosterRuntime.js');
const { normalizeParticipantPresetList, CUSTOM_PARTICIPANT_PRESET_ID } = await import('../src/app/simulation/_lib/participantPresetRuntime.js');
const { createParticipantPresetActionRuntime } = await import('../src/app/simulation/_lib/participantPresetActionRuntime.js');
const { getSimulationStartGate, runGuardedPhaseAdvance } = await import('../src/app/simulation/_lib/phaseControllerGuards.js');
const { applyMatchTeams, getMatchStartInfo, buildCustomParticipantsForRun } = await import('../src/app/simulation/_lib/matchRosterRuntime.js');
const { useSimulationSettingsControls } = await import('../src/app/simulation/_lib/useSimulationSettingsControls.js');
const { getCharacterSkillDef, areCharacterSkillsEnabled } = await import('../src/app/simulation/_lib/characterSkillDefinitionRuntime.js');
const { buildObserverRoster } = await import('../src/app/simulation/_lib/teamObserverRuntime.js');
const { createSponsorPerkSnapshot } = await import('../src/app/simulation/_lib/simulationSponsorPerks.js');
const { GAMEPLAY_PERK_CODES } = await import('../src/utils/gameplayPerks.js');
const { SQUAD_STRATEGIES, squadStrategy } = await import('../src/app/simulation/_lib/squadStrategyRuntime.js');
const { capturePregameChoices, describePregameChanges, describeTeamPlan, buildPregameIndex, STRATEGY_NOTES } =
  await import('../src/app/simulation/_lib/pregameBriefRuntime.js');
const { applyQuickSetup, quickSetupChoices, QUICK_SETUP_OPTIONS, describeSkillSupport } =
  await import('../src/app/characters/_lib/characterQuickSetup.js');
const { createBlankCharacter, normalizeCharacterEditorList } = await import('../src/app/characters/_lib/characterEditorRuntime.js');
const { compactCharactersForSave } = await import('../src/utils/characterPayload.js');
const { actor, skill, effect, runCombatScenario } = await import('./lib/run-combat-scenario.mjs');

const modules = new Set(['../src/app/simulation/_components/SimulationPregameBrief.js',
  '../src/app/characters/_components/CharacterQuickSetup.js'].map(path => new URL(path, import.meta.url).href));
const editorHook = new URL('../src/app/characters/_lib/useCharacterSkillConfigEditor.js', import.meta.url).href;
const hookHarness = new URL('./lib/hook-handler-harness.mjs', import.meta.url).href;
registerHooks({ load(url, context, nextLoad) {
  if (url === editorHook) return { format: 'module', shortCircuit: true, source:
    readFileSync(new URL(url), 'utf8').replace("from 'react';", `from '${hookHarness}';`) };
  if (/\/(simulationPregameBrief|characterQuickSetup)\.css$/.test(url)) return { format: 'module', shortCircuit: true, source: '' };
  if (!modules.has(url)) return nextLoad(url, context);
  return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
  }).outputText };
} });
const { default: Brief } = await import('../src/app/simulation/_components/SimulationPregameBrief.js');
const { default: QuickSetup } = await import('../src/app/characters/_components/CharacterQuickSetup.js');
const { useCharacterSkillConfigEditor } = await import(editorHook);

let count = 0;
const check = async (name, run) => {
  await run();
  console.log('PASS', name);
  count++;
};
const source = buildGuestSimulationRoster().map((row, i) => ({
  ...row, name: i < 2 ? '동명' : row.name, hp: row.stats.maxHp, maxHp: row.stats.maxHp,
}));
const ids = source.map(row => row._id);
const assignments = Object.fromEntries(ids.map((id, i) => [id, Math.floor(i / 3) + 1]));
const draft = { characterIds: ids, teamAssignments: assignments, strategies: { 1: 'attack', 5: 'ambush' } };
const roster = buildCustomParticipantsForRun(source, draft, {}).participants;
const teams = buildObserverRoster(roster, [], '').teams;
const base = { survivors: roster, teams, matchMode: 'squad', settings: { rulesetId: 'ER_S11' },
  observedTeamId: 'team:1', sponsorTeamId: 'team:1', participantSelectionMode: 'custom',
  activeMap: { _id: 'm1', name: '기본 지도' }, characterSkillsEnabled: true, runSeed: 5501,
  winnerPredictionId: '', withoutPerks: false };
const print = props => renderToStaticMarkup(React.createElement(Brief, { ...base, ...props }));
const previousFetch = globalThis.fetch;
let networkCalls = 0;
globalThis.fetch = () => { networkCalls++; throw Error('Network access in a local check'); };

try {
  await check('A01 A06 guest/evaluation and account bootstrap remain separate', () => {
    const profile = { id: ids[0], name: '기기 대원', characterSkills: {} };
    const evaluation = resolveSimulationBootstrapData({ guestMode: true, isolatedEvaluation: true,
      guestProfiles: [profile], defaultSettings: { rulesetId: 'ER_S11' } });
    assert.equal(evaluation.charList.length, 24);
    assert.notEqual(evaluation.charList[0].name, profile.name);
    assert.equal(evaluation.meValue.isGuest, true);
    assert.equal(evaluation.mapsList.length, 1);
    const account = [{ _id: 'remote', name: '계정 원본' }];
    const normal = resolveSimulationBootstrapData({ guestMode: false, charList: account, guestProfiles: [profile] });
    assert.deepEqual(normal.charList, account);
    assert.equal(applyGuestCharacterProfiles(source, [profile])[0].name, profile.name);
    for (const mode of ['guestMode', 'evaluationMode', 'replayMode', 'devRunTainted']) {
      const markup = print({ [mode]: true });
      assert.match(markup, /지급 없음/);
      assert.doesNotMatch(markup, /저장 성공 시/);
    }
    assert.match(print({ evaluationMode: true, guestMode: true }), /평가용 편성/);
    assert.match(print({ replayMode: true }), /기록 고정/);
    assert.match(print({ draftMode: true, guestMode: true }), /이 경기에만/);
  });

  await check('A02 A05 C02 summary, guide, all strategies, observed team and sponsor are independent', () => {
    const markup = print({ guestMode: false, observedTeamId: 'team:5', sponsorTeamId: 'team:1',
      winnerPredictionId: ids[2], gameplayPerks: { status: 'ready', equippedCodes: ['test'],
        products: [{ code: 'test', gameSlug: 'eternal-hunger', name: '후원 테스트' }] } });
    for (const text of ['첫 경기 안내', '관전 팀 선택', '합류·전투 확인', '조건을 바꿔 비교', '기본 지도',
      '5팀 · 매복', '1팀 · 후원 테스트', '시드 5501', '저장 성공 시', source[2].name]) assert.ok(markup.includes(text), text);
    assert.doesNotMatch(markup, /<details[^>]* open/);
    assert.deepEqual(Object.keys(SQUAD_STRATEGIES), Object.keys(STRATEGY_NOTES));
    for (const [key, label] of Object.entries(SQUAD_STRATEGIES)) assert.ok(STRATEGY_NOTES[key].startsWith(label));
  });

  await check('A03 C01 C05 squad → solo → manual solo → squad with equal display names', () => {
    const original = structuredClone(roster);
    const solo = applyMatchTeams(roster, { matchMode: 'solo' });
    assert.equal(getMatchStartInfo(solo, { matchMode: 'solo' }).teamCount, 24);
    assert.equal(new Set(solo.map(row => row._id)).size, 24);
    assert.ok(solo.every(row => !row.squadStrategy && row.matchTeamRosterIds.length === 1 && row.matchTeamCapacity === 1));
    const changed = buildCustomParticipantsForRun(solo, { ...draft, characterIds: [...ids].reverse() }, { matchMode: 'solo' });
    assert.ok(changed.ready);
    assert.equal(changed.participants[0]._id, ids.at(-1));
    assert.ok(changed.participants.every(row => !row.squadStrategy));
    const grouped = applyMatchTeams(changed.participants, { matchMode: 'squad' });
    assert.equal(getMatchStartInfo(grouped, {}).teamCount, 8);
    assert.ok(grouped.every(row => row.matchTeamRosterIds.length === 3 && row.matchTeamCapacity === 3));
    assert.deepEqual(roster, original);
    const soloTeams = buildObserverRoster(solo, [], 'team:2');
    assert.equal(soloTeams.team.members[0]._id, ids[1]);
    const markup = print({ matchMode: 'solo', teams: soloTeams.teams, survivors: solo });
    assert.doesNotMatch(markup, /매복|재료 중복|합류 후보/);
    assert.match(markup, /관전 대원 선택/);
  });

  await check('A04 C01 empty, duplicate, missing, overfull and invalid team inputs stay editable', () => {
    for (const list of [[], source.slice(0, 3), source.slice(0, 7), [...source, source[0]],
      [...source.slice(0, 23), source[0]], source.map((row, i) => i ? row : { ...row, _id: '', id: '' })]) {
      assert.equal(getSimulationStartGate({ day: 0, survivors: list }).startBlocked, true);
    }
    for (const bad of [
      { ...draft, characterIds: [...ids, ids[0]] },
      { ...draft, characterIds: [...ids.slice(0, 23), ids[0]] },
      { ...draft, teamAssignments: { ...assignments, [ids[0]]: '잘못된 팀' } },
      { ...draft, teamAssignments: { ...assignments, [ids[0]]: 2 } },
    ]) {
      const before = structuredClone(bad);
      const result = buildCustomParticipantsForRun(source, bad, {});
      assert.ok(!result.ready && result.errors[0]);
      assert.deepEqual(bad, before);
    }
    assert.deepEqual(buildCustomParticipantsForRun(source.slice(1), draft, {}).missingIds, [ids[0]]);
  });

  await check('A04 a slow refresh and repeated start calls commit a single start', async () => {
    let resume, waits = 0, starts = 0, events = 0;
    const refs = { isAdvancingRef: { current: false } };
    const args = { refs, state: { day: 0, matchSec: 0, survivors: roster, settings: {} },
      actions: { refreshMapSettingsFromServer: () => { waits++; return new Promise(resolve => { resume = resolve; }); },
        setRunEvents: rows => { events += rows.filter(row => row.kind === 'run_start').length; } },
      proceedPhase: async () => { starts++; } };
    const first = runGuardedPhaseAdvance(args);
    await runGuardedPhaseAdvance(args);
    assert.deepEqual([waits, starts, events], [1, 0, 0]);
    resume();
    await first;
    assert.deepEqual([waits, starts, events, refs.isAdvancingRef.current], [1, 1, 1, false]);
    await assert.rejects(runGuardedPhaseAdvance({ ...args, actions: {
      refreshMapSettingsFromServer() { throw new Error('retry'); },
    } }), /retry/);
    assert.equal(refs.isAdvancingRef.current, false);
    await runGuardedPhaseAdvance({ ...args, actions: {} });
    assert.equal(starts, 2);
  });

  await check('B01 B02 QWER recommendations are explicit and do not overwrite unchecked manual choices', () => {
    assert.equal(source.flatMap(row => Object.keys(row.characterSkills)).length, 96);
    assert.equal(new Set(source.flatMap(row => Object.values(row.characterSkills).map(item => item.name))).size, 32);
    assert.equal(areCharacterSkillsEnabled({ characterSkillsEnabled: false }), false);
    const original = structuredClone(source[0]);
    const manual = { ...source[0], goalLoadouts: { hero: { weaponKey: 'manual' } },
      characterSkills: { ...source[0].characterSkills, q: { enabled: false, name: '보존' } } };
    for (const row of QUICK_SETUP_OPTIONS) {
      const choices = quickSetupChoices(row.id);
      assert.equal(choices.length, 7, row.id);
      assert.deepEqual(applyQuickSetup(manual, row.id, []), {});
      const onlyW = { ...manual, ...applyQuickSetup(manual, row.id, ['w', 'weaponType']) };
      assert.strictEqual(onlyW.characterSkills.q, manual.characterSkills.q);
      assert.equal(getCharacterSkillDef(onlyW, 'q'), null);
      assert.equal(onlyW.weaponType, manual.weaponType);
      assert.strictEqual(onlyW.goalLoadouts, manual.goalLoadouts);
      assert.equal(onlyW.characterSkills.w.name, choices[4].text);
      assert.equal(onlyW.characterSkills.w.enabled, true);
    }
    assert.deepEqual(source[0], original);
    for (const name of ['비형', '내 비형', '헤이즈']) {
      const input = { ...createBlankCharacter('my-character'), _id: 'my-character', name, characterSkills: {} };
      const actor = buildInitialSimulationRoster({ charList: [input], initialZoneIds: ['school'] }).candidateChars[0];
      assert.equal(getCharacterSkillDef(actor, 'q'), null);
      assert.equal(actor.stats.attackPower, input.stats.attackPower);
      assert.ok(!['haze', 'bihyung'].includes(actor.erSubject));
    }
    assert.equal(getCharacterSkillDef({ erSubject: 'bihyung' }, 'q').name, '비형 Q');
    const markup = renderToStaticMarkup(React.createElement(QuickSetup, { draft: manual, onApply: assert.fail }));
    assert.match(markup, /지정 무기 목표 유지/);
    assert.match(markup, /선택한 0개 항목 적용/);
  });

  await check('B03 preview distinguishes ignored recasts, real support effects, passive, resource and unsupported ranges', () => {
    const choices = quickSetupChoices('support');
    assert.match(describeSkillSupport(choices[5].value, 'e').details.join(' '), /팀원.*보호막 3초/);
    const invalid = { ...choices[3].value, range: 33, recastWindowSec: 2, resourceCost: 12 };
    const warnings = describeSkillSupport(invalid, 'q', { enabled: true, maxValue: 10 }).warnings.join(' ');
    assert.match(warnings, /재발동/); assert.match(warnings, /최대 20/); assert.match(warnings, /시전할 수 없/);
    const passive = { enabled: true, name: '체력', statModifiers: { maxHp: 2 } };
    assert.match(describeSkillSupport(passive, 'passive').details.join(' '), /능력치 1종/);
    const recast = { ...invalid, type: 'basic_attack_enhance', secondFlat: [7] };
    assert.match(describeSkillSupport(recast, 'q').details.join(' '), /최대 2회/);
  });

  await check('B04 account editor cancel/commit/reopen through the real hook and save serializer', () => {
    const user = { ...createBlankCharacter('user'), _id: '507f1f77bcf86cd799439011', name: '작성자' };
    const other = { ...createBlankCharacter('other'), _id: '507f1f77bcf86cd799439012', name: '별도 대원' };
    const props = { characters: [user, other], setCharacters: update => { props.characters = update(props.characters); } };
    const form = createHandlerHarness(useCharacterSkillConfigEditor, props);
    const patch = applyQuickSetup(user, 'support', ['erRole', 'weaponType', 'w']);
    form.render().openConfigModal(user);
    form.render().applySetup(patch);
    form.render().closeConfigModal();
    assert.strictEqual(props.characters[0], user);
    form.render().openConfigModal(user);
    assert.deepEqual(form.render().editLoadout, {});
    form.render().applySetup(patch);
    form.render().saveConfigModal();
    assert.strictEqual(props.characters[1], other);
    const [saved] = normalizeCharacterEditorList(JSON.parse(JSON.stringify(compactCharactersForSave(props.characters))));
    assert.equal(saved.erRole, 'support');
    assert.equal(saved.weaponType, '기타');
    assert.equal(saved.characterSkills.w.name, '응급 처치');
    assert.equal(saved.characterSkills.q.enabled, false);
    form.render().openConfigModal(saved);
    assert.equal(form.render().editCharacterSkills.w.name, '응급 처치');
  });

  await check('A06 B04 C04 editing a variant keeps the saved custom roster, preferences and character untouched', () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const writes = new Map();
    const storage = { getItem: key => writes.get(key), setItem: (key, value) => writes.set(key, value) };
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
    try {
      const state = { day: 0, matchSec: 0, survivors: roster, candidateSurvivors: source, settings: {}, participantPresets: [] };
      let persisted;
      const actions = { setParticipantPresets: value => { persisted = value; } };
      const ordinary = createParticipantPresetActionRuntime({ state, actions }).applyCustomParticipantRoster(draft);
      assert.ok(ordinary.ok && writes.size === 1);
      const saved = normalizeParticipantPresetList(JSON.parse([...writes.values()][0]));
      assert.deepEqual(saved, persisted);
      const restored = buildInitialSimulationRoster({ charList: source, participantPresets: saved,
        selectedParticipantPresetId: CUSTOM_PARTICIPANT_PRESET_ID, initialZoneIds: ['school'] }).shuffledChars;
      assert.deepEqual(restored.map(squadStrategy), roster.map(squadStrategy));
      const before = structuredClone(saved);
      const newDraft = { ...draft, strategies: { 1: 'avoid' } };
      const variant = createParticipantPresetActionRuntime({ state: { ...state, transient: true, participantPresets: saved },
        actions }).applyCustomParticipantRoster(newDraft);
      assert.ok(variant.ok);
      assert.equal(squadStrategy(variant.participants[0]), 'avoid');
      assert.deepEqual(saved, before);
      const change = saveGuestCharacterBeforeMatch({ actorId: ids[0], state: { ...state, transient: true }, storage,
        draft: { id: ids[0], name: '변경 경기 전용', characterSkills: {}, erRole: 'mage' } });
      assert.ok(change.ok && change.transient);
      const settings = useSimulationSettingsControls({ day: 0, transient: true, settings: {} });
      settings.handleMatchModeChange('solo');
      settings.handleCharacterSkillsToggle(false);
      assert.equal(writes.size, 1);
      assert.deepEqual(JSON.parse([...writes.values()][0]), before);
    } finally {
      if (previous) Object.defineProperty(globalThis, 'localStorage', previous); else delete globalThis.localStorage;
      if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow); else delete globalThis.window;
    }
  });

  await check('C03 plan shows demand per member, split routes, role mix and a shared stop without mutation or randomness', () => {
    const members = roster.slice(0, 3).map((row, i) => ({ ...row, zoneId: 'z' + i,
      routePlanZoneIds: ['z' + i, 'center'], routePlanRequiredItemIds: ['metal'], routePlanRequiredQtyById: { metal: i + 1 } }));
    const before = structuredClone(members);
    const index = buildPregameIndex({ zones: [{ zoneId: 'center', name: '합류지' }] }, [{ _id: 'metal', name: '철광석' }]);
    const random = Math.random;
    let plan;
    try { Math.random = () => assert.fail('preview changed RNG'); plan = describeTeamPlan(members, index); }
    finally { Math.random = random; }
    assert.equal(plan.overlap[0].name, '철광석');
    assert.equal(plan.overlap[0].qty, 6);
    assert.equal(plan.overlap[0].users.length, 3);
    assert.ok(plan.split);
    assert.equal(plan.rally.zone, '합류지');
    assert.equal(plan.rally.count, 3);
    assert.equal(plan.composition, '근거리·원거리 혼합');
    assert.deepEqual(members, before);
  });

  await check('A02 C04 one changed choice at a time leaves original snapshot untouched', () => {
    const baseline = capturePregameChoices(base);
    for (const [patch, expected] of [
      [{ observedTeamId: 'team:2' }, '관전 대상'], [{ sponsorTeamId: 'team:3' }, '후원 대상'],
      [{ withoutPerks: true }, '특전 적용'], [{ activeMap: { _id: 'm2' } }, '지도'],
      [{ runSeed: 5502 }, '경기 시드'], [{ winnerPredictionId: ids[0] }, '승자 예측'],
      [{ teams: teams.map((team, i) => i ? team : { ...team, members: team.members.map(actor => ({ ...actor, squadStrategy: 'avoid' })) }) }, '1팀 공세 → 생존'],
    ]) {
      const current = capturePregameChoices({ ...base, ...patch });
      assert.deepEqual(describePregameChanges(baseline, current), [expected]);
    }
    const switched = buildCustomParticipantsForRun(source, { ...draft, teamAssignments: { ...assignments, [ids[0]]: 2, [ids[3]]: 1 } }, {});
    const swapped = capturePregameChoices({ ...base, teams: buildObserverRoster(switched.participants, [], '').teams });
    assert.deepEqual(describePregameChanges(baseline, swapped), ['1팀 편성', '2팀 편성']);
    const snapshot = createSponsorPerkSnapshot({ codes: [GAMEPLAY_PERK_CODES.START_SPONSOR], sponsorTeamId: 'team:1', survivors: roster });
    const swappedSnapshot = createSponsorPerkSnapshot({ codes: [GAMEPLAY_PERK_CODES.START_SPONSOR], sponsorTeamId: 'team:1', survivors: switched.participants });
    assert.deepEqual(snapshot.memberIds, ids.slice(0, 3));
    assert.ok(swappedSnapshot.memberIds.includes(ids[3]) && !swappedSnapshot.memberIds.includes(ids[0]));
    assert.deepEqual(capturePregameChoices(base), baseline);
  });

  await check('B05 eight role/weapon pairs apply their authored Q in controlled encounters', async () => {
    const damage = [];
    for (const row of GUEST_ARCHETYPES) {
      const caster = actor('a', { erRole: row.role, weaponType: row.weaponType,
        stats: row.stats, characterSkills: { q: buildGuestDefaultSkills(row.role).q } });
      const run = await runCombatScenario([caster, actor('b', { _basicAttackReadyAtSec: 200 })], { duration: 1 });
      const cast = run.events.find(event => event.kind === 'skill_cast' && event.who === 'a');
      const hit = run.events.find(event => event.kind === 'damage' && event.who === 'a' && event.slot === 'q');
      assert.ok(cast && hit && hit.damage > 0 && hit.at.sec >= cast.releaseAtSec, row.role);
      damage.push(hit.damage);
    }
    assert.equal(damage.length, 8);
    assert.ok(new Set(damage).size > 1);
    console.log('ROLE_Q_DAMAGE', damage.join('/'));
  });
  await check('B05 no cast opportunity, health condition failure and cast cancellation produce different evidence', async () => {
    const foe = () => actor('b', { _basicAttackReadyAtSec: 200 });
    const noTime = await runCombatScenario([actor('a', { _actionReadyAtSec: 200, characterSkills: { q: skill() } }), foe()], { duration: 1 });
    assert.deepEqual(noTime.times('a'), []);
    assert.ok(!noTime.events.some(event => event.kind === 'skill_cast'));
    const ready = await runCombatScenario([actor('a', { characterSkills: { q: skill({ maxTargetHpPct: .2 }) } }), foe()], { duration: 1 });
    assert.ok(ready.times('a').length > 0);
    assert.ok(!ready.events.some(event => event.kind === 'skill_cast'));
    const interrupted = await runCombatScenario([actor('a', { characterSkills: { q: skill() } }),
      actor('b', { _basicAttackReadyAtSec: 100, stats: { attackPower: 1, attackSpeed: 2 } })], {
      onElapsed(map, sec) { if (sec === .5) map.get('a').activeEffects = [effect('침묵', .1)]; },
    });
    assert.equal(interrupted.events.find(event => event.kind === 'skill_cancel')?.reason, 'status');
    assert.deepEqual(interrupted.times('a', 'skill'), []);
  });
  assert.equal(networkCalls, 0);
  console.log(`PREGAME_BRIEF ${count}/${count} · account/API calls ${networkCalls}`);
} finally {
  globalThis.fetch = previousFetch;
}
