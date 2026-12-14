import { normalizeTcgCharacters } from '../tcgCatalog.js';
import { ENGINE_VERSION, PLAYERS, PLAYER_LABELS, nowId, opponent } from './cards.js';
import { cloneZone, createDuelState, normalizeDuelState, serializeDuelState } from './state.js';
import { parseLpDamage, matchReportForState } from './matchReport.js';

function replayPriorityForEvent(event) {
  const type = String(event?.type || '');
  if (type === 'WIN' || type === 'LOSE') return 'decisive';
  if (type === 'DAMAGE_TAKEN' || type === 'ATTACK_DECLARE') {
    return parseLpDamage(event?.text) >= 1500 ? 'swing' : 'normal';
  }
  if (type === 'EFFECT_ACTIVATE') return 'chain';
  if (type === 'SUMMON' || type === 'SET') return 'tempo';
  return 'normal';
}

function replayEventLabel(event) {
  const actor = PLAYER_LABELS[event?.actor] || event?.actor || '시스템';
  return `T${event?.turn || 1} ${event?.phase || 'MAIN1'} · ${actor} · ${event?.text || event?.type || '이벤트'}`;
}

export function replayTimelineForState(state) {
  const safe = state && typeof state === 'object' ? state : {};
  const events = Array.isArray(safe.events) ? safe.events : [];
  const chronological = events.slice().reverse();
  const rowsByTurn = new Map();
  let playerDamage = 0;
  let enemyDamage = 0;
  let chainActivations = 0;

  chronological.forEach((event) => {
    const turn = Math.max(1, Number(event?.turn || 1));
    const actor = PLAYERS.includes(event?.actor) ? event.actor : '';
    const phase = event?.phase || 'MAIN1';
    const type = String(event?.type || 'UNKNOWN');
    if (!rowsByTurn.has(turn)) {
      rowsByTurn.set(turn, {
        turn,
        phases: new Set(),
        eventCount: 0,
        playerActions: 0,
        enemyActions: 0,
        playerDamage: 0,
        enemyDamage: 0,
        chainCount: 0,
        tempoEvents: 0,
        decisiveEvents: 0,
        highlights: [],
      });
    }
    const row = rowsByTurn.get(turn);
    row.phases.add(phase);
    row.eventCount += 1;
    if (actor === 'player') row.playerActions += 1;
    if (actor === 'enemy') row.enemyActions += 1;
    if (type === 'EFFECT_ACTIVATE') {
      row.chainCount += 1;
      chainActivations += 1;
    }
    if (type === 'SUMMON' || type === 'SET' || type === 'EFFECT_ACTIVATE') row.tempoEvents += 1;
    if (type === 'WIN' || type === 'LOSE') row.decisiveEvents += 1;

    const damage = parseLpDamage(event?.text);
    if (damage > 0) {
      if (type === 'DAMAGE_TAKEN' && actor) {
        const dealer = opponent(actor);
        if (dealer === 'player') {
          row.playerDamage += damage;
          playerDamage += damage;
        } else {
          row.enemyDamage += damage;
          enemyDamage += damage;
        }
      } else if (type === 'ATTACK_DECLARE' && actor) {
        if (actor === 'player') {
          row.playerDamage += damage;
          playerDamage += damage;
        } else {
          row.enemyDamage += damage;
          enemyDamage += damage;
        }
      }
    }

    const priority = replayPriorityForEvent(event);
    if (priority !== 'normal' || row.highlights.length < 2) {
      row.highlights.push({
        id: event?.id || `${turn}-${row.eventCount}`,
        type,
        actor,
        priority,
        label: replayEventLabel(event),
      });
    }
  });

  const turnRows = [...rowsByTurn.values()].map((row) => {
    const swing = row.playerDamage - row.enemyDamage;
    const phaseText = [...row.phases].join(' / ') || '-';
    const tempoDelta = row.playerActions - row.enemyActions + row.tempoEvents;
    return {
      ...row,
      phases: phaseText,
      swing,
      tempoDelta,
      swingLabel: swing === 0 ? '균형' : swing > 0 ? `내가 ${swing} 우세` : `AI가 ${Math.abs(swing)} 우세`,
      highlights: row.highlights.slice(-4).reverse(),
    };
  }).sort((a, b) => b.turn - a.turn);

  const currentChain = Array.isArray(safe.chain) ? safe.chain : [];
  const chainAuditRows = currentChain.map((link, index) => ({
    order: currentChain.length - index,
    owner: link.owner,
    ownerLabel: PLAYER_LABELS[link.owner] || link.owner || '알 수 없음',
    cardName: link.cardName || link.cardId || '효과',
    effect: link.meta?.effect || 'effect',
    negated: Boolean(link.negated),
    source: link.source?.zone ? `${link.source.zone}${Number.isFinite(link.source.slot) ? ` ${link.source.slot + 1}` : ''}` : 'unknown',
  }));
  const prompt = safe.prompt && typeof safe.prompt === 'object' ? safe.prompt : { kind: 'NONE' };
  const chainStatus = currentChain.length
    ? `${currentChain.length}개 체인 대기 · ${prompt.kind === 'RESPOND' ? `${PLAYER_LABELS[prompt.player] || prompt.player} 응답 대기` : '해결 대기'}`
    : prompt.kind !== 'NONE'
      ? `${prompt.kind} 프롬프트 처리 필요`
      : '체인 없음';
  const latestTurn = turnRows[0] || null;
  const totalSwing = playerDamage - enemyDamage;
  const headline = latestTurn
    ? `T${latestTurn.turn}까지 ${events.length}건 · ${totalSwing >= 0 ? '내 우세' : 'AI 우세'} ${Math.abs(totalSwing)} LP`
    : '아직 리플레이 이벤트가 없습니다.';
  const exportText = turnRows
    .slice()
    .reverse()
    .map((row) => `T${row.turn} ${row.phases} | ${row.swingLabel} | 이벤트 ${row.eventCount} | ${row.highlights.map((item) => item.label).join(' / ')}`)
    .join('\n');
  const recommendations = [
    currentChain.length ? '체인 해결 전에는 새 행동보다 응답/해결 순서를 먼저 확인하세요.' : '',
    totalSwing < -2000 ? '누적 피해가 크게 밀립니다. 다음 MAIN 페이즈에서 수비 카드와 제거 효과를 우선하세요.' : '',
    totalSwing > 2000 && !safe.winner ? 'LP 우세가 큽니다. 배틀 페이즈에서 마무리 공격 가능 여부를 확인하세요.' : '',
    chainActivations >= 3 ? '효과 발동이 많았습니다. 리플레이에서 어느 효과가 템포를 만든 건지 확인해 덱 비율을 조정하세요.' : '',
  ].filter(Boolean);
  if (!recommendations.length) recommendations.push('타임라인은 안정적입니다. 최근 턴의 공격/효과 순서만 점검하면 됩니다.');

  return {
    headline,
    eventCount: events.length,
    turnCount: turnRows.length,
    totalSwing,
    playerDamage,
    enemyDamage,
    chainActivations,
    chainStatus,
    chainAuditRows,
    turnRows,
    exportText,
    recommendations,
  };
}

