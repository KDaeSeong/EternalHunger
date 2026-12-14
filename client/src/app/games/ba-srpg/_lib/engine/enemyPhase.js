import {
  GRID, MISSION_EVENTS, ENEMY_PATTERNS, OBSTACLES, AI_RULES, AI_COVER_HP_RATIO,
} from '../baSrpgData.js';
import {
  normalizeBattle, difficultyRule, createEnemy, getMission, createRng, clamp, inside,
} from '../baSrpgState.js';
import { addLog } from './progression.js';
import {
  distance, keyOf, occupiedBy, tileDefense, coverDamageNote, effectiveMove, attackAccuracyMod,
  effectiveDefense, weaponBonus, hasStatus, isActionLockedByStatus, absorbDamage, applyStatus,
  applyShield, applyModifier, processRoundEndTicks, aliveEnemies,
} from './battleRules.js';
import { applyBattleOutcome } from './missionRewards.js';

export function stepToward(actor, target, battle) {
  const start = { x: actor.x, y: actor.y };
  const queue = [{ ...start, depth: 0, first: null }];
  const visited = new Set([keyOf(start.x, start.y)]);
  let best = { ...start, first: null, depth: 0, targetDistance: distance(start, target) };

  while (queue.length) {
    const current = queue.shift();
    const neighbors = [
      { x: current.x + 1, y: current.y },
      { x: current.x - 1, y: current.y },
      { x: current.x, y: current.y + 1 },
      { x: current.x, y: current.y - 1 },
    ];
    neighbors.forEach((position) => {
      const key = keyOf(position.x, position.y);
      if (visited.has(key) || !inside(position.x, position.y) || OBSTACLES.has(key)) return;
      if (occupiedBy(battle.units, battle.enemies, position.x, position.y, actor.id)) return;
      visited.add(key);
      const node = {
        ...position,
        depth: current.depth + 1,
        first: current.first || position,
      };
      const targetDistance = distance(node, target);
      if (
        targetDistance < best.targetDistance
        || (targetDistance === best.targetDistance && node.depth < best.depth)
        || (targetDistance === best.targetDistance && node.depth === best.depth && key < keyOf(best.x, best.y))
      ) {
        best = { ...node, targetDistance };
      }
      queue.push(node);
    });
  }

  return best.first || start;
}

function openAdjacentTiles(actor, battle) {
  return [
    { x: actor.x + 1, y: actor.y },
    { x: actor.x - 1, y: actor.y },
    { x: actor.x, y: actor.y + 1 },
    { x: actor.x, y: actor.y - 1 },
  ].filter((pos) => inside(pos.x, pos.y)
    && !OBSTACLES.has(keyOf(pos.x, pos.y))
    && !occupiedBy(battle.units, battle.enemies, pos.x, pos.y, actor.id));
}

export function coverStep(actor, target, battle) {
  if (tileDefense(battle, actor.x, actor.y) > 0) return null;
  const candidates = openAdjacentTiles(actor, battle).filter((pos) => tileDefense(battle, pos.x, pos.y) > 0);
  candidates.sort((a, b) => {
    const distanceDelta = distance(a, target) - distance(b, target);
    if (distanceDelta !== 0) return distanceDelta;
    return keyOf(a.x, a.y).localeCompare(keyOf(b.x, b.y));
  });
  return candidates[0] || null;
}

function aiRuleLog(rule, message) {
  return `[${rule}] ${message}`;
}

function openEventSpawn(battle, preferred = {}) {
  const candidates = [preferred];
  for (let x = GRID.width - 1; x >= 0; x -= 1) {
    for (let y = GRID.height - 1; y >= 0; y -= 1) candidates.push({ x, y });
  }
  return candidates.find((position) => (
    inside(Number(position?.x), Number(position?.y))
      && !OBSTACLES.has(keyOf(position.x, position.y))
      && !occupiedBy(battle.units, battle.enemies, position.x, position.y)
  )) || null;
}

