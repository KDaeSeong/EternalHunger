// 관측용으로만 쓴다. 초기 명단과 확정 사건, 공개된 프레임 이외의 정보는 읽지 않는다.
const id = actor => String(actor._id || actor.id);
const group = actor => String(actor.teamId || id(actor));
const increment = (row, key) => { row[key] = (row[key] || 0) + 1; };
const second = event => Number(event.at?.sec);
const evasive = event => event.retreatOutcome === 'moved'
  || /^(escape|flee|recover|critical_flee|tac_blink_escape|endgame_rotate)/.test(event.reason);

function classifySplit(window) {
  if (window.splitAt == null) return 'no_split';
  const moves = window.moves;
  if (!moves.length) return 'missing_move';
  if (moves.some(evasive)) return 'safety';
  if (moves.some(row => row.openingSupply?.split)) return 'planned_supply';
  const first = moves[0];
  if (moves.some(row => row.who !== first.who && row.to === first.to
    && window.readyAt[row.who] > second(first) && second(row) >= window.readyAt[row.who])) return 'staggered';
  if (moves.some(row => row.replan?.previousZoneId)) return 'target_replanned';
  if (moves.some(row => row.reason?.endsWith(':ttl'))) return 'personal_memory';
  if (moves.some(row => row.reason?.startsWith('growth_'))) return 'individual_growth';
  return 'other';
}

// 최초 동시 출발, 사망·부활로 인한 인원 변경, 틈 입장은 합류로 세지 않는다.
// 시작할 때 한 번, 이후 runRandomIsolationMatch의 onFrame(frame, { events })에서 호출한다.
export function createReunionTrace(initialActors, exampleLimit = 5) {
  const owners = new Map(initialActors.map(actor => [id(actor), group(actor)]));
  const previous = new Map(), active = new Map(), examples = [];
  const totals = { joined: 0, split: 0, held: 0, censored: 0, reasons: {}, outcomes: {}, subsequentActions: 0 };
  let cursor = 0, last = -Infinity;
  function close(team, outcome, now) {
    const window = active.get(team);
    if (!window) return;
    active.delete(team);
    increment(totals.outcomes, outcome);
    if (window.splitAt == null) {
      increment(totals, outcome === 'held' ? 'held' : 'censored');
      return;
    }
    totals.split++;
    const reason = classifySplit(window);
    increment(totals.reasons, reason);
    if (window.actions.some(row => row.sec > window.splitAt)) totals.subsequentActions++;
    if (examples.length < exampleLimit) examples.push({ team, joinedAt: window.joinedAt, splitAt: window.splitAt,
      closedAt: now, reason, outcome, readyAt: window.readyAt, actions: window.actions });
  }
  function observe(frame, { events }) {
    const now = Number(frame.matchSec);
    if (!Number.isFinite(now) || now < last || events.length < cursor) throw Error('경기 시각 또는 누적 사건이 역행함');
    last = now;
    const groups = new Map();
    for (const row of frame.survivors || []) {
      if (!(row.hp > 0) || (row._combatSpaceId || 'world') !== 'world') continue;
      const team = group(row);
      if (!groups.has(team)) groups.set(team, []);
      groups.get(team).push(row);
    }
    const start = cursor;
    cursor = events.length;
    for (const team of new Set([...groups.keys(), ...previous.keys()])) {
      const rows = groups.get(team) || [];
      const members = JSON.stringify(rows.map(id).sort());
      const prev = previous.get(team);
      const joined = rows.length > 1 && rows.every(row => row.zoneId === rows[0].zoneId && row.mapId === rows[0].mapId);
      const readyAt = Object.fromEntries(rows.map(row => [id(row),
        Math.max(row._growthReadyAtSec || 0, row._actionReadyAtSec || 0)]));
      previous.set(team, { members, joined, readyAt });
      if (rows.length < 2 || prev?.members !== members) {
        close(team, 'roster_change', now);
        if (!rows.length) previous.delete(team);
        continue;
      }
      const window = active.get(team);
      if (window && !joined && window.splitAt == null && now <= window.until) {
        window.splitAt = now;
        window.readyAt = prev.readyAt;
      }
      if (window?.splitAt != null) {
        for (let i = start; i < cursor; i++) {
          const e = events[i];
          if (owners.get(e.who) !== team || second(e) > window.until || second(e) < window.joinedAt) continue;
          if (e.kind === 'move' && e.from !== e.to) window.moves.push(e);
          if (['action_cycle', 'move', 'field_resource', 'craft', 'skill_cast'].includes(e.kind)) {
            window.actions.push({ sec: second(e), who: e.who, kind: e.kind, to: e.to, reason: e.reason || e.chosen });
          }
        }
      }
      if (window && now >= window.until) close(team, window.splitAt == null ? 'held' : 'elapsed', window.until);
      if (!prev.joined && joined) {
        close(team, 'rejoined', now);
        active.set(team, { joinedAt: now, until: now + 20, moves: [], actions: [] });
        totals.joined++;
      }
    }
  }
  function finish() {
    for (const team of active.keys()) close(team, 'end', last);
    return structuredClone({ ...totals, examples });
  }
  return { observe, finish };
}

