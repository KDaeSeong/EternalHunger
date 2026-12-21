import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
const { createRandomIsolationInput, runRandomIsolationMatch, buildIsolationNavigation } = await import('./lib/run-random-isolation-match.mjs');
const { buildZoneEdges } = await import('../src/app/simulation/_lib/mapDerived.js');
const { assignStrategies } = await import('../src/app/simulation/_lib/squadStrategyRuntime.js');
const { getRuleset } = await import('../src/utils/rulesets.js');
const { buildObserverRoster, observerEventActorIds } = await import('../src/app/simulation/_lib/teamObserverRuntime.js');
const { buildObserverReview } = await import('../src/app/simulation/_components/observerReview.js');
const { finalContact, observeContact } = await import('../src/app/simulation/_components/observerContact.js');
const { chooseObserverPace, finalFightCues, orderObserverCues, stabilizeObserverPace } = await import('../src/app/simulation/_components/observerPace.js');

// A deterministic frame-level audit. Browser rendering and wall time are
// measured separately by profile-game-browser.mjs.
const presets = ['attack', 'growth', 'ambush', 'avoid'];
const seeds = ['1101', '20261010', '1618', '7203'];
for (const [index, seed] of seeds.entries()) {
  const initialRosterSeed = index < 2 ? 'FIXTURE:initial-roster' : 'roster-' + seed;
  const fixture = JSON.parse(await createRandomIsolationInput(seed, { initialRosterSeed }));
  const strategies = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i + 1, presets[(i + index) % 4]]));
  fixture.survivors = assignStrategies(fixture.survivors, strategies);
  assert.equal(new Set(fixture.survivors.map(a => a.squadStrategy)).size, 4);
  const { settings, map } = fixture;
  const { zones, baseGraph } = buildIsolationNavigation(map);
  const zoneEdges = buildZoneEdges({ zones, zoneGraph: baseGraph });
  const ruleset = getRuleset(settings.rulesetId, settings.simulationRuleset);
  const ids = new Set(fixture.survivors.filter(a => a.teamId === 'team:1').map(a => String(a._id)));
  let previous, changes = 0, seen = 0, last = 0, estimate = 0;
  const speeds = new Set(), projected = [];
  function onFrame(frame, { events }) {
    const { survivors, dead, day, phase, matchSec, spawnState } = frame;
    const roster = buildObserverRoster(survivors, dead, 'team:1');
    const living = roster.team.members.filter(a => a.hp > 0);
    while (seen < events.length) {
      const e = events[seen++];
      if (observerEventActorIds(e).some(id => ids.has(id))) projected.push(e);
    }
    const active = roster.teams.filter(team => team.alive);
    const finals = active.length === 2;
    const finalFights = finals ? finalFightCues(events.slice(-5000), active.map(t => t.members.map(m => String(m._id)))) : [];
    const { speed } = chooseObserverPace({
      rows: orderObserverCues(projected.slice(-200)), matchSec, endgame: spawnState?.endgame, living, finalFights,
      finalProximity: finals ? finalContact(active, zoneEdges, day, phase) : null,
      contact: observeContact({ living, survivors, day, phase, settings, ruleset }),
    });
    const next = stabilizeObserverPace(previous, speed, matchSec, roster.team.id);
    assert.ok([1, 2, 4, 8, 16, 32].includes(next.speed));
    estimate += (matchSec - last) / (previous?.speed || 4);
    if (previous && previous.speed !== next.speed) changes++;
    speeds.add(next.speed);
    previous = next;
    last = matchSec;
  }
  const { evidence, finalFrame, events } = await runRandomIsolationMatch(JSON.stringify(fixture), { onFrame });
  const review = buildObserverReview({ events, survivors: finalFrame.survivors, dead: finalFrame.dead });
  assert.ok(evidence.ending && finalFrame.survivors.every(a => a.hp > 0));
  assert.equal(review.teams.length, 8);
  assert.ok(review.teams.filter(t => t.alive).length <= 1);
  assert.equal(review.teams.reduce((n, t) => n + t.kills, 0), events.filter(e => e.kind === 'elimination').length);
  assert.ok(changes > 0 && speeds.has(1) && speeds.size >= 3);
  assert.ok(review.moments.some(row => row.text.startsWith('첫 처치')));
  const breakdown = presets.map(style => {
    const playing = review.teams.filter(team => strategies[team.id.split(':')[1]] === style);
    assert.equal(playing.length, 2);
    return [style, ...['kills', 'crafts', 'objectives', 'damage'].map(key => Math.round(playing.reduce((n, t) => n + t[key], 0)))];
  });
  console.log(JSON.stringify({ seed, initialRosterSeed, winner: evidence.ending.winnerTeamId, gameSec: evidence.ending.atSec,
    events: events.length, deaths: events.filter(e => e.kind === 'death').length, moments: review.moments.length,
    speeds: [...speeds], changes, idealPlaybackSec: Math.round(estimate), breakdown }));
}
