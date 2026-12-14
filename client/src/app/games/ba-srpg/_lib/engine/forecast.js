import { STATUS_DEFS, AI_RULES, AI_COVER_HP_RATIO } from '../baSrpgData.js';
import { normalizeState, normalizeBattle, safeWholeNumber, clamp } from '../baSrpgState.js';
import {
  distance, tileDefense, effectiveMove, attackAccuracyMod, effectiveDefense, selectedUnit, weaponBonus,
  hasStatus, isActionLockedByStatus, statusActionBlockText, canActorTakePlayerAction, statusTickPreview,
  battleStatusRows, aliveUnits, aliveEnemies,
} from './battleRules.js';
import { skillsForUnit } from './formation.js';
import { stepToward, coverStep, enemyPattern, enemyPatternReady, patternDamage } from './enemyPhase.js';
import { damageCover, skillModifierText } from './playerTurn.js';

function attackPreview(attacker, defender, battle, accuracyBonus = 0, attackBonus = 0) {
  if (!attacker || !defender) {
    return {
      hitChancePct: 0,
      hitChance: 0,
      rawDamage: 0,
      hpDamage: 0,
      expectedHpDamage: 0,
      shieldAbsorb: 0,
      lethal: false,
      inCover: false,
    };
  }
  const hitChance = clamp(
    0.78
      + Number(accuracyBonus || 0)
      + attackAccuracyMod(attacker, defender, battle)
      - tileDefense(battle, defender.x, defender.y) * 0.04,
    0.25,
    0.97,
  );
  const rawDamage = Math.max(
    1,
    Number(attacker.atk || 0)
      + Number(attackBonus || 0)
      - effectiveDefense(defender)
      - tileDefense(battle, defender.x, defender.y),
  );
  const shieldAbsorb = Math.min(Number(defender.shield?.amount || 0), rawDamage);
  const hpDamage = Math.max(0, rawDamage - shieldAbsorb);
  return {
    hitChancePct: Math.round(hitChance * 100),
    hitChance,
    rawDamage,
    hpDamage,
    expectedHpDamage: Math.round(hpDamage * hitChance),
    shieldAbsorb,
    lethal: hpDamage >= Number(defender.hp || 0),
    inCover: tileDefense(battle, defender.x, defender.y) > 0,
  };
}

function statusExpectedScore(skill, hitChance) {
  const def = STATUS_DEFS[skill?.statusId];
  if (!def) return 0;
  const chance = Number(hitChance || 0) * Number(skill.statusChance || 0);
  const duration = Math.max(1, Number(skill.duration || 1));
  const dotScore = Number(def.tickDamage || 0) * duration * chance;
  const controlScore = def.id === 'st_stun'
    ? 28
    : def.id === 'st_confuse'
      ? 16
      : def.kind === 'DoT'
        ? 8
        : 6;
  return Math.round(dotScore + controlScore * chance);
}

