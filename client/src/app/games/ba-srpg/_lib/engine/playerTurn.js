import {
  COVER_MAX_HP, MISSIONS, STUDENTS, MAX_FORMATION_SIZE, STATUS_DEFS, OBSTACLES,
} from '../baSrpgData.js';
import {
  normalizeState, normalizeFormationIds, createMissionObjective, createBattle, getMission, createRng,
  safeWholeNumber, clamp, inside,
} from '../baSrpgState.js';
import { missionLockInfo, addLog, addItem } from './progression.js';
import {
  distance, keyOf, occupiedBy, coverDurabilityAt, tileDefense, attackAccuracyMod, effectiveDefense,
  selectedUnit, selectedEnemy, weaponBonus, isActionLockedByStatus, statusActionBlockText, absorbDamage,
  applyStatus, applyShield, applyModifier, aliveUnits, aliveEnemies, allAliveUnitsDone,
} from './battleRules.js';
import { skillsForUnit } from './formation.js';
import { applyBattleOutcome } from './missionRewards.js';
import { stepToward, enemyPhase } from './enemyPhase.js';

function captureObjectiveIfReached(battle, unitId) {
  const objective = battle.objective || createMissionObjective(battle.missionId);
  if (objective.captured) return { battle, message: '' };
  const unit = battle.units.find((row) => row.id === unitId && row.hp > 0);
  if (!unit || unit.x !== objective.x || unit.y !== objective.y) return { battle, message: '' };
  const message = `[목표 확보: ${objective.label}] ${unit.name}: ${objective.detail}`;
  return {
    battle: {
      ...battle,
      objective: {
        ...objective,
        captured: true,
        capturedBy: unit.id,
        capturedTurn: Number(battle.turn || 1),
      },
      lastResult: message,
    },
    message,
  };
}

function finishPlayerAction(state, battle, message) {
  const resolved = applyBattleOutcome(addLog(state, message), battle);
  if (resolved.battle?.phase !== 'player') return resolved;
  return allAliveUnitsDone(resolved.battle) ? endTurnAction(resolved) : resolved;
}

export function startMissionAction(state, missionId) {
  const current = normalizeState(state);
  const mission = getMission(missionId);
  const index = MISSIONS.findIndex((item) => item.id === mission.id);
  const lockInfo = missionLockInfo(current, mission, index);
  if (lockInfo.locked) return addLog(current, `${mission.name} 출정 불가. ${lockInfo.reason}.`);
  const formationIds = normalizeFormationIds(current.selectedStudentIds);
  if (!formationIds.length) return addLog(current, '출전 편성에 학생이 없습니다.');
  return addLog({
    ...current,
    selectedMissionId: mission.id,
    selectedStudentIds: formationIds,
    battle: createBattle(mission.id, formationIds),
  }, `${mission.name} 출정을 시작했습니다.`);
}

export function setFormationAction(state, studentId, selected) {
  const current = normalizeState(state);
  if (!STUDENTS.some((student) => student.id === studentId)) return current;
  const currentIds = normalizeFormationIds(current.selectedStudentIds);
  const shouldSelect = selected !== false;
  if (shouldSelect && currentIds.includes(studentId)) return current;
  if (shouldSelect && currentIds.length >= MAX_FORMATION_SIZE) return addLog(current, `출전 편성은 최대 ${MAX_FORMATION_SIZE}명입니다.`);
  const nextIds = shouldSelect
    ? [...currentIds, studentId]
    : currentIds.filter((id) => id !== studentId);
  if (!nextIds.length) return addLog(current, '최소 1명은 편성해야 합니다.');
  return addLog({
    ...current,
    selectedStudentIds: nextIds,
  }, `편성 변경: ${nextIds.map((id) => STUDENTS.find((student) => student.id === id)?.name || id).join(', ')}`);
}

export function selectUnitAction(state, unitId) {
  const current = normalizeState(state);
  return {
    ...current,
    battle: { ...current.battle, selectedUnitId: unitId },
  };
}

export function selectEnemyAction(state, enemyId) {
  const current = normalizeState(state);
  return {
    ...current,
    battle: { ...current.battle, targetEnemyId: enemyId },
  };
}

