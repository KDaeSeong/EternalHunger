import {
  DEFAULT_RULES,
  normalizeRules,
  TYPE_LABELS,
  TRIGGER_LABELS,
  CLANS,
  CARD_MAP,
} from './cards.js';

function idFor(clanKey, suffix) {
  return `${clanKey.slice(0, 3).toUpperCase()}_${suffix}`;
}

function presetFor(clan) {
  return {
    id: `preset_${clan.key}`,
    name: `${clan.label} P-G sample deck`,
    clan: clan.label,
    description: `${clan.lead}/${clan.support} 중심의 P-G 샘플 덱입니다. 50장 메인 덱, 16장 이하 G존, 트리거 16장 규칙을 기준으로 구성했습니다.`,
    main: [
      { cardId: idFor(clan.key, 'ST_001'), count: 1 },
      { cardId: idFor(clan.key, 'TR_CRITICAL'), count: 4 },
      { cardId: idFor(clan.key, 'TR_DRAW'), count: 4 },
      { cardId: idFor(clan.key, 'TR_STAND'), count: 4 },
      { cardId: idFor(clan.key, 'TR_HEAL'), count: 4 },
      { cardId: idFor(clan.key, 'PG_001'), count: 4 },
      { cardId: idFor(clan.key, 'G1_001'), count: 4 },
      { cardId: idFor(clan.key, 'G1_002'), count: 4 },
      { cardId: idFor(clan.key, 'G1_003'), count: 4 },
      { cardId: idFor(clan.key, 'G2_001'), count: 4 },
      { cardId: idFor(clan.key, 'G2_002'), count: 4 },
      { cardId: idFor(clan.key, 'G2_003'), count: 1 },
      { cardId: idFor(clan.key, 'G3_001'), count: 4 },
      { cardId: idFor(clan.key, 'G3_002'), count: 4 },
    ],
    gzone: [
      { cardId: idFor(clan.key, 'GU_001'), count: 4 },
      { cardId: idFor(clan.key, 'GU_002'), count: 4 },
      { cardId: idFor(clan.key, 'GG_001'), count: 2 },
      { cardId: idFor(clan.key, 'GG_002'), count: 2 },
    ],
  };
}

export const PRESET_DECKS = CLANS.map(presetFor);

export function expandEntries(entries) {
  const out = [];
  (Array.isArray(entries) ? entries : []).forEach((entry) => {
    const count = Math.max(0, Number(entry.count || 0));
    for (let index = 0; index < count; index += 1) out.push(entry.cardId);
  });
  return out;
}

export function getCard(cardId) {
  return CARD_MAP.get(cardId) || null;
}

export function cardName(cardId) {
  return getCard(cardId)?.name || cardId;
}

export function getPreset(presetId) {
  return PRESET_DECKS.find((preset) => preset.id === presetId) || PRESET_DECKS[0];
}

export function countEntries(entries) {
  return (Array.isArray(entries) ? entries : []).reduce((sum, entry) => sum + Number(entry.count || 0), 0);
}

export function validateDeck(deck, rules = DEFAULT_RULES) {
  const activeRules = normalizeRules(rules);
  const errors = [];
  const warnings = [];
  const mainIds = expandEntries(deck?.main);
  const gIds = expandEntries(deck?.gzone);
  const mainCards = mainIds.map(getCard).filter(Boolean);
  const gCards = gIds.map(getCard).filter(Boolean);
  const allEntries = [...(deck?.main || []), ...(deck?.gzone || [])];

  if (mainIds.length !== activeRules.mainSize) errors.push(`메인 덱은 ${activeRules.mainSize}장이어야 합니다. 현재 ${mainIds.length}장입니다.`);
  if (gIds.length > activeRules.gZoneMax) errors.push(`G존은 최대 ${activeRules.gZoneMax}장입니다. 현재 ${gIds.length}장입니다.`);

  allEntries.forEach((entry) => {
    const card = getCard(entry.cardId);
    if (!card) errors.push(`존재하지 않는 카드: ${entry.cardId}`);
    if (Number(entry.count || 0) > activeRules.maxCopies) errors.push(`${card?.name || entry.cardId}는 ${activeRules.maxCopies}장까지만 넣을 수 있습니다.`);
    if (Number(entry.count || 0) < 0) errors.push(`${card?.name || entry.cardId}의 매수가 음수입니다.`);
  });

  const triggers = mainCards.filter((card) => card.type === 'trigger');
  const heals = triggers.filter((card) => card.trigger === 'heal');
  const starters = mainCards.filter((card) => card.type === 'starter');
  const sentinels = mainCards.filter((card) => card.type === 'sentinel');
  const grade3 = mainCards.filter((card) => card.type === 'normal' && Number(card.grade || 0) === 3);
  const clans = new Set([...mainCards, ...gCards].map((card) => card.clan));

  if (triggers.length !== activeRules.triggerSize) errors.push(`트리거는 ${activeRules.triggerSize}장이어야 합니다. 현재 ${triggers.length}장입니다.`);
  if (heals.length > activeRules.maxCopies) errors.push(`힐 트리거는 최대 ${activeRules.maxCopies}장입니다. 현재 ${heals.length}장입니다.`);
  if (starters.length !== activeRules.starterSize) errors.push(`스타터는 ${activeRules.starterSize}장이어야 합니다. 현재 ${starters.length}장입니다.`);
  if (sentinels.length > activeRules.maxCopies) errors.push(`센티넬은 최대 ${activeRules.maxCopies}장입니다. 현재 ${sentinels.length}장입니다.`);
  if (!activeRules.allowMixedClan && clans.size > 1) errors.push(`클랜이 섞여 있습니다: ${[...clans].join(', ')}`);
  if (grade3.length !== activeRules.recommendedGrade3) warnings.push(`권장 G3 매수는 ${activeRules.recommendedGrade3}장입니다. 현재 ${grade3.length}장입니다.`);

  gCards.forEach((card) => {
    if (card.type !== 'g-unit' && card.type !== 'g-guardian') errors.push(`G존에는 G 유닛/G 가디언만 들어갈 수 있습니다: ${card.name}`);
  });
  const guardians = gCards.filter((card) => card.type === 'g-guardian').length;
  if (gIds.length > 0 && guardians < activeRules.minGGuardians) warnings.push(`G 가디언은 최소 ${activeRules.minGGuardians}장 이상을 권장합니다. 현재 ${guardians}장입니다.`);

  return { errors, warnings };
}