function resolveMissionEvents(battle) {
  const definitions = MISSION_EVENTS[battle.missionId] || [];
  const triggered = new Set(battle.triggeredEventIds || []);
  const dueEvents = definitions
    .filter((event) => !triggered.has(event.id) && Number(event.turn || 1) <= Number(battle.turn || 1))
    .sort((a, b) => Number(a.turn || 1) - Number(b.turn || 1));
  let nextBattle = battle;
  const messages = [];

  dueEvents.forEach((event) => {
    let detail = event.detail;
    if (event.kind === 'smoke') {
      const zone = {
        id: `mission-event-${event.id}`,
        type: 'Smoke',
        x: event.x,
        y: event.y,
        radius: event.radius,
        duration: event.duration,
        accuracyMod: event.accuracyMod,
        sourceId: event.id,
      };
      nextBattle = { ...nextBattle, zones: [...nextBattle.zones.filter((row) => row.id !== zone.id), zone] };
    } else if (event.kind === 'reinforcement') {
      const spawn = openEventSpawn(nextBattle, event.enemy);
      if (spawn) {
        const enemy = createEnemy({ ...event.enemy, ...spawn }, difficultyRule(getMission(nextBattle.missionId).difficulty));
        nextBattle = { ...nextBattle, enemies: [...nextBattle.enemies, enemy] };
        detail = `${enemy.name}: (${spawn.x + 1},${spawn.y + 1})에 진입했습니다.`;
      } else {
        detail = '증원 진입 지점이 막혀 이번 증원은 배치되지 못했습니다.';
      }
    } else if (event.kind === 'allySupply') {
      let healed = 0;
      nextBattle = {
        ...nextBattle,
        units: nextBattle.units.map((unit) => {
          if (unit.hp <= 0) return unit;
          const hp = Math.min(unit.maxHp, Number(unit.hp || 0) + Number(event.heal || 0));
          healed += hp - Number(unit.hp || 0);
          return applyShield({ ...unit, hp }, event.shield, event.duration);
        }),
      };
      detail = `생존 학생 HP ${healed} 회복 · 보호막 +${event.shield}.`;
    } else if (event.kind === 'enemyBuff') {
      const source = `mission-event:${event.id}`;
      nextBattle = {
        ...nextBattle,
        enemies: nextBattle.enemies.map((enemy) => (
          enemy.hp > 0
            ? applyModifier(enemy, { stat: event.stat, add: event.add, duration: event.duration }, source)
            : enemy
        )),
      };
      const value = ['Accuracy', 'Evasion'].includes(event.stat)
        ? `${Math.round(Number(event.add || 0) * 100)}%`
        : `${event.add}`;
      detail = `생존 적에게 ${event.stat} +${value}, ${event.duration}턴.`;
    } else if (event.kind === 'hazard') {
      let hitCount = 0;
      let hpDamage = 0;
      nextBattle = {
        ...nextBattle,
        units: nextBattle.units.map((unit) => {
          if (unit.hp <= 0 || distance(unit, event) > Number(event.radius || 0)) return unit;
          const result = absorbDamage(unit, event.damage);
          hitCount += 1;
          hpDamage += result.hpDamage;
          return result.actor;
        }),
      };
      detail = `반경 ${event.radius} 안 학생 ${hitCount}명 · HP ${hpDamage} 피해.`;
    }

    triggered.add(event.id);
    const signal = {
      id: event.id,
      label: event.label,
      kind: event.kind,
      turn: Number(nextBattle.turn || 1),
      action: event.action,
      cue: event.cue,
    };
    const message = `[미션 사건: ${event.label}] ${detail}`;
    messages.push(message);
    nextBattle = {
      ...nextBattle,
      triggeredEventIds: [...triggered],
      lastMissionEvent: signal,
      lastResult: message,
    };
  });

  return { battle: nextBattle, messages };
}

export function enemyPattern(enemy) {
  return ENEMY_PATTERNS[enemy?.patternId] || null;
}

export function enemyPatternReady(enemy, battle) {
  const pattern = enemyPattern(enemy);
  return Boolean(pattern && Number(battle.turn || 1) % Math.max(1, Number(pattern.interval || 1)) === 0);
}

export function patternDamage(actor, target, battle, multiplier = 1) {
  return Math.max(
    1,
    Math.floor(Number(actor.atk || 0) * Number(multiplier || 1))
      - effectiveDefense(target)
      - tileDefense(battle, target.x, target.y),
  );
}

