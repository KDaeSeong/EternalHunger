import { SEASONS } from './world.js';
import { WEATHER } from './presets.js';

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function seasonForDay(day = 1) {
  const safeDay = Math.max(1, Number(day || 1));
  const yearLength = SEASONS.reduce((sum, season) => sum + Number(season.length || 0), 0);
  const cycleDay = ((safeDay - 1) % yearLength) + 1;
  let cursor = 0;
  const season = SEASONS.find((row) => {
    cursor += Number(row.length || 0);
    return cycleDay <= cursor;
  }) || SEASONS[0];
  const seasonStart = cursor - Number(season.length || 0) + 1;
  const dayInSeason = cycleDay - seasonStart + 1;
  return {
    ...season,
    year: Math.floor((safeDay - 1) / yearLength) + 1,
    yearLength,
    cycleDay,
    dayInSeason,
    daysRemaining: Math.max(0, Number(season.length || 0) - dayInSeason),
  };
}

export function rollWeather(day = 1, rng = Math.random) {
  const season = seasonForDay(day);
  const roll = rng();
  if (season.id === 'winter') {
    if (roll > 0.55) return WEATHER[3];
    if (roll > 0.2) return WEATHER[2];
    return WEATHER[0];
  }
  if (season.id === 'spring') {
    if (roll > 0.94) return WEATHER[2];
    if (roll > 0.68) return WEATHER[1];
    return WEATHER[0];
  }
  if (season.id === 'summer') {
    if (roll < 0.28) return WEATHER[4];
    if (roll > 0.92) return WEATHER[1];
    return WEATHER[0];
  }
  if (roll > 0.82) return WEATHER[2];
  if (roll > 0.64) return WEATHER[1];
  return WEATHER[0];
}