function replayCardSnapshot(card) {
  if (!card) return null;
  return {
    id: card.id || '',
    instanceId: card.instanceId || '',
    name: card.name || card.id || '카드',
    role: card.role || '',
    tags: Array.isArray(card.tags) ? card.tags.slice(0, 8) : [],
    owner: card.owner || '',
    face: card.face || 'up',
    position: card.position || '',
    attack: Number(card.attack || card.atk || 0),
    health: Number(card.health || 0),
    currentHealth: Number(card.currentHealth ?? card.health ?? 0),
    dataCounters: Number(card.dataCounters || 0),
    shield: Boolean(card.shield),
    hasAttacked: Boolean(card.hasAttacked),
  };
}

function replayPlayerSnapshot(playerState = {}) {
  return {
    lp: Number(playerState.lp || 0),
    deckCount: Array.isArray(playerState.deck) ? playerState.deck.length : 0,
    hand: (Array.isArray(playerState.hand) ? playerState.hand : []).map(replayCardSnapshot),
    graveCount: Array.isArray(playerState.grave) ? playerState.grave.length : 0,
    banishedCount: Array.isArray(playerState.banished) ? playerState.banished.length : 0,
    monster: (Array.isArray(playerState.monster) ? playerState.monster : cloneZone()).map(replayCardSnapshot),
    spellTrap: (Array.isArray(playerState.spellTrap) ? playerState.spellTrap : cloneZone()).map(replayCardSnapshot),
    field: replayCardSnapshot(playerState.field),
  };
}

