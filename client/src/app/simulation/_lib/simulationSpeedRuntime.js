export function normalizeAutoSpeed(value) {
  return Math.max(1, Math.min(32, Number(value) || 1));
}

export function phaseIntermissionMs(speed) {
  // Keep a short yield at high speed without the normal 80 ms intermission.
  return Math.max(speed >= 8 ? 16 : 80, Math.round(220 / speed));
}
