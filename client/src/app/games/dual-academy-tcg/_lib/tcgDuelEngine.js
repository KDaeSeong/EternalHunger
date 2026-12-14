import { normalizeTcgCharacters } from './tcgCatalog.js';
import { turnAdvisorForState } from './engine/turnAdvisor.js';

export {
  QUICK_SAVE_SLOT, ENGINE_VERSION, PHASES, PLAYERS, PLAYER_LABELS, cardEffectCoverageReport,
} from './engine/cards.js';
export {
  buildEnemyDeck, createDuelState, normalizeDuelState, serializeDuelState, drawCards,
} from './engine/state.js';
export { matchReportForState } from './engine/matchReport.js';
export { replayTimelineForState, replayExportForState } from './engine/replay.js';
export { turnAdvisorForState } from './engine/turnAdvisor.js';
export { normalSummon, setSpellTrap, advancePhase } from './engine/field.js';
export {
  activateFromHand, activateSetCard, activateCounterTrap, passResponse, confirmTrigger, chooseFromDeck,
  activateHinaIgnition, activateYuukaQuick, chooseTarget, resolveChain, targetOptions,
} from './engine/effects.js';
export {
  mikaNegateCostOptions, mikaQuickReadiness, activateMikaQuick, chooseMikaNegateCost,
} from './engine/responses.js';
export { changeMonsterPosition, declareAttack, activateFieldIgnition } from './engine/battle.js';
export { autoPlayEnemy, autoPlayPlayer, autoPlayFor } from './engine/autoPlay.js';

export function summarizeDuel(state) {
  const advisor = turnAdvisorForState(state, 'player');
  return {
    turn: state.turn,
    phase: state.phase,
    turnPlayer: state.turnPlayer,
    winner: state.winner || 'playing',
    playerLp: state.players.player.lp,
    enemyLp: state.players.enemy.lp,
    playerDeck: state.players.player.deck.length,
    enemyDeck: state.players.enemy.deck.length,
    playerHand: state.players.player.hand.length,
    enemyHand: state.players.enemy.hand.length,
    chain: state.chain.length,
    playerCharacter: normalizeTcgCharacters(state.characters).player,
    enemyCharacter: normalizeTcgCharacters(state.characters).enemy,
    turnAdvisor: {
      riskLabel: advisor.riskLabel,
      recommendedAction: advisor.recommendedAction,
      readinessPct: advisor.readinessPct,
      boardDelta: advisor.boardDelta,
      lethalDamage: advisor.lethal?.damage || 0,
    },
  };
}
