import { ITEMS } from './primitiveArchiveData.js';

export function itemName(id) {
  return ITEMS[id]?.name || id;
}

function hasKoreanFinalConsonant(text) {
  const char = String(text || '').trim().slice(-1);
  if ('013678'.includes(char)) return true;
  if ('2459'.includes(char)) return false;
  const code = char.charCodeAt(0);
  if (code < 0xAC00 || code > 0xD7A3) return false;
  return (code - 0xAC00) % 28 !== 0;
}

export function objectParticle(text) {
  return `${text}${hasKoreanFinalConsonant(text) ? '을' : '를'}`;
}

export function subjectParticle(text) {
  return `${text}${hasKoreanFinalConsonant(text) ? '이' : '가'}`;
}

export function topicParticle(text) {
  return `${text}${hasKoreanFinalConsonant(text) ? '은' : '는'}`;
}

export function directionParticle(text) {
  const value = String(text || '');
  const char = value.trim().slice(-1);
  const code = char.charCodeAt(0);
  const finalIndex = code >= 0xAC00 && code <= 0xD7A3 ? (code - 0xAC00) % 28 : 0;
  return `${value}${!finalIndex || finalIndex === 8 ? '로' : '으로'}`;
}