export function moveSelectedAction(state, dx, dy) {
  const current = normalizeState(state);
  const battle = current.battle;
  if (battle.phase !== 'player') return addLog(current, '플레이어 턴이 아닙니다.');
  const unit = selectedUnit(battle);
  if (!unit || unit.hp <= 0) return addLog(current, '이동할 학생이 없습니다.');
  if (isActionLockedByStatus(unit)) return addLog(current, statusActionBlockText(unit));
  if (unit.acted) return addLog(current, `${unit.name}: 이미 행동을 마쳤습니다.`);
  if (Number(unit.ap || 0) <= 0) return addLog(current, `${unit.name}의 AP가 부족합니다.`);
  const x = Number(unit.x || 0) + Number(dx || 0);
  const y = Number(unit.y || 0) + Number(dy || 0);
  if (!inside(x, y) || OBSTACLES.has(keyOf(x, y))) return addLog(current, '이동할 수 없는 칸입니다.');
  if (occupiedBy(battle.units, battle.enemies, x, y, unit.id)) return addLog(current, '이미 다른 유닛이 있는 칸입니다.');
  const nextBattle = {
    ...battle,
    units: battle.units.map((row) => (
      row.id === unit.id ? { ...row, x, y, ap: Number(row.ap || 0) - 1 } : row
    )),
    lastResult: `${unit.name} 이동`,
  };
  const captured = captureObjectiveIfReached(nextBattle, unit.id);
  if (captured.message) {
    return applyBattleOutcome(addLog(current, captured.message), captured.battle);
  }
  return {
    ...current,
    battle: nextBattle,
  };
}

export function attackSelectedAction(state, enemyId) {
  const current = normalizeState(state);
  const battle = current.battle;
  if (battle.phase !== 'player') return addLog(current, '플레이어 턴이 아닙니다.');
  const unit = selectedUnit(battle);
  const enemy = battle.enemies.find((row) => row.id === enemyId && row.hp > 0) || selectedEnemy(battle);
  if (!unit || !enemy) return addLog(current, '공격 대상이 없습니다.');
  if (isActionLockedByStatus(unit)) return addLog(current, statusActionBlockText(unit));
  if (unit.acted) return addLog(current, `${unit.name}: 이미 행동을 마쳤습니다.`);
  if (Number(unit.ap || 0) <= 0) return addLog(current, `${unit.name}의 AP가 부족합니다.`);
  if (distance(unit, enemy) > Number(unit.range || 1)) return addLog(current, `${enemy.name}: 사거리 밖입니다.`);
  const bonus = weaponBonus(current);
  const rng = createRng(`${current.runId}|atk|${battle.turn}|${unit.id}|${enemy.id}|${unit.ap}|${enemy.hp}`);
  const hit = rng() < clamp(
    0.78 + bonus.acc / 100 + attackAccuracyMod(unit, enemy, battle) - tileDefense(battle, enemy.x, enemy.y) * 0.04,
    0.35,
    0.97,
  );
  const rawDamage = Math.max(
    1,
    Number(unit.atk || 0) + bonus.atk - effectiveDefense(enemy) - tileDefense(battle, enemy.x, enemy.y),
  );
  const damage = hit ? rawDamage : 0;
  const damageResult = absorbDamage(enemy, damage);
  const nextEnemies = battle.enemies.map((row) => (
    row.id === enemy.id ? damageResult.actor : row
  ));
  const defeated = nextEnemies.find((row) => row.id === enemy.id)?.hp <= 0;
  const shieldText = damageResult.absorbed ? ` (보호막 ${damageResult.absorbed})` : '';
  const nextBattle = {
    ...battle,
    enemies: nextEnemies,
    units: battle.units.map((row) => (
      row.id === unit.id ? { ...row, ap: Number(row.ap || 0) - 1, acted: true } : row
    )),
    targetEnemyId: defeated ? '' : enemy.id,
    lastResult: hit ? `${unit.name} -> ${enemy.name} ${damage} 피해${shieldText}${defeated ? ' 격파' : ''}` : `${unit.name} 공격 빗나감`,
  };
  return finishPlayerAction(current, nextBattle, nextBattle.lastResult);
}