function skillPreviewForTarget(unit, enemy, skill, battle, bonus) {
  const phaseReady = battle.phase === 'player';
  const lockedByStatus = Boolean(unit && isActionLockedByStatus(unit));
  const unitReady = Boolean(unit?.hp > 0 && !unit.acted && !lockedByStatus);
  const hasAp = Boolean(unit && Number(unit.ap || 0) >= Number(skill.apCost || 0));
  if (skill.target === 'self') {
    const missingHp = Math.max(0, Number(unit?.maxHp || 0) - Number(unit?.hp || 0));
    const healValue = Math.min(missingHp, Number(skill.heal || 0));
    const shieldValue = Number(skill.shield || 0);
    const affectedCount = skill.teamwide ? aliveUnits(battle).length : 1;
    const modifierValue = skill.modifier
      ? Math.max(8, Math.round(Math.abs(Number(skill.modifier.add || 0)) * (['Accuracy', 'Evasion'].includes(skill.modifier.stat) ? 100 : 14))) * affectedCount
      : 0;
    const overwatchValue = skill.overwatch ? 24 : 0;
    const zoneValue = skill.zone?.type === 'Smoke' ? 20 : 0;
    const valueScore = Math.round(healValue + shieldValue * 0.75 + modifierValue + overwatchValue + zoneValue);
    const requiresMissingHp = Boolean(skill.heal && !skill.shield && !skill.modifier && !skill.overwatch && !skill.zone);
    const canUse = Boolean(phaseReady && unitReady && hasAp && (!requiresMissingHp || healValue > 0));
    const detail = healValue
      ? `HP ${healValue} 회복 기대${shieldValue ? ` · 보호막 ${shieldValue}` : ''}`
      : shieldValue
        ? `보호막 ${shieldValue} 부여`
        : skill.overwatch
          ? `반응 사격 ${skill.overwatch.shots}회 · 사거리 ${unit?.range || 0}`
          : skill.zone?.type === 'Smoke'
            ? `반경 ${skill.zone.radius} 연막 · 명중 ${Math.abs(Math.round(Number(skill.zone.accuracyMod || 0) * 100))}% 감소 · ${skill.zone.duration}라운드`
            : skill.modifier
              ? `${affectedCount}명 ${skillModifierText(skill.modifier)} · ${skill.modifier.duration}턴`
              : '현재 지원 효과가 없습니다.';
    return {
      skillId: skill.id,
      skillName: skill.name,
      action: skill.action || 'skill',
      targetId: unit?.id || '',
      targetName: unit?.name || '선택 학생 없음',
      targetType: 'self',
      canUse,
      apCost: Number(skill.apCost || 0),
      distance: 0,
      rangeText: '자신',
      hitChancePct: 100,
      hpDamage: 0,
      expectedHpDamage: 0,
      statusExpectedPct: 0,
      supportValue: valueScore,
      lethal: false,
      valueScore,
      detail,
      reason: !phaseReady
        ? '플레이어 턴 아님'
        : lockedByStatus
          ? statusActionBlockText(unit)
          : !unitReady
            ? '행동 가능한 학생 없음'
            : !hasAp
              ? `AP ${skill.apCost} 필요`
              : requiresMissingHp && healValue <= 0
                ? '회복 대상 없음'
                : '사용 가능',
    };
  }

  if (!unit || !enemy) {
    return {
      skillId: skill.id,
      skillName: skill.name,
      action: skill.action || 'skill',
      targetId: '',
      targetName: '대상 없음',
      targetType: 'enemy',
      canUse: false,
      apCost: Number(skill.apCost || 0),
      distance: 0,
      rangeText: `${skill.rangeMin}-${skill.rangeMax}`,
      hitChancePct: 0,
      hpDamage: 0,
      expectedHpDamage: 0,
      statusExpectedPct: 0,
      supportValue: 0,
      lethal: false,
      valueScore: 0,
      detail: '공격할 적이 없습니다.',
      reason: '대상 없음',
    };
  }

  const targetDistance = distance(unit, enemy);
  const inRange = targetDistance >= Number(skill.rangeMin || 0) && targetDistance <= Number(skill.rangeMax || 1);
  const coverPreview = damageCover(battle, enemy.x, enemy.y, skill.coverDamage);
  const previewBattle = coverPreview.battle;
  const hitChance = clamp(
    0.78
      + Number(skill.accuracyAdd || 0)
      + Number(bonus.acc || 0) / 100
      + attackAccuracyMod(unit, enemy, previewBattle)
      - tileDefense(previewBattle, enemy.x, enemy.y) * 0.04,
    0.3,
    0.97,
  );
  const hasDamage = Number(skill.damageMul ?? 1) > 0;
  const hits = Math.max(1, safeWholeNumber(skill.hits, 1));
  const rawDamage = hasDamage
    ? Math.max(0, Math.floor(
      (Number(unit.atk || 0) + Number(bonus.atk || 0) + (skill.techDamage ? 2 : 0))
        * Number(skill.damageMul ?? 1)
        - (skill.techDamage ? Math.floor(effectiveDefense(enemy) / 2) : effectiveDefense(enemy))
        - tileDefense(previewBattle, enemy.x, enemy.y)
    ))
    : 0;
  const totalRawDamage = rawDamage * hits;
  const shieldAbsorb = Math.min(Number(enemy.shield?.amount || 0), totalRawDamage);
  const hpDamage = Math.max(0, totalRawDamage - shieldAbsorb);
  const expectedHpDamage = Math.max(0, Math.round(totalRawDamage * hitChance - shieldAbsorb));
  const statusDef = STATUS_DEFS[skill.statusId];
  const statusExpectedPct = statusDef ? Math.round(hitChance * Number(skill.statusChance || 0) * 100) : 0;
  const statusScore = statusExpectedScore(skill, hitChance);
  const modifierScore = skill.modifier
    ? Math.max(10, Math.round(Math.abs(Number(skill.modifier.add || 0)) * (['Accuracy', 'Evasion'].includes(skill.modifier.stat) ? 120 : 18)))
    : 0;
  const coverScore = coverPreview.damage * 2 + (coverPreview.destroyed ? 16 : 0);
  const areaCount = skill.radius
    ? battle.enemies.filter((row) => row.hp > 0 && distance(row, enemy) <= Number(skill.radius || 0)).length
    : 1;
  const lethal = hpDamage >= Number(enemy.hp || 0);
  const valueScore = expectedHpDamage + (statusScore + modifierScore) * areaCount + coverScore + (lethal ? 24 : 0);
  const canUse = Boolean(phaseReady && unitReady && hasAp && inRange);
  const effects = [];
  if (hasDamage) effects.push(`${hits > 1 ? `${hits}연타 · ` : ''}${expectedHpDamage} 기대 피해`);
  if (coverPreview.damage) effects.push(`엄폐 ${coverPreview.damage} 피해${coverPreview.destroyed ? ' · 파괴' : ''}`);
  if (skill.modifier) effects.push(`${skillModifierText(skill.modifier)} ${skill.modifier.duration}턴`);
  if (statusDef) effects.push(`${statusDef.name} 기대 ${statusExpectedPct}%${areaCount > 1 ? ` · 최대 ${areaCount}명` : ''}`);
  effects.push(`명중 ${Math.round(hitChance * 100)}%`);
  if (lethal) effects.push('마무리 가능');
  return {
    skillId: skill.id,
    skillName: skill.name,
    action: skill.action || 'skill',
    targetId: enemy.id,
    targetName: enemy.name,
    targetType: 'enemy',
    canUse,
    apCost: Number(skill.apCost || 0),
    distance: targetDistance,
    rangeText: `${skill.rangeMin}-${skill.rangeMax}`,
    hitChancePct: Math.round(hitChance * 100),
    hpDamage,
    expectedHpDamage,
    statusExpectedPct,
    statusName: statusDef?.name || '',
    supportValue: 0,
    lethal,
    valueScore,
    detail: effects.join(' · '),
    reason: !phaseReady
      ? '플레이어 턴 아님'
      : lockedByStatus
        ? statusActionBlockText(unit)
      : !unitReady
        ? '행동 가능한 학생 없음'
        : !hasAp
          ? `AP ${skill.apCost} 필요`
          : !inRange
            ? `거리 ${targetDistance} / 사거리 ${skill.rangeMin}-${skill.rangeMax}`
            : '사용 가능',
  };
}

