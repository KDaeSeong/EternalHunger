import { PLACEHOLDER_LOGO_BASE, EMPTY_LOCAL_PACK } from './catalog.js';

export function sampleLocalPackText() {
  return JSON.stringify({
    trackNames: {
      trk_tokyo: 'Tokyo Racecourse',
      trk_ascot: 'Ascot Racecourse',
      trk_churchill: 'Churchill Downs',
    },
    eventNames: {
      evt_tokyo_cup: 'Tokyo Cup',
      evt_ascot_mile: 'Ascot Mile',
      evt_derby_trial: 'Derby Trial',
    },
    trackLogoKeyOverrides: {
      trk_tokyo: 'tokyo_racecourse',
      trk_ascot: 'ascot_racecourse',
      trk_churchill: 'churchill_downs',
    },
  }, null, 2);
}

export function parseLocalPackText(text) {
  if (!String(text || '').trim()) return { ok: true, value: { ...EMPTY_LOCAL_PACK } };
  try {
    return { ok: true, value: sanitizeLocalPack(JSON.parse(text)) };
  } catch (err) {
    return { ok: false, error: err?.message || 'JSON 파싱에 실패했습니다.' };
  }
}

export function getPlaceholderLogoUrl(fallbackKey = 'generic') {
  const key = normalizeKey(fallbackKey) || 'generic';
  return `${PLACEHOLDER_LOGO_BASE}/${key}.svg`;
}

export function getLocalLogoCandidates(logoKey) {
  const key = normalizeKey(logoKey);
  if (!key) return [];
  return [
    `/local_pack/logos/${key}.png`,
    `/local_pack/logos/${key}.webp`,
    `/local_pack/logos/${key}.svg`,
  ];
}

export function normalizeKey(input) {
  return String(input || '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .toLowerCase();
}

export function sanitizeLocalPack(value) {
  if (!value || typeof value !== 'object') return { ...EMPTY_LOCAL_PACK };
  return {
    trackNames: sanitizeRecord(value.trackNames),
    eventNames: sanitizeRecord(value.eventNames),
    trackLogoKeyOverrides: sanitizeRecord(value.trackLogoKeyOverrides),
  };
}

function sanitizeRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value)
    .map(([key, entry]) => [String(key || '').trim(), String(entry || '').trim()])
    .filter(([key, entry]) => key && entry));
}

export function matchFilters(row, filters) {
  const region = filters?.region || 'all';
  const surface = filters?.surface || 'all';
  return (region === 'all' || row.region === region) && (surface === 'all' || row.surface === surface);
}