export function damageCover(battle, x, y, amount) {
  const key = keyOf(x, y);
  const before = coverDurabilityAt(battle, x, y);
  if (!before || Number(amount || 0) <= 0) {
    return { battle, before, after: before, damage: 0, destroyed: false };
  }
  const after = Math.max(0, before - Math.max(0, safeWholeNumber(amount, 0)));
  return {
    battle: { ...battle, coverHp: { ...battle.coverHp, [key]: after } },
    before,
    after,
    damage: before - after,
    destroyed: before > 0 && after <= 0,
  };
}

function deploySmokeZone(battle, unit, skill) {
  const definition = skill.zone;
  if (!definition || definition.type !== 'Smoke') return battle;
  const zone = {
    id: `smoke-${unit.id}-${battle.turn}`,
    type: 'Smoke',
    x: unit.x,
    y: unit.y,
    radius: Math.max(0, safeWholeNumber(definition.radius, 1)),
    duration: Math.max(1, safeWholeNumber(definition.duration, 1)),
    accuracyMod: clamp(Number(definition.accuracyMod ?? -0.2), -0.5, 0),
    sourceId: unit.id,
  };
  const zones = (Array.isArray(battle.zones) ? battle.zones : []).filter((row) => row.sourceId !== unit.id || row.type !== 'Smoke');
  return { ...battle, zones: [...zones, zone] };
}

export function skillModifierText(modifier) {
  if (!modifier?.stat) return '';
  const labels = { Accuracy: '명중', Evasion: '회피', Move: '이동', Defense: '방어' };
  const value = Number(modifier.add || 0);
  const amount = ['Accuracy', 'Evasion'].includes(modifier.stat)
    ? `${value >= 0 ? '+' : ''}${Math.round(value * 100)}%`
    : `${value >= 0 ? '+' : ''}${value}`;
  return `${labels[modifier.stat] || modifier.stat} ${amount}`;
}