function resolveEnemyPatternAction(battle, actor, target, units, enemies) {
  const pattern = enemyPattern(actor);
  if (!pattern || !enemyPatternReady(actor, battle)) return null;
  const supportPattern = pattern.kind === 'bulwark' || pattern.kind === 'command';
  if (!supportPattern && (!target || distance(actor, target) > Number(pattern.range || actor.range || 1))) return null;
  let nextUnits = units;
  let nextEnemies = enemies;
  let detail = pattern.detail;

  if (pattern.kind === 'mark') {
    nextUnits = units.map((unit) => (
      unit.id === target.id
        ? applyModifier(unit, { stat: 'Evasion', add: -0.12, duration: 2 }, `enemy-pattern:${actor.id}`)
        : unit
    ));
    detail = `${target.name} 회피 -12%, 2턴.`;
  } else if (pattern.kind === 'suppress') {
    const damage = patternDamage(actor, target, battle, pattern.damageMul);
    const result = absorbDamage(target, damage);
    const affected = result.actor.hp > 0 ? applyStatus(result.actor, 'st_confuse', 2) : result.actor;
    nextUnits = units.map((unit) => unit.id === target.id ? affected : unit);
    detail = `${target.name} HP ${result.hpDamage} 피해 · 혼란 2턴${result.absorbed ? ` · 보호막 ${result.absorbed}` : ''}.`;
  } else if (pattern.kind === 'bulwark') {
    const protectedIds = enemies
      .filter((enemy) => enemy.hp > 0 && distance(actor, enemy) <= 2)
      .map((enemy) => enemy.id);
    nextEnemies = enemies.map((enemy) => (
      protectedIds.includes(enemy.id) ? applyShield(enemy, pattern.shield, 2) : enemy
    ));
    detail = `주변 적 ${protectedIds.length}명 보호막 +${pattern.shield}.`;
  } else if (pattern.kind === 'barrage') {
    let totalDamage = 0;
    let hitCount = 0;
    nextUnits = units.map((unit) => {
      if (unit.hp <= 0 || distance(unit, target) > Number(pattern.radius || 0)) return unit;
      const damage = patternDamage(actor, unit, battle, pattern.damageMul);
      const result = absorbDamage(unit, damage);
      totalDamage += result.hpDamage;
      hitCount += 1;
      return result.actor;
    });
    detail = `${target.name} 중심 ${hitCount}명 · HP ${totalDamage} 피해.`;
  } else if (pattern.kind === 'command') {
    nextEnemies = enemies.map((enemy) => {
      if (enemy.hp <= 0) return enemy;
      const accuracy = applyModifier(enemy, { stat: 'Accuracy', add: 0.12, duration: 2 }, `enemy-command-accuracy:${actor.id}`);
      return applyModifier(accuracy, { stat: 'Move', add: 1, duration: 2 }, `enemy-command-move:${actor.id}`);
    });
    detail = `생존 적 ${nextEnemies.filter((enemy) => enemy.hp > 0).length}명 명중 +12% · 이동 +1.`;
  } else if (pattern.kind === 'assault') {
    const damage = patternDamage(actor, target, battle, pattern.damageMul);
    const result = absorbDamage(target, damage);
    nextUnits = units.map((unit) => unit.id === target.id ? result.actor : unit);
    detail = `${target.name} HP ${result.hpDamage} 피해${result.absorbed ? ` · 보호막 ${result.absorbed}` : ''}.`;
  }

  const message = `[적 스킬: ${pattern.name}] ${actor.name} · ${detail}`;
  return {
    units: nextUnits,
    enemies: nextEnemies,
    message,
    signal: {
      id: `${battle.turn}:${actor.id}:${pattern.id}`,
      enemyId: actor.id,
      enemyName: actor.name,
      patternId: pattern.id,
      name: pattern.name,
      action: pattern.action,
      cue: pattern.cue,
      turn: Number(battle.turn || 1),
    },
  };
}