function replayEventSnapshot(event, index) {
  return {
    id: event?.id || `event-${index + 1}`,
    at: event?.at || '',
    turn: Math.max(1, Number(event?.turn || 1)),
    phase: event?.phase || 'MAIN1',
    type: event?.type || 'UNKNOWN',
    actor: PLAYERS.includes(event?.actor) ? event.actor : '',
    text: event?.text || '',
    priority: replayPriorityForEvent(event),
    payload: event?.payload && typeof event.payload === 'object' ? event.payload : {},
  };
}

function replayAuditRows({ current, payload, report, timeline, jsonText }) {
  const events = Array.isArray(current.events) ? current.events : [];
  const chain = Array.isArray(current.chain) ? current.chain : [];
  const prompt = current.prompt && typeof current.prompt === 'object' ? current.prompt : { kind: 'NONE' };
  const versionOk = String(current.version || '') === ENGINE_VERSION;
  const missingEventFields = events.filter((event) => !event?.id || !event?.type || !event?.text).length;
  const payloadReady = Boolean(payload?.match?.matchId && Array.isArray(payload?.events));
  const sizeKb = Math.max(1, Math.ceil(String(jsonText || '').length / 1024));

  return [
    {
      id: 'payload',
      label: '패키지',
      status: payloadReady ? 'OK' : '확인 필요',
      detail: payloadReady ? `matchId ${payload.match.matchId} 기준으로 리플레이 패키지를 구성했습니다.` : 'matchId 또는 이벤트 배열이 비어 있습니다.',
      tone: payloadReady ? 'green' : 'gold',
    },
    {
      id: 'events',
      label: '이벤트',
      status: missingEventFields ? '확인 필요' : 'OK',
      detail: `${events.length}건 중 필수 필드 누락 ${missingEventFields}건입니다.`,
      tone: missingEventFields ? 'gold' : 'green',
    },
    {
      id: 'timeline',
      label: '타임라인',
      status: timeline.turnRows.length ? 'OK' : '대기',
      detail: `턴 ${timeline.turnCount}개, 효과 발동 ${timeline.chainActivations}회, LP 스윙 ${timeline.totalSwing}입니다.`,
      tone: timeline.turnRows.length ? 'green' : 'gold',
    },
    {
      id: 'chain',
      label: '체인',
      status: chain.length ? '대기 중' : 'OK',
      detail: chain.length ? `${chain.length}개 체인이 아직 해결되지 않았습니다. ${timeline.chainStatus}` : '대기 중인 체인이 없습니다.',
      tone: chain.length ? 'gold' : 'green',
    },
    {
      id: 'prompt',
      label: '프롬프트',
      status: prompt.kind === 'NONE' ? 'OK' : '대기 중',
      detail: prompt.kind === 'NONE' ? '선택/응답 프롬프트가 없습니다.' : `${prompt.kind} 프롬프트가 남아 있습니다.`,
      tone: prompt.kind === 'NONE' ? 'green' : 'gold',
    },
    {
      id: 'report',
      label: '리포트',
      status: report.eventCount === events.length ? 'OK' : '확인 필요',
      detail: `리포트 이벤트 ${report.eventCount}건 / 원본 이벤트 ${events.length}건입니다.`,
      tone: report.eventCount === events.length ? 'green' : 'gold',
    },
    {
      id: 'version',
      label: '엔진',
      status: versionOk ? 'OK' : '버전 차이',
      detail: `${current.version || 'unknown'} / 현재 ${ENGINE_VERSION}`,
      tone: versionOk ? 'green' : 'gold',
    },
    {
      id: 'size',
      label: '크기',
      status: sizeKb <= 512 ? 'OK' : '큼',
      detail: `약 ${sizeKb.toLocaleString('ko-KR')}KB JSON입니다.`,
      tone: sizeKb <= 512 ? 'green' : 'gold',
    },
  ];
}