export function executeSkillAction(state, skillId) {
  const current = normalizeState(state);
  let battle = current.battle;
  if (battle.phase !== 'player') return addLog(current, '플레이어 턴이 아닙니다.');
  const unit = selectedUnit(battle);
  if (!unit || unit.hp <= 0) return addLog(current, '스킬을 사용할 학생이 없습니다.');
  const skill = skillsForUnit(unit).find((row) => row.id === skillId);
  if (!skill) return addLog(current, `${unit.name}: 사용할 수 없는 전술 스킬입니다.`);
  if (isActionLockedByStatus(unit)) return addLog(current, statusActionBlockText(unit));
  if (unit.acted) return addLog(current, `${unit.name}: 이미 행동을 마쳤습니다.`);
  if (Number(unit.ap || 0) < Number(skill.apCost || 0)) return addLog(current, `${unit.name}의 AP가 부족합니다.`);

  if (skill.target === 'self') {
    const affectedIds = skill.teamwide
      ? new Set(battle.units.filter((row) => row.hp > 0).map((row) => row.id))
      : new Set([unit.id]);
    const nextUnits = battle.units.map((row) => {
      if (!affectedIds.has(row.id)) return row;
      let next = { ...row };
      if (skill.heal) next = { ...next, hp: Math.min(next.maxHp, Number(next.hp || 0) + Number(skill.heal || 0)) };
      if (skill.shield) next = applyShield(next, skill.shield, skill.duration);
      if (skill.modifier) next = applyModifier(next, skill.modifier, skill.id);
      if (row.id === unit.id && skill.overwatch) {
        next = {
          ...next,
          overwatch: {
            duration: Math.max(1, safeWholeNumber(skill.overwatch.duration, 1)),
            shots: Math.max(1, safeWholeNumber(skill.overwatch.shots, 1)),
            range: Math.max(1, safeWholeNumber(skill.overwatch.range, row.range || 1)),
          },
        };
      }
      if (row.id === unit.id) next = { ...next, ap: Number(next.ap || 0) - Number(skill.apCost || 0), acted: true };
      return next;
    });
    battle = deploySmokeZone({ ...battle, units: nextUnits }, unit, skill);
    let resultText = `${unit.name} ${skill.name}`;
    if (skill.heal) resultText += `. HP +${skill.heal}`;
    else if (skill.shield) resultText += `. 보호막 +${skill.shield}`;
    else if (skill.overwatch) resultText += `. 오버워치 전개, 반응 사격 ${skill.overwatch.shots}회 대기`;
    else if (skill.zone?.type === 'Smoke') resultText += `. 연막 지대 전개, 반경 ${skill.zone.radius} · ${skill.zone.duration}라운드`;
    else if (skill.modifier) resultText += `. ${affectedIds.size}명 ${skillModifierText(skill.modifier)} 강화`;
    return finishPlayerAction(current, {
      ...battle,
      lastResult: resultText,
    }, resultText);
  }

  const enemy = battle.enemies.find((row) => row.id === battle.targetEnemyId && row.hp > 0) || selectedEnemy(battle);
  if (!enemy || enemy.hp <= 0) return addLog(current, '스킬 대상이 없습니다.');
  const dist = distance(unit, enemy);
  if (dist < Number(skill.rangeMin || 0) || dist > Number(skill.rangeMax || 1)) {
    return addLog(current, `${skill.name}: ${enemy.name}까지 거리 ${dist}, 사거리 ${skill.rangeMin}-${skill.rangeMax}`);
  }

  const bonus = weaponBonus(current);
  const rng = createRng(`${current.runId}|skill|${battle.turn}|${unit.id}|${enemy.id}|${skill.id}|${unit.ap}|${enemy.hp}`);
  const coverResult = damageCover(battle, enemy.x, enemy.y, skill.coverDamage);
  battle = coverResult.battle;
  const targets = skill.radius
    ? battle.enemies.filter((row) => row.hp > 0 && distance(row, enemy) <= Number(skill.radius || 0))
    : [battle.enemies.find((row) => row.id === enemy.id) || enemy];
  let nextEnemies = battle.enemies;
  const targetResults = [];

  targets.forEach((target) => {
    let nextTarget = nextEnemies.find((row) => row.id === target.id) || target;
    const hitChance = clamp(
      0.78
        + Number(skill.accuracyAdd || 0)
        + bonus.acc / 100
        + attackAccuracyMod(unit, nextTarget, battle)
        - tileDefense(battle, nextTarget.x, nextTarget.y) * 0.04,
      0.3,
      0.97,
    );
    const hitTotal = Math.max(1, safeWholeNumber(skill.hits, 1));
    const hasDamage = Number(skill.damageMul ?? 1) > 0;
    const effectOnly = !hasDamage && Boolean(skill.modifier) && !skill.statusId;
    let landed = 0;
    let hpDamage = 0;
    let shieldAbsorbed = 0;
    const rawDamage = hasDamage
      ? Math.max(0, Math.floor(
        (Number(unit.atk || 0) + bonus.atk + (skill.techDamage ? 2 : 0))
          * Number(skill.damageMul ?? 1)
          - (skill.techDamage ? Math.floor(effectiveDefense(nextTarget) / 2) : effectiveDefense(nextTarget))
          - tileDefense(battle, nextTarget.x, nextTarget.y)
      ))
      : 0;

    for (let hitIndex = 0; hitIndex < hitTotal && nextTarget.hp > 0; hitIndex += 1) {
      if (!hasDamage) break;
      if (rng() >= hitChance) continue;
      landed += 1;
      const damageResult = absorbDamage(nextTarget, rawDamage);
      nextTarget = damageResult.actor;
      hpDamage += damageResult.hpDamage;
      shieldAbsorbed += damageResult.absorbed;
    }

    const effectHit = effectOnly ? true : hasDamage ? landed > 0 : rng() < hitChance;
    if (effectHit && skill.modifier) nextTarget = applyModifier(nextTarget, skill.modifier, skill.id);
    const statusRolled = Boolean(effectHit && skill.statusId);
    const statusApplied = statusRolled && rng() < Number(skill.statusChance || 0);
    if (statusApplied) nextTarget = applyStatus(nextTarget, skill.statusId, skill.duration);

    nextEnemies = nextEnemies.map((row) => (row.id === target.id ? nextTarget : row));
    targetResults.push({
      id: target.id,
      name: target.name,
      landed,
      hitTotal,
      hpDamage,
      shieldAbsorbed,
      effectHit,
      statusRolled,
      statusApplied,
      defeated: nextTarget.hp <= 0,
    });
  });

  let nextUnits = battle.units.map((row) => (
    row.id === unit.id ? { ...row, ap: Number(row.ap || 0) - Number(skill.apCost || 0), acted: true } : row
  ));
  if (Number(skill.advance || 0) > 0 && targetResults[0]?.effectHit) {
    const movingUnit = nextUnits.find((row) => row.id === unit.id);
    const advancePos = stepToward(movingUnit, enemy, { ...battle, units: nextUnits, enemies: nextEnemies });
    if (advancePos.x !== movingUnit.x || advancePos.y !== movingUnit.y) {
      nextUnits = nextUnits.map((row) => row.id === movingUnit.id ? { ...row, x: advancePos.x, y: advancePos.y } : row);
    }
  }

  const primaryResult = targetResults.find((row) => row.id === enemy.id) || targetResults[0];
  const defeated = Boolean(primaryResult?.defeated);
  const totalHpDamage = targetResults.reduce((sum, row) => sum + row.hpDamage, 0);
  const totalLanded = targetResults.reduce((sum, row) => sum + row.landed, 0);
  const totalShots = targetResults.reduce((sum, row) => sum + row.hitTotal, 0);
  const statusName = STATUS_DEFS[skill.statusId]?.name || '';
  const statusAppliedCount = targetResults.filter((row) => row.statusApplied).length;
  const statusResistedCount = targetResults.filter((row) => row.statusRolled && !row.statusApplied).length;
  const modifierAppliedCount = skill.modifier ? targetResults.filter((row) => row.effectHit).length : 0;
  const resultParts = [`${unit.name} ${skill.name}`];
  if (coverResult.damage) resultParts.push(`엄폐 ${coverResult.damage} 피해${coverResult.destroyed ? ' · 엄폐 파괴' : ` (${coverResult.after}/${COVER_MAX_HP})`}`);
  if (Number(skill.damageMul ?? 1) > 0) resultParts.push(`${totalLanded}/${totalShots}회 명중 · HP ${totalHpDamage} 피해`);
  if (skill.modifier && modifierAppliedCount) resultParts.push(`${skillModifierText(skill.modifier)} ${modifierAppliedCount}명 적용`);
  if (skill.statusId) {
    if (statusAppliedCount) resultParts.push(`${statusName} 부여 ${statusAppliedCount}명`);
    if (statusResistedCount) resultParts.push(`${statusName} 저항 ${statusResistedCount}명`);
  }
  if (!targetResults.some((row) => row.effectHit)) resultParts.push('빗나감');
  const defeatedCount = targetResults.filter((row) => row.defeated).length;
  if (defeatedCount) resultParts.push(`${defeatedCount}명 격파`);
  if (Number(skill.advance || 0) > 0) resultParts.push('1칸 전진');
  const resultText = resultParts.join(' · ');
  const nextBattle = {
    ...battle,
    enemies: nextEnemies,
    units: nextUnits,
    targetEnemyId: defeated ? '' : enemy.id,
    lastResult: resultText,
  };
  return finishPlayerAction(current, nextBattle, resultText);
}