// 직전 공개 화면에 보였다는 이유로 사용 가능했다고 추정하지 않는다.
// 실제 시전 순간에 기록된 주 대상만 비교하고 동료 치유의 부작용과 취소도 센다.
export function summarizeCastDecisions(initialActors, events, endSec) {
  const byId = new Map(initialActors.map(actor => [id(actor), actor]));
  const owner = who => byId.has(who) ? group(byId.get(who)) : '';
  const prior = new Map(), pending = new Map(), aided = new Map();
  const focus = { compared: 0, outcomes: {}, unrecorded: 0 };
  const heal = { started: 0, resolved: 0, effective: 0, restored: 0, overheal: 0, cancelled: {}, pending: 0,
    lifeLostWithin20: 0, survived20: 0, censored: 0, duplicateWindows: 0 };
  const key = (a, b, zoneId) => JSON.stringify([owner(a), owner(b), zoneId]);
  const settle = (who, now, lost = false) => {
    if (!aided.has(who)) return;
    const elapsed = now - aided.get(who);
    increment(heal, elapsed > 20 || (!lost && elapsed >= 20) ? 'survived20' : lost ? 'lifeLostWithin20' : 'censored');
    aided.delete(who);
  };
  for (const event of events) {
    const { kind, who, targetId, zoneId, castId } = event, now = second(event);
    if (kind === 'death' || kind === 'elimination' || kind === 'revive' || kind === 'dimension_rift_space' || kind === 'move') {
      const member = kind === 'elimination' ? event.victimId : who;
      for (const [k, hit] of prior) if (hit.b === member || hit.a === member) prior.delete(k);
      if (kind !== 'move' && kind !== 'dimension_rift_space') settle(member, now, kind !== 'revive');
    }
    if (kind === 'battle' && owner(event.a) && owner(event.b) && owner(event.a) !== owner(event.b)
      && !['equipment_effect', 'character_skill_splash'].includes(event.subkind) && event.damage > 0) {
      const k = key(event.a, event.b, zoneId);
      if (event.lethal) prior.delete(k);
      else prior.set(k, event);
    }
    if (kind === 'skill_cast' && owner(who) && owner(targetId) && owner(who) !== owner(targetId)) {
      const last = prior.get(key(who, targetId, zoneId));
      if (!last || last.a === who || now < second(last) || now - second(last) > 4) continue;
      if (!event.targetOptions) { focus.unrecorded++; continue; }
      const old = event.targetOptions.find(row => row.who === last.b);
      const next = event.targetOptions.find(row => row.who === targetId);
      const reason = last.b === targetId ? 'same' : !old ? 'outside_pool' : old.blocked ? 'blocked'
        : old.priorDamage >= old.hp + old.shield ? 'prior_lethal' : next?.killable ? 'other_finish'
          : next?.splash > old.splash ? 'splash' : 'alternative';
      focus.compared++;
      increment(focus.outcomes, reason);
    }
    if (kind === 'skill_cast' && owner(who) && owner(who) === owner(targetId) && who !== targetId
      && byId.get(who)?.characterSkills?.[event.slot]?.type === 'heal_skill') {
      pending.set(castId, targetId);
      heal.started++;
    } else if (pending.has(castId) && (kind === 'skill_cancel' || kind === 'skill')) {
      const patient = pending.get(castId);
      pending.delete(castId);
      if (kind === 'skill_cancel') { increment(heal.cancelled, event.reason || 'unknown'); continue; }
      heal.resolved++;
      heal.overheal += Number(event.overheal || 0);
      if (!(event.heal > 0)) continue;
      heal.effective++;
      heal.restored += event.heal;
      if (aided.has(patient) && now - aided.get(patient) <= 20) heal.duplicateWindows++;
      else settle(patient, now);
      aided.set(patient, now);
    }
  }
  heal.pending = pending.size;
  for (const who of aided.keys()) settle(who, endSec);
  return { focus, heal };
}