function skillPreviewRows(unit, enemies, battle, bonus) {
  return skillsForUnit(unit).map((skill) => {
    if (skill.target === 'self') return skillPreviewForTarget(unit, null, skill, battle, bonus);
    const previews = enemies.map((enemy) => skillPreviewForTarget(unit, enemy, skill, battle, bonus));
    return previews.sort((a, b) => {
      if (a.canUse !== b.canUse) return a.canUse ? -1 : 1;
      if (a.lethal !== b.lethal) return a.lethal ? -1 : 1;
      return b.valueScore - a.valueScore || a.distance - b.distance;
    })[0] || skillPreviewForTarget(unit, null, skill, battle, bonus);
  }).sort((a, b) => {
    if (a.canUse !== b.canUse) return a.canUse ? -1 : 1;
    return b.valueScore - a.valueScore;
  });
}

function forecastEnemyPatternAction(enemy, actor, target, battle, moveText = '제자리') {
  const pattern = enemyPattern(enemy);
  if (!pattern || !enemyPatternReady(enemy, battle)) return null;
  const supportPattern = pattern.kind === 'bulwark' || pattern.kind === 'command';
  if (!supportPattern && (!target || distance(actor, target) > Number(pattern.range || actor.range || 1))) return null;
  const base = {
    enemyId: enemy.id,
    enemyName: enemy.name,
    rule: `ENEMY_PATTERN_${pattern.id}`,
    patternId: pattern.id,
    patternName: pattern.name,
    patternAction: pattern.action,
    patternCue: pattern.cue,
    isPattern: true,
    targetId: target?.id || '',
    targetName: target?.name || '적 진형',
    moveText,
    hitChancePct: 100,
    hpDamage: 0,
    expectedHpDamage: 0,
    lethal: false,
    priority: supportPattern ? 'normal' : 'high',
    affectedTargets: [],
  };
  if (pattern.kind === 'mark') {
    return {
      ...base,
      detail: `${target.name} 회피 -12% · 후속 사격 명중률 상승`,
      priority: 'normal',
    };
  }
  if (pattern.kind === 'bulwark') {
    const count = battle.enemies.filter((row) => row.hp > 0 && distance(actor, row) <= 2).length;
    return {
      ...base,
      targetId: '',
      targetName: '적 진형',
      detail: `주변 적 ${count}명에게 보호막 +${pattern.shield}`,
      hitChancePct: 0,
    };
  }
  if (pattern.kind === 'command') {
    const count = battle.enemies.filter((row) => row.hp > 0).length;
    return {
      ...base,
      targetId: '',
      targetName: '적 전체',
      detail: `생존 적 ${count}명 명중 +12% · 이동 +1`,
      hitChancePct: 0,
    };
  }
  const targets = pattern.kind === 'barrage'
    ? battle.units.filter((unit) => unit.hp > 0 && distance(unit, target) <= Number(pattern.radius || 0))
    : [target];
  const affectedTargets = targets.map((unit) => {
    const rawDamage = patternDamage(actor, unit, battle, pattern.damageMul);
    const shieldAbsorb = Math.min(Number(unit.shield?.amount || 0), rawDamage);
    const hpDamage = Math.max(0, rawDamage - shieldAbsorb);
    return {
      targetId: unit.id,
      targetName: unit.name,
      hpDamage,
      expectedHpDamage: hpDamage,
      lethal: hpDamage >= Number(unit.hp || 0),
    };
  });
  const totalDamage = affectedTargets.reduce((sum, row) => sum + row.hpDamage, 0);
  const lethal = affectedTargets.some((row) => row.lethal);
  const suffix = pattern.kind === 'suppress'
    ? ' · 혼란 2턴'
    : pattern.kind === 'barrage'
      ? ` · 반경 ${pattern.radius}, ${affectedTargets.length}명`
      : '';
  return {
    ...base,
    detail: `${target.name} 중심 HP ${totalDamage} 피해${suffix}`,
    hpDamage: totalDamage,
    expectedHpDamage: totalDamage,
    lethal,
    affectedTargets,
  };
}