export function consumeBandageAction(state) {
  const current = normalizeState(state);
  const battle = current.battle;
  const unit = selectedUnit(battle);
  if (!unit) return current;
  if (Number(current.inventory.con_bandage || 0) <= 0) return addLog(current, '붕대가 없습니다.');
  if (isActionLockedByStatus(unit)) return addLog(current, statusActionBlockText(unit));
  if (unit.acted) return addLog(current, `${unit.name}: 이미 행동을 마쳤습니다.`);
  if (Number(unit.ap || 0) <= 0) return addLog(current, `${unit.name}의 AP가 부족합니다.`);
  const heal = 16;
  const nextBattle = {
    ...battle,
    units: battle.units.map((row) => (
      row.id === unit.id
        ? { ...row, hp: Math.min(row.maxHp, Number(row.hp || 0) + heal), ap: 0, acted: true }
        : row
    )),
    lastResult: `${unit.name} 붕대 사용`,
  };
  const next = addLog({
    ...current,
    inventory: addItem(current.inventory, 'con_bandage', -1),
    battle: nextBattle,
  }, `${unit.name} HP +${heal}`);

  return allAliveUnitsDone(nextBattle) ? endTurnAction(next) : next;
}

export function waitSelectedUnitAction(state) {
  const current = normalizeState(state);
  const battle = current.battle;
  if (battle.phase !== 'player') return addLog(current, '플레이어 턴이 아닙니다.');
  const unit = selectedUnit(battle);
  if (!unit || unit.hp <= 0) return addLog(current, '대기할 학생이 없습니다.');
  if (isActionLockedByStatus(unit)) return addLog(current, statusActionBlockText(unit));
  if (unit.acted || Number(unit.ap || 0) <= 0) return addLog(current, `${unit.name}: 이미 행동을 마쳤습니다.`);

  const nextBattle = {
    ...battle,
    units: battle.units.map((row) => (
      row.id === unit.id ? { ...row, ap: 0, acted: true } : row
    )),
    lastResult: `${unit.name} 대기`,
  };
  const next = addLog({
    ...current,
    battle: nextBattle,
  }, nextBattle.lastResult);

  return allAliveUnitsDone(nextBattle) ? endTurnAction(next) : next;
}