export function summarizeDeck(deck) {
  const mainCards = expandEntries(deck?.main).map(getCard).filter(Boolean);
  const gCards = expandEntries(deck?.gzone).map(getCard).filter(Boolean);
  const gradeCounts = [0, 1, 2, 3, 4].map((grade) => ({
    grade,
    count: [...mainCards, ...gCards].filter((card) => Number(card.grade || 0) === grade).length,
  }));
  const shield = mainCards.reduce((sum, card) => sum + Number(card.shield || 0), 0);
  const power = mainCards.reduce((sum, card) => sum + Number(card.power || 0), 0);
  return {
    mainCount: mainCards.length,
    gCount: gCards.length,
    triggerCount: mainCards.filter((card) => card.type === 'trigger').length,
    grade3Count: mainCards.filter((card) => card.type === 'normal' && Number(card.grade || 0) === 3).length,
    clan: deck?.clan || mainCards[0]?.clan || '',
    gradeCounts,
    averagePower: mainCards.length ? Math.round(power / mainCards.length) : 0,
    totalShield: shield,
  };
}

export function shuffle(values, seed = Date.now()) {
  const next = [...values];
  let r = Number(seed || 1) >>> 0;
  const rand = () => {
    r = (r * 1664525 + 1013904223) % 4294967296;
    return r / 4294967296;
  };
  for (let index = next.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rand() * (index + 1));
    [next[index], next[swap]] = [next[swap], next[index]];
  }
  return next;
}

export function drawOpeningHand(deck, seed = Date.now(), size = 5) {
  return shuffle(expandEntries(deck?.main), seed).slice(0, size);
}

function roundOne(value) {
  return Math.round(Number(value || 0) * 10) / 10;
}

function percent(hits, total) {
  return total ? roundOne((hits / total) * 100) : 0;
}

export function deckCompositionRows(deck) {
  const rows = new Map();
  const zones = [
    { key: 'main', label: '메인', entries: deck?.main || [] },
    { key: 'gzone', label: 'G존', entries: deck?.gzone || [] },
  ];

  zones.forEach((zone) => {
    zone.entries.forEach((entry) => {
      const card = getCard(entry.cardId);
      const count = Math.max(0, Number(entry.count || 0));
      if (!card || count <= 0) return;
      const grade = Number(card.grade || 0);
      const trigger = card.trigger || '';
      const key = `${zone.key}:${grade}:${card.type}:${trigger}`;
      const current = rows.get(key) || {
        key,
        zone: zone.key,
        zoneLabel: zone.label,
        grade,
        type: card.type,
        trigger,
        count: 0,
        powerTotal: 0,
        shieldTotal: 0,
      };
      current.count += count;
      current.powerTotal += Number(card.power || 0) * count;
      current.shieldTotal += Number(card.shield || 0) * count;
      rows.set(key, current);
    });
  });

  return [...rows.values()]
    .map((row) => ({
      ...row,
      label: `${row.zoneLabel} G${row.grade} ${TYPE_LABELS[row.type] || row.type}${row.trigger ? `(${TRIGGER_LABELS[row.trigger] || row.trigger})` : ''}`,
      averagePower: row.count ? Math.round(row.powerTotal / row.count) : 0,
    }))
    .sort((a, b) => {
      if (a.zone !== b.zone) return a.zone === 'main' ? -1 : 1;
      if (a.grade !== b.grade) return a.grade - b.grade;
      return a.label.localeCompare(b.label, 'ko-KR');
    });
}

