import {
  CORE_TRACKS,
  CORE_EVENTS,
  REGION_LABELS,
  REGION_NAMES,
  SURFACE_NAMES,
  DIRECTION_NAMES,
} from './catalog.js';
import { normalizeState } from './state.js';
import { getPlaceholderLogoUrl, getLocalLogoCandidates, matchFilters } from './packs.js';

export function buildTracks(state) {
  return tracksFromState(normalizeState(state));
}

function tracksFromState(current) {
  return CORE_TRACKS.map((track) => {
    const logoKey = current.localPack.trackLogoKeyOverrides[track.id] || track.logoKey;
    return {
      ...track,
      name: current.localPack.trackNames[track.id] || track.id,
      logoKey,
      regionLabel: REGION_LABELS[track.region] || track.region,
      regionName: REGION_NAMES[track.region] || track.region,
      surfaceName: SURFACE_NAMES[track.surface] || track.surface,
      directionName: DIRECTION_NAMES[track.direction] || track.direction,
      hasLocalName: Boolean(current.localPack.trackNames[track.id]),
      hasLogoOverride: Boolean(current.localPack.trackLogoKeyOverrides[track.id]),
      localCandidates: getLocalLogoCandidates(logoKey),
      fallbackLogo: getPlaceholderLogoUrl(track.region),
    };
  });
}

export function buildEvents(state) {
  return catalogRows(normalizeState(state)).events;
}

function eventsFromTracks(current, tracks) {
  const tracksById = new Map(tracks.map((track) => [track.id, track]));
  return CORE_EVENTS.map((event) => {
    const track = tracksById.get(event.trackId);
    return {
      ...event,
      raceName: current.localPack.eventNames[event.id] || event.id,
      trackName: track?.name || event.trackId,
      trackLogoKey: track?.logoKey || event.trackId,
      regionLabel: REGION_LABELS[event.region] || event.region,
      regionName: REGION_NAMES[event.region] || event.region,
      surfaceName: SURFACE_NAMES[event.surface] || event.surface,
      directionName: DIRECTION_NAMES[event.direction] || event.direction,
      fallbackLogo: getPlaceholderLogoUrl(event.region),
      localCandidates: getLocalLogoCandidates(track?.logoKey || event.trackId),
      hasLocalName: Boolean(current.localPack.eventNames[event.id]),
    };
  });
}

export function catalogRows(current) {
  const tracks = tracksFromState(current);
  return { tracks, events: eventsFromTracks(current, tracks) };
}

export function buildRaceCatalogView(state) {
  const current = normalizeState(state);
  const { tracks: allTracks, events: allEvents } = catalogRows(current);
  return {
    allTracks,
    allEvents,
    tracks: allTracks.filter(track => matchFilters(track, current.filters)),
    events: allEvents.filter(event => matchFilters(event, current.filters)),
  };
}

export function localPackMatrix(state) {
  const { tracks, events } = catalogRows(normalizeState(state));
  const trackRows = tracks.map((track) => {
    const missing = [
      track.hasLocalName ? '' : '트랙명',
      track.hasLogoOverride ? '' : '로고키',
    ].filter(Boolean);
    return {
      id: `track-${track.id}`,
      kind: 'track',
      kindLabel: '트랙',
      sourceId: track.id,
      name: track.name,
      requiredKey: `trackNames.${track.id}`,
      logoKeyPath: `trackLogoKeyOverrides.${track.id}`,
      logoKey: track.logoKey,
      candidateText: track.localCandidates.join(' / '),
      hasName: track.hasLocalName,
      hasLogo: track.hasLogoOverride,
      complete: missing.length === 0,
      status: missing.length ? `${missing.join(', ')} 필요` : '완료',
    };
  });
  const eventRows = events.map((event) => ({
    id: `event-${event.id}`,
    kind: 'event',
    kindLabel: '이벤트',
    sourceId: event.id,
    name: event.raceName,
    requiredKey: `eventNames.${event.id}`,
    logoKeyPath: `tracks.${event.trackId}`,
    logoKey: event.trackLogoKey,
    candidateText: event.localCandidates.join(' / '),
    hasName: event.hasLocalName,
    hasLogo: true,
    complete: event.hasLocalName,
    status: event.hasLocalName ? '완료' : '이벤트명 필요',
  }));
  const rows = [...trackRows, ...eventRows];
  return {
    rows,
    totals: {
      rows: rows.length,
      completed: rows.filter((row) => row.complete).length,
      missingNames: rows.filter((row) => !row.hasName).length,
      missingLogoOverrides: trackRows.filter((row) => !row.hasLogo).length,
      localCandidateCount: rows.reduce((sum, row) => sum + (row.candidateText ? row.candidateText.split(' / ').length : 0), 0),
      trackNameCount: trackRows.filter((row) => row.hasName).length,
      eventNameCount: eventRows.filter((row) => row.hasName).length,
      logoOverrideCount: trackRows.filter((row) => row.hasLogo).length,
    },
  };
}