export function endTurnAction(state) {
  const current = normalizeState(state);
  if (current.battle.phase !== 'player') return current;
  return enemyPhase({
    ...current,
    battle: { ...current.battle, phase: 'enemy' },
  });
}

export function autoPlayerTurnAction(state) {
  let current = normalizeState(state);
  if (current.battle.phase !== 'player') return current;
  const unitIds = aliveUnits(current.battle).map((unit) => unit.id);
  for (const unitId of unitIds) {
    if (current.battle.phase !== 'player') break;
    current = selectUnitAction(current, unitId);
    const unit = current.battle.units.find((row) => row.id === unitId && row.hp > 0);
    if (!unit || unit.acted || Number(unit.ap || 0) <= 0) continue;
    const enemy = aliveEnemies(current.battle).sort((a, b) => distance(unit, a) - distance(unit, b))[0];
    if (!enemy) {
      const objective = current.battle.objective;
      if (objective && !objective.captured) {
        const pos = stepToward(unit, objective, current.battle);
        current = moveSelectedAction(current, pos.x - unit.x, pos.y - unit.y);
      }
      continue;
    }
    if (distance(unit, enemy) > unit.range) {
      const pos = stepToward(unit, enemy, current.battle);
      current = moveSelectedAction(current, pos.x - unit.x, pos.y - unit.y);
    }
    current = attackSelectedAction(current, enemy.id);
  }
  if (current.battle.phase === 'player') current = endTurnAction(current);
  return current;
}

export function tacticalSkillRows(state) {
  const current = normalizeState(state);
  const battle = current.battle;
  const unit = selectedUnit(battle);
  const enemy = battle.enemies.find((row) => row.id === battle.targetEnemyId && row.hp > 0) || selectedEnemy(battle);
  return skillsForUnit(unit).map((skill) => {
    const hasAp = unit && Number(unit.ap || 0) >= Number(skill.apCost || 0);
    const inPhase = battle.phase === 'player';
    const lockedByStatus = Boolean(unit && isActionLockedByStatus(unit));
    const targetDistance = skill.target === 'enemy' && unit && enemy ? distance(unit, enemy) : 0;
    const inRange = skill.target !== 'enemy' || (targetDistance >= Number(skill.rangeMin || 0) && targetDistance <= Number(skill.rangeMax || 1));
    const canUse = Boolean(inPhase && unit?.hp > 0 && !unit.acted && !lockedByStatus && hasAp && inRange);
    let note = skill.desc;
    if (!inPhase) note = '플레이어 턴 아님';
    else if (!unit || unit.hp <= 0) note = '사용할 학생 없음';
    else if (lockedByStatus) note = statusActionBlockText(unit);
    else if (unit.acted) note = '이미 행동 완료';
    else if (!hasAp) note = `AP ${skill.apCost} 필요`;
    else if (!inRange) note = `거리 ${targetDistance} / 사거리 ${skill.rangeMin}-${skill.rangeMax}`;
    return {
      ...skill,
      canUse,
      ownerName: unit?.name || '',
      targetName: skill.target === 'enemy' ? enemy?.name || '대상 없음' : unit?.name || '학생 없음',
      rangeText: skill.target === 'enemy' ? `${skill.rangeMin}-${skill.rangeMax}` : '자신',
      note,
    };
  });
}