export function openingHandStats(deck, seed = Date.now(), samples = 160, handSize = 5) {
  const ids = expandEntries(deck?.main);
  const sampleTotal = Math.max(1, Number(samples || 1));
  const totals = {
    grade1: 0,
    grade2: 0,
    grade3: 0,
    rideLine: 0,
    sentinel: 0,
    triggers: 0,
    shield: 0,
    power: 0,
  };

  for (let index = 0; index < sampleTotal; index += 1) {
    const hand = shuffle(ids, (Number(seed || 1) + index * 2654435761) >>> 0).slice(0, handSize);
    const cards = hand.map(getCard).filter(Boolean);
    const hasGrade1 = cards.some((card) => Number(card.grade || 0) === 1);
    const hasGrade2 = cards.some((card) => Number(card.grade || 0) === 2);
    const hasGrade3 = cards.some((card) => Number(card.grade || 0) === 3);
    if (hasGrade1) totals.grade1 += 1;
    if (hasGrade2) totals.grade2 += 1;
    if (hasGrade3) totals.grade3 += 1;
    if (hasGrade1 && hasGrade2 && hasGrade3) totals.rideLine += 1;
    if (cards.some((card) => card.type === 'sentinel')) totals.sentinel += 1;
    totals.triggers += cards.filter((card) => card.type === 'trigger').length;
    totals.shield += cards.reduce((sum, card) => sum + Number(card.shield || 0), 0);
    totals.power += cards.reduce((sum, card) => sum + Number(card.power || 0), 0);
  }

  return {
    samples: sampleTotal,
    handSize,
    grade1Rate: percent(totals.grade1, sampleTotal),
    grade2Rate: percent(totals.grade2, sampleTotal),
    grade3Rate: percent(totals.grade3, sampleTotal),
    rideLineRate: percent(totals.rideLine, sampleTotal),
    sentinelRate: percent(totals.sentinel, sampleTotal),
    triggerAverage: roundOne(totals.triggers / sampleTotal),
    shieldAverage: Math.round(totals.shield / sampleTotal),
    powerAverage: Math.round(totals.power / sampleTotal),
  };
}

export function deckConsistencyReport(deck, seed = Date.now(), rules = DEFAULT_RULES) {
  const validation = validateDeck(deck, rules);
  const summary = summarizeDeck(deck);
  const composition = deckCompositionRows(deck);
  const opening = openingHandStats(deck, seed);
  const recommendations = [];

  if (validation.errors.length) recommendations.push('필수 규칙 오류가 있습니다. 메인 덱/G존/트리거 매수부터 맞춰 주세요.');
  if (opening.grade1Rate < 75) recommendations.push('오프닝 G1 확보율이 낮습니다. G1 라인을 늘리면 라이드 사고가 줄어듭니다.');
  if (opening.grade2Rate < 70) recommendations.push('오프닝 G2 확보율이 낮습니다. 초중반 필드 전개가 끊길 수 있습니다.');
  if (opening.grade3Rate < 55) recommendations.push('G3 접근률이 낮습니다. 스트라이드 전환이 늦어질 수 있습니다.');
  if (opening.rideLineRate < 25) recommendations.push('G1/G2/G3 동시 확보율이 낮습니다. 멀리건 기준을 보수적으로 잡는 편이 좋습니다.');
  if (opening.sentinelRate < 30) recommendations.push('센티넬 접근률이 낮습니다. 방어 안정성이 떨어질 수 있습니다.');
  if (summary.totalShield < 220000) recommendations.push('총 실드가 낮은 편입니다. 방어용 G1/G2 또는 트리거 비중을 점검해 주세요.');
  if (!recommendations.length) recommendations.push('오프닝과 방어 수치가 안정권입니다. 현재 프리셋으로 바로 테스트해도 됩니다.');

  return {
    validation,
    summary,
    composition,
    opening,
    recommendations,
  };
}

export function scoreDeck(deck, rules = DEFAULT_RULES) {
  const validation = validateDeck(deck, rules);
  const summary = summarizeDeck(deck);
  return Math.max(0, Math.round(
    1000
    + summary.mainCount * 8
    + summary.gCount * 12
    + summary.triggerCount * 20
    + summary.grade3Count * 16
    - validation.errors.length * 220
    - validation.warnings.length * 55
  ));
}