function forecastEnemyAction(enemy, battle) {
  const alive = aliveUnits(battle);
  if (!alive.length || Number(enemy?.hp || 0) <= 0) return null;
  if (hasStatus(enemy, 'st_stun')) {
    return {
      enemyId: enemy.id,
      enemyName: enemy.name,
      rule: AI_RULES.wait,
      targetId: '',
      targetName: '없음',
      detail: '기절 상태라 다음 적 턴 행동하지 못합니다.',
      moveText: '대기',
      hitChancePct: 0,
      hpDamage: 0,
      expectedHpDamage: 0,
      lethal: false,
      priority: 'low',
    };
  }

  let actor = { ...enemy };
  let enemies = battle.enemies.map((row) => ({ ...row }));
  const units = battle.units.map((row) => ({ ...row }));
  let target = [...alive].sort((a, b) => distance(actor, a) - distance(actor, b))[0];
  const supportPlan = forecastEnemyPatternAction(enemy, actor, target, battle);
  if (supportPlan && ['bulwark', 'command'].includes(enemyPattern(enemy)?.kind)) return supportPlan;
  const lowHp = Number(actor.hp || 0) / Math.max(1, Number(actor.maxHp || actor.hp || 1)) <= AI_COVER_HP_RATIO;
  const cover = lowHp ? coverStep(actor, target, { ...battle, units, enemies }) : null;
  let usedCoverMove = false;
  let rule = AI_RULES.attackIfInRange;
  let moveText = '제자리';
  if (cover) {
    actor = { ...actor, x: cover.x, y: cover.y };
    enemies = enemies.map((row) => row.id === actor.id ? actor : row);
    usedCoverMove = true;
    rule = AI_RULES.takeCover;
    moveText = `엄폐 (${actor.x + 1},${actor.y + 1})`;
  }

  target = units.filter((unit) => unit.hp > 0).sort((a, b) => distance(actor, a) - distance(actor, b))[0];
  if (!target) return null;
  const activePattern = enemyPatternReady(actor, battle) ? enemyPattern(actor) : null;
  const range = Number(activePattern && !['bulwark', 'command'].includes(activePattern.kind)
    ? activePattern.range || actor.range || 1
    : actor.range || 1);
  let targetDistance = distance(actor, target);
  if (targetDistance > range) {
    if (usedCoverMove) {
      return {
        enemyId: enemy.id,
        enemyName: enemy.name,
        rule,
        targetId: target.id,
        targetName: target.name,
        detail: `${target.name}까지 거리 ${targetDistance}. 엄폐 이동 후 공격하지 못합니다.`,
        moveText,
        hitChancePct: 0,
        hpDamage: 0,
        expectedHpDamage: 0,
        lethal: false,
        priority: 'low',
      };
    }
    const start = { x: actor.x, y: actor.y };
    let movedSteps = 0;
    const moveBudget = effectiveMove(actor);
    for (let stepIndex = 0; stepIndex < moveBudget && targetDistance > range; stepIndex += 1) {
      const pos = stepToward(actor, target, { ...battle, units, enemies });
      const moved = pos.x !== actor.x || pos.y !== actor.y;
      if (!moved) break;
      actor = { ...actor, x: pos.x, y: pos.y };
      enemies = enemies.map((row) => row.id === actor.id ? actor : row);
      movedSteps += 1;
      targetDistance = distance(actor, target);
    }
    if (!movedSteps) {
      return {
        enemyId: enemy.id,
        enemyName: enemy.name,
        rule: AI_RULES.wait,
        targetId: target.id,
        targetName: target.name,
        detail: '접근 경로가 막혀 이동하지 못합니다.',
        moveText: '이동 불가',
        hitChancePct: 0,
        hpDamage: 0,
        expectedHpDamage: 0,
        lethal: false,
        priority: 'low',
      };
    }
    rule = targetDistance <= range ? AI_RULES.moveToAttack : AI_RULES.moveToward;
    moveText = `${movedSteps}칸 이동 (${start.x + 1},${start.y + 1}) → (${actor.x + 1},${actor.y + 1})`;
    if (targetDistance > range) {
      return {
        enemyId: enemy.id,
        enemyName: enemy.name,
        rule,
        targetId: target.id,
        targetName: target.name,
        detail: `${target.name}에게 접근하지만 아직 사거리 밖입니다. 거리 ${targetDistance}/${range}`,
        moveText,
        hitChancePct: 0,
        hpDamage: 0,
        expectedHpDamage: 0,
        lethal: false,
        priority: 'low',
      };
    }
  }

  const previewBattle = { ...battle, units, enemies };
  const patternPlan = forecastEnemyPatternAction(enemy, actor, target, previewBattle, moveText);
  if (patternPlan) return patternPlan;
  const preview = attackPreview(actor, target, previewBattle, 0, 0);
  const overwatchRows = units
    .filter((unit) => Number(unit.overwatch?.shots || 0) > 0
      && !isActionLockedByStatus(unit)
      && distance(unit, actor) <= Number(unit.overwatch?.range || unit.range || 1))
    .map((unit) => ({ unit, preview: attackPreview(unit, actor, previewBattle, 0, 0) }));
  const overwatchExpected = overwatchRows.reduce((sum, row) => sum + Number(row.preview.expectedHpDamage || 0), 0);
  const priority = preview.lethal || preview.expectedHpDamage >= Math.ceil(Number(target.hp || 1) * 0.45)
    ? 'high'
    : preview.expectedHpDamage > 0
      ? 'normal'
      : 'low';
  return {
    enemyId: enemy.id,
    enemyName: enemy.name,
    rule,
    targetId: target.id,
    targetName: target.name,
    targetHp: Number(target.hp || 0),
    distance: targetDistance,
    range,
    detail: `${target.name}에게 ${preview.rawDamage} 피해 시도 · 명중 ${preview.hitChancePct}%${preview.inCover ? ' · 대상 엄폐' : ''}${overwatchRows.length ? ` · 이동 중 오버워치 ${overwatchRows.length}회, 기대 ${overwatchExpected}` : ''}`,
    moveText,
    hitChancePct: preview.hitChancePct,
    hpDamage: preview.hpDamage,
    expectedHpDamage: preview.expectedHpDamage,
    shieldAbsorb: preview.shieldAbsorb,
    overwatchCount: overwatchRows.length,
    overwatchExpected,
    lethal: preview.lethal,
    priority,
  };
}