function resolveOverwatchReactions(state, battle, units, enemies, movingEnemy, sequence = 0) {
  let nextUnits = units;
  let actor = { ...movingEnemy };
  let nextEnemies = enemies.map((row) => row.id === actor.id ? actor : row);
  const messages = [];
  const bonus = weaponBonus(state);
  const watchers = nextUnits
    .filter((unit) => unit.hp > 0
      && Number(unit.overwatch?.shots || 0) > 0
      && !isActionLockedByStatus(unit)
      && distance(unit, actor) <= Number(unit.overwatch?.range || unit.range || 1))
    .sort((a, b) => distance(a, actor) - distance(b, actor) || a.id.localeCompare(b.id));

  watchers.forEach((candidate, watcherIndex) => {
    if (actor.hp <= 0) return;
    const watcher = nextUnits.find((row) => row.id === candidate.id) || candidate;
    const currentBattle = { ...battle, units: nextUnits, enemies: nextEnemies };
    const rng = createRng(`${state.runId}|overwatch|${battle.turn}|${watcher.id}|${actor.id}|${sequence}|${watcherIndex}|${actor.hp}`);
    const hitChance = clamp(
      0.68
        + bonus.acc / 100
        + attackAccuracyMod(watcher, actor, currentBattle)
        - tileDefense(currentBattle, actor.x, actor.y) * 0.04,
      0.2,
      0.92,
    );
    const hit = rng() < hitChance;
    const damage = Math.max(
      1,
      Number(watcher.atk || 0) + bonus.atk - effectiveDefense(actor) - tileDefense(currentBattle, actor.x, actor.y),
    );
    const damageResult = absorbDamage(actor, hit ? damage : 0);
    actor = damageResult.actor;
    nextEnemies = nextEnemies.map((row) => row.id === actor.id ? actor : row);
    nextUnits = nextUnits.map((row) => {
      if (row.id !== watcher.id) return row;
      const shots = Math.max(0, Number(row.overwatch?.shots || 0) - 1);
      return { ...row, overwatch: shots > 0 ? { ...row.overwatch, shots } : null };
    });
    messages.push(hit
      ? `[오버워치] ${watcher.name} 반응 사격 → ${actor.name} HP ${damageResult.hpDamage} 피해${damageResult.absorbed ? ` · 보호막 ${damageResult.absorbed}` : ''}${actor.hp <= 0 ? ' · 격파' : ''}`
      : `[오버워치] ${watcher.name} 반응 사격 빗나감`);
  });

  return { units: nextUnits, enemies: nextEnemies, actor, messages };
}