export function replayExportForState(state) {
  const current = normalizeDuelState(state) || createDuelState();
  const report = matchReportForState(current);
  const timeline = replayTimelineForState(current);
  const chronologicalEvents = (Array.isArray(current.events) ? current.events : [])
    .slice()
    .reverse()
    .map(replayEventSnapshot);
  const matchId = current.matchId || nowId('match');
  const safeMatchId = String(matchId).replace(/[^a-zA-Z0-9_-]/g, '-');
  const payload = {
    format: 'dual-academy-replay-v1',
    gameSlug: 'dual-academy-tcg',
    engineVersion: current.version || ENGINE_VERSION,
    exportedAt: new Date().toISOString(),
    match: {
      matchId,
      startedAt: current.startedAt || '',
      turn: Number(current.turn || 1),
      phase: current.phase || 'MAIN1',
      turnPlayer: current.turnPlayer || 'player',
      winner: current.winner || '',
      winnerLabel: report.winnerLabel,
      headline: report.headline,
    },
    players: {
      player: replayPlayerSnapshot(current.players?.player),
      enemy: replayPlayerSnapshot(current.players?.enemy),
    },
    characters: normalizeTcgCharacters(current.characters),
    report: {
      headline: report.headline,
      eventCount: report.eventCount,
      lpDiff: report.lpDiff,
      typeRows: report.typeRows,
      highlights: report.highlights,
      recommendations: report.recommendations,
      players: report.players,
    },
    timeline: {
      headline: timeline.headline,
      eventCount: timeline.eventCount,
      turnCount: timeline.turnCount,
      totalSwing: timeline.totalSwing,
      playerDamage: timeline.playerDamage,
      enemyDamage: timeline.enemyDamage,
      chainActivations: timeline.chainActivations,
      chainStatus: timeline.chainStatus,
      chainAuditRows: timeline.chainAuditRows,
      turnRows: timeline.turnRows,
      recommendations: timeline.recommendations,
    },
    prompt: current.prompt,
    chain: Array.isArray(current.chain) ? current.chain : [],
    events: chronologicalEvents,
    serializedState: serializeDuelState(current),
  };
  const jsonText = JSON.stringify(payload, null, 2);
  const auditRows = replayAuditRows({ current, payload, report, timeline, jsonText });
  const blockingRows = auditRows.filter((row) => row.status !== 'OK' && row.id !== 'chain' && row.id !== 'prompt');
  const pendingRows = auditRows.filter((row) => row.status !== 'OK');
  const byteSize = jsonText.length;
  const sizeKb = Math.max(1, Math.ceil(byteSize / 1024));

  return {
    format: payload.format,
    fileName: `dual-academy-replay-${safeMatchId}.json`,
    payload,
    jsonText,
    previewText: jsonText.length > 4200 ? `${jsonText.slice(0, 4200)}\n...` : jsonText,
    byteSize,
    sizeLabel: `${sizeKb.toLocaleString('ko-KR')}KB`,
    eventCount: chronologicalEvents.length,
    turnCount: timeline.turnCount,
    auditRows,
    statusLabel: pendingRows.length ? `${pendingRows.length}건 확인` : '내보내기 가능',
    ready: blockingRows.length === 0,
  };
}
