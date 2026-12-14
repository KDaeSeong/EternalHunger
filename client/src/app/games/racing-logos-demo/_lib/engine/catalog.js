export const GAME_SLUG = 'racing-logos-demo';
export const QUICK_SAVE_SLOT = 'racing-logos-main';
export const SAVE_VERSION = 'racing-logos-v2';

export const PLACEHOLDER_LOGO_BASE = '/games/racing-logos-demo/logos/_placeholder';

export const CORE_TRACKS = [
  { id: 'trk_tokyo', region: 'japan', surface: 'turf', direction: 'left', distanceM: 2400, logoKey: 'tokyo_racecourse' },
  { id: 'trk_ascot', region: 'europe', surface: 'turf', direction: 'right', distanceM: 2400, logoKey: 'ascot_racecourse' },
  { id: 'trk_churchill', region: 'usa', surface: 'dirt', direction: 'left', distanceM: 2000, logoKey: 'churchill_downs' },
];

export const CORE_EVENTS = [
  { id: 'evt_tokyo_cup', trackId: 'trk_tokyo', region: 'japan', surface: 'turf', direction: 'left', distanceM: 2400 },
  { id: 'evt_ascot_mile', trackId: 'trk_ascot', region: 'europe', surface: 'turf', direction: 'right', distanceM: 1600 },
  { id: 'evt_derby_trial', trackId: 'trk_churchill', region: 'usa', surface: 'dirt', direction: 'left', distanceM: 2000 },
];

export const SEASON_CALENDAR_TEMPLATE = [
  { id: 'spring-derby-trial', week: '3월 2주', tier: 'G3', eventId: 'evt_derby_trial', theme: '더트 개막 예선', purse: 720 },
  { id: 'early-summer-tokyo-cup', week: '5월 4주', tier: 'G2', eventId: 'evt_tokyo_cup', theme: '중거리 클래식', purse: 960 },
  { id: 'summer-ascot-mile', week: '7월 3주', tier: 'G1', eventId: 'evt_ascot_mile', theme: '유럽 마일 챔피언십', purse: 1180 },
  { id: 'autumn-tokyo-repeat', week: '10월 1주', tier: 'G1', eventId: 'evt_tokyo_cup', theme: '가을 왕좌전', purse: 1320 },
];

export const EMPTY_LOCAL_PACK = {
  trackNames: {},
  eventNames: {},
  trackLogoKeyOverrides: {},
};

export const REGION_LABELS = {
  japan: 'JP',
  europe: 'EU',
  usa: 'US',
};

export const REGION_NAMES = {
  japan: '일본',
  europe: '유럽',
  usa: '미국',
};

export const SURFACE_NAMES = {
  turf: '잔디',
  dirt: '더트',
};

export const DIRECTION_NAMES = {
  left: '좌회전',
  right: '우회전',
};

export const RACE_ENTRIES = [
  { id: 'aurora', name: 'Aurora Line', surface: 'turf', region: 'japan', stamina: 82, pace: 72 },
  { id: 'bluegate', name: 'Bluegate Run', surface: 'dirt', region: 'usa', stamina: 76, pace: 84 },
  { id: 'crown', name: 'Crown Step', surface: 'turf', region: 'europe', stamina: 88, pace: 68 },
  { id: 'meteor', name: 'Meteor Rail', surface: 'dirt', region: 'japan', stamina: 70, pace: 90 },
  { id: 'silver', name: 'Silver Court', surface: 'turf', region: 'usa', stamina: 80, pace: 77 },
];

export const RACE_PHASES = Object.freeze([
  Object.freeze({ id: 'break', label: '출발', icon: 'race-grid' }),
  Object.freeze({ id: 'positioning', label: '초반 자리싸움', icon: 'race-pace' }),
  Object.freeze({ id: 'backstretch', label: '맞은편 직선', icon: 'race-pace' }),
  Object.freeze({ id: 'third-corner', label: '3코너', icon: 'race-overtake' }),
  Object.freeze({ id: 'final-corner', label: '최종 코너', icon: 'race-final-spurt' }),
  Object.freeze({ id: 'home-stretch', label: '결승 직선', icon: 'race-finish' }),
]);

export const RACE_STRATEGIES = Object.freeze({
  front: Object.freeze({ id: 'front', label: '선행', icon: 'race-strategy-front', staminaCost: 3 }),
  pace: Object.freeze({ id: 'pace', label: '선입', icon: 'race-strategy-pace', staminaCost: 0 }),
  closer: Object.freeze({ id: 'closer', label: '추입', icon: 'race-strategy-closer', staminaCost: -1 }),
});