export function enemyPhase(state) {
  let battle = normalizeBattle(state.battle, state.selectedStudentIds);
  const eventResult = resolveMissionEvents(battle);
  battle = eventResult.battle;
  let messages = [...eventResult.messages];
  let units = battle.units;
  let enemies = battle.enemies;
  let lastEnemyPattern = battle.lastEnemyPattern;

  aliveEnemies(battle).forEach((enemy) => {
    const alive = units.filter((unit) => unit.hp > 0);
    if (!alive.length || enemy.hp <= 0) return;
    if (hasStatus(enemy, 'st_stun')) {
      messages.push(aiRuleLog(AI_RULES.wait, `${enemy.name} 기절로 행동 불가`));
      return;
    }
    let actor = enemies.find((row) => row.id === enemy.id) || enemy;
    let target = [...alive].sort((a, b) => distance(actor, a) - distance(actor, b))[0];
    const supportPattern = enemyPattern(actor);
    if (enemyPatternReady(actor, battle) && ['bulwark', 'command'].includes(supportPattern?.kind)) {
      const patternResult = resolveEnemyPatternAction(battle, actor, target, units, enemies);
      if (patternResult) {
        units = patternResult.units;
        enemies = patternResult.enemies;
        lastEnemyPattern = patternResult.signal;
        messages.push(patternResult.message);
        return;
      }
    }
    const lowHp = Number(actor.hp || 0) / Math.max(1, Number(actor.maxHp || actor.hp || 1)) <= AI_COVER_HP_RATIO;
    const cover = lowHp ? coverStep(actor, target, { ...battle, units, enemies }) : null;
    let usedCoverMove = false;
    if (cover) {
      actor = { ...actor, x: cover.x, y: cover.y };
      enemies = enemies.map((row) => row.id === actor.id ? actor : row);
      usedCoverMove = true;
      messages.push(aiRuleLog(AI_RULES.takeCover, `${actor.name} 엄폐 이동 (${actor.x + 1},${actor.y + 1})`));
      const reaction = resolveOverwatchReactions(state, battle, units, enemies, actor, messages.length);
      units = reaction.units;
      enemies = reaction.enemies;
      actor = reaction.actor;
      messages.push(...reaction.messages);
      if (actor.hp <= 0) return;
    }

    target = units.filter((unit) => unit.hp > 0).sort((a, b) => distance(actor, a) - distance(actor, b))[0];
    if (!target) return;
    const range = Number(actor.range || 1);
    if (distance(actor, target) > range) {
      if (usedCoverMove) return;
      const startX = actor.x;
      const startY = actor.y;
      let movedSteps = 0;
      const moveBudget = effectiveMove(actor);
      for (let stepIndex = 0; stepIndex < moveBudget && distance(actor, target) > range; stepIndex += 1) {
        const pos = stepToward(actor, target, { ...battle, units, enemies });
        const moved = pos.x !== actor.x || pos.y !== actor.y;
        if (!moved) break;
        actor = { ...actor, x: pos.x, y: pos.y };
        enemies = enemies.map((row) => row.id === actor.id ? actor : row);
        movedSteps += 1;
        const reaction = resolveOverwatchReactions(state, battle, units, enemies, actor, messages.length + stepIndex);
        units = reaction.units;
        enemies = reaction.enemies;
        actor = reaction.actor;
        messages.push(...reaction.messages);
        if (actor.hp <= 0) break;
      }
      if (actor.hp <= 0) return;
      if (!movedSteps) {
        messages.push(aiRuleLog(AI_RULES.wait, `${actor.name} 이동 불가`));
        return;
      }
      const nextDistance = distance(actor, target);
      const moveRule = nextDistance <= range ? AI_RULES.moveToAttack : AI_RULES.moveToward;
      messages.push(aiRuleLog(moveRule, `${actor.name} ${movedSteps}칸 이동 (${startX + 1},${startY + 1}) → (${actor.x + 1},${actor.y + 1})`));
      if (nextDistance > range) return;
    }

    const patternResult = resolveEnemyPatternAction(battle, actor, target, units, enemies);
    if (patternResult) {
      units = patternResult.units;
      enemies = patternResult.enemies;
      lastEnemyPattern = patternResult.signal;
      messages.push(patternResult.message);
      return;
    }

    const rng = createRng(`${state.runId}|enemy|${battle.turn}|${actor.id}|${target.id}|${actor.hp}|${target.hp}`);
    const currentBattle = { ...battle, units, enemies };
    const hitChance = clamp(
      0.78 + attackAccuracyMod(actor, target, currentBattle) - tileDefense(currentBattle, target.x, target.y) * 0.04,
      0.25,
      0.95,
    );
    const hit = rng() < hitChance;
    const confusionText = hasStatus(actor, 'st_confuse') ? ' (혼란)' : '';
    if (!hit) {
      messages.push(aiRuleLog(AI_RULES.attackIfInRange, `${actor.name} -> ${target.name} 공격 빗나감${confusionText}`));
      return;
    }
    const damage = Math.max(1, Number(actor.atk || 0) - effectiveDefense(target) - tileDefense(currentBattle, target.x, target.y));
    const damageResult = absorbDamage(target, damage);
    units = units.map((unit) => (
      unit.id === target.id ? damageResult.actor : unit
    ));
    messages.push(aiRuleLog(AI_RULES.attackIfInRange, `${actor.name} → ${target.name} ${damage} 피해${coverDamageNote(target, currentBattle)}${confusionText}${damageResult.absorbed ? ` (보호막 ${damageResult.absorbed})` : ''}`));
  });

  const ticked = processRoundEndTicks({ ...battle, units, enemies });
  units = ticked.battle.units;
  enemies = ticked.battle.enemies;
  messages = [...messages, ...ticked.messages];

  battle = {
    ...battle,
    units: units.map((unit) => ({ ...unit, ap: unit.hp > 0 ? 2 : 0, acted: false })),
    enemies,
    turn: Number(battle.turn || 1) + 1,
    phase: 'player',
    lastEnemyPattern,
    lastResult: messages.join(' / ') || '적 턴 종료',
  };

  return applyBattleOutcome(addLog(state, battle.lastResult), battle);
}