export function getBattleForecast(state) {
  const current = normalizeState(state);
  const battle = normalizeBattle(current.battle, current.selectedStudentIds);
  const units = aliveUnits(battle);
  const enemies = aliveEnemies(battle);
  const enemyPlans = enemies
    .map((enemy) => forecastEnemyAction(enemy, battle))
    .filter(Boolean);
  const statusRows = battleStatusRows(battle);
  const threatByUnit = new Map(units.map((unit) => [unit.id, {
    ...(() => {
      const statusDamage = statusTickPreview(unit);
      return {
        incomingExpected: statusDamage.hpDamage,
        maxHit: statusDamage.hpDamage,
        attackers: statusDamage.hpDamage > 0 ? ['상태 피해'] : [],
        statusExpectedDamage: statusDamage.hpDamage,
        statusRawDamage: statusDamage.rawDamage,
      };
    })(),
    unitId: unit.id,
    unitName: unit.name,
    hp: Number(unit.hp || 0),
    maxHp: Number(unit.maxHp || unit.hp || 0),
    lethal: false,
    inCover: tileDefense(battle, unit.x, unit.y) > 0,
  }]));

  enemyPlans.forEach((plan) => {
    const affectedTargets = plan.affectedTargets?.length
      ? plan.affectedTargets
      : [{
        targetId: plan.targetId,
        expectedHpDamage: plan.expectedHpDamage,
        hpDamage: plan.hpDamage,
        lethal: plan.lethal,
      }];
    affectedTargets.forEach((affected) => {
      const target = threatByUnit.get(affected.targetId);
      if (!target) return;
      target.incomingExpected += Number(affected.expectedHpDamage || 0);
      target.maxHit = Math.max(target.maxHit, Number(affected.hpDamage || 0));
      if (affected.hpDamage > 0) target.attackers.push(plan.enemyName);
      if (affected.lethal) target.lethal = true;
    });
  });

  const unitThreats = [...threatByUnit.values()].map((row) => {
    const hpRatioAfter = row.hp <= 0 ? 0 : Math.max(0, Math.round(((row.hp - row.incomingExpected) / Math.max(1, row.maxHp)) * 100));
    const lethalByStatus = Number(row.statusExpectedDamage || 0) >= row.hp;
    const lethal = row.lethal || lethalByStatus;
    const riskScore = Math.round(clamp(
      (row.incomingExpected / Math.max(1, row.hp)) * 100
        + (lethal ? 45 : 0)
        + (row.inCover ? -10 : 0),
      0,
      160,
    ));
    return {
      ...row,
      lethal,
      incomingExpected: Math.round(row.incomingExpected),
      hpRatioAfter,
      riskScore,
      riskLabel: lethal ? '격파 위험' : riskScore >= 70 ? '고위험' : riskScore >= 35 ? '주의' : '안정',
      attackersText: row.attackers.length ? row.attackers.join(', ') : '없음',
    };
  }).sort((a, b) => b.riskScore - a.riskScore);

  const selected = selectedUnit(battle);
  const bonus = weaponBonus(current);
  const selectedAttacks = enemies.map((enemy) => {
    const targetDistance = selected && enemy ? distance(selected, enemy) : 0;
    const inRange = selected && enemy && targetDistance <= Number(selected.range || 1);
    const preview = inRange ? attackPreview(selected, enemy, battle, bonus.acc / 100, bonus.atk) : attackPreview(null, null, battle);
    return {
      enemyId: enemy.id,
      enemyName: enemy.name,
      distance: targetDistance,
      inRange,
      hitChancePct: preview.hitChancePct,
      hpDamage: preview.hpDamage,
      expectedHpDamage: preview.expectedHpDamage,
      lethal: preview.lethal,
      coverText: tileDefense(battle, enemy.x, enemy.y) ? '엄폐 중' : '노출',
    };
  }).sort((a, b) => {
    if (a.lethal !== b.lethal) return a.lethal ? -1 : 1;
    if (a.inRange !== b.inRange) return a.inRange ? -1 : 1;
    return b.expectedHpDamage - a.expectedHpDamage;
  });
  const selectedCanAct = Boolean(battle.phase === 'player' && canActorTakePlayerAction(selected));
  const skillPreviews = skillPreviewRows(selected, enemies, battle, bonus);
  const actionRows = [
    selectedAttacks[0] ? {
      id: `attack-${selectedAttacks[0].enemyId}`,
      type: 'attack',
      label: '일반 공격',
      title: `${selected?.name || '선택 유닛'} → ${selectedAttacks[0].enemyName}`,
      targetId: selectedAttacks[0].enemyId,
      targetName: selectedAttacks[0].enemyName,
      enabled: Boolean(selectedCanAct && selectedAttacks[0].inRange),
      score: selectedAttacks[0].expectedHpDamage + (selectedAttacks[0].lethal ? 20 : 0),
      detail: selectedAttacks[0].inRange
        ? `피해 ${selectedAttacks[0].hpDamage} · 기대 ${selectedAttacks[0].expectedHpDamage} · 명중 ${selectedAttacks[0].hitChancePct}%${selectedAttacks[0].lethal ? ' · 마무리 가능' : ''}`
        : `거리 ${selectedAttacks[0].distance}. 기본 사거리 밖입니다.`,
      badge: selectedAttacks[0].lethal ? '킬각' : selectedAttacks[0].inRange ? '공격' : '대기',
    } : null,
    ...skillPreviews.map((skill) => ({
      id: `skill-${skill.skillId}-${skill.targetId || 'none'}`,
      type: 'skill',
      label: skill.skillName,
      title: skill.targetType === 'self'
        ? `${selected?.name || '선택 유닛'} 지원`
        : `${selected?.name || '선택 유닛'} → ${skill.targetName}`,
      skillId: skill.skillId,
      action: skill.action || 'skill',
      targetId: skill.targetId,
      targetType: skill.targetType,
      enabled: skill.canUse,
      score: skill.valueScore,
      detail: `${skill.detail} · AP ${skill.apCost} · ${skill.reason}`,
      badge: skill.lethal ? '스킬 킬각' : skill.canUse ? '스킬' : '불가',
    })),
  ].filter(Boolean).sort((a, b) => {
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    return b.score - a.score;
  });

  const topThreat = unitThreats[0] || null;
  const highThreatCount = unitThreats.filter((row) => row.riskScore >= 70).length;
  const incomingTotal = unitThreats.reduce((sum, row) => sum + row.incomingExpected, 0);
  const exposedUnits = unitThreats.filter((row) => !row.inCover && row.attackers.some((attacker) => attacker !== '상태 피해')).length;
  const allyStatusDamage = statusRows
    .filter((row) => row.side === 'ally' && Number(row.hpDamage || 0) > 0)
    .sort((a, b) => Number(b.hpDamage || 0) - Number(a.hpDamage || 0))[0] || null;
  const stunnedEnemyNames = statusRows
    .filter((row) => row.side === 'enemy' && row.statusId === 'st_stun')
    .map((row) => row.actorName);
  const recommendations = [];
  if (topThreat?.riskScore >= 70) recommendations.push(`${topThreat.unitName} 보호: 엄폐 이동, 방어 태세, 붕대 사용을 우선하세요.`);
  if (allyStatusDamage) recommendations.push(`${allyStatusDamage.actorName}: 상태 피해 ${allyStatusDamage.hpDamage} 예정. 보호막이나 응급 처치를 고려하세요.`);
  if (stunnedEnemyNames.length) recommendations.push(`${stunnedEnemyNames.slice(0, 2).join(', ')}: 이번 적 턴 행동 불가. 남은 적을 정리하세요.`);
  if (actionRows[0]?.enabled) recommendations.push(`최우선 행동: ${actionRows[0].label} - ${actionRows[0].title}.`);
  if (selectedAttacks[0]?.lethal) recommendations.push(`${selected?.name || '선택 유닛'}으로 ${selectedAttacks[0].enemyName} 마무리가 가능합니다.`);
  if (skillPreviews[0]?.canUse && skillPreviews[0].statusName) recommendations.push(`${skillPreviews[0].skillName}으로 ${skillPreviews[0].statusName} 기대값을 확보할 수 있습니다.`);
  if (enemyPlans.some((plan) => plan.rule === AI_RULES.takeCover)) recommendations.push('저체력 적이 엄폐를 잡으려 합니다. 추격보다 사거리 확보가 먼저입니다.');
  if (!recommendations.length && incomingTotal > 0) recommendations.push('즉시 격파 위험은 낮습니다. 사거리 안의 적부터 줄이면 됩니다.');
  if (!recommendations.length) recommendations.push('다음 적 턴 피해가 거의 없습니다. 자동 1턴을 사용해도 무난합니다.');

  const threatLevel = highThreatCount
    ? '위험'
    : incomingTotal >= 20 || exposedUnits >= 2
      ? '주의'
      : '안정';
  return {
    threatLevel,
    headline: `${threatLevel} · 예상 피해 ${incomingTotal} · 고위험 ${highThreatCount}명`,
    incomingTotal,
    highThreatCount,
    exposedUnits,
    selectedUnitName: selected?.name || '',
    bestAttack: selectedAttacks[0] || null,
    enemyPlans: enemyPlans.sort((a, b) => {
      const rank = { high: 0, normal: 1, low: 2 };
      return (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1) || b.expectedHpDamage - a.expectedHpDamage;
    }),
    statusRows,
    statusSummary: statusRows.length
      ? `${statusRows.length}개 효과 · 상태 피해 ${statusRows.reduce((sum, row) => sum + Number(row.hpDamage || 0), 0)}`
      : '상태 효과 없음',
    unitThreats,
    selectedAttacks,
    skillPreviews,
    actionRows: actionRows.slice(0, 6),
    bestAction: actionRows[0] || null,
    recommendations: recommendations.slice(0, 4),
  };
}
