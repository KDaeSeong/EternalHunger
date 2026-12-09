function completedArchiveDays(state) {
  const day = state?.day;
  if (!Number.isSafeInteger(day) || day < 1) return null;

  const { calendar } = state;
  if (calendar === undefined) return day - 1;
  // An annual operation advances the shared turn index without playing another daily turn.
  if (calendar?.mode !== 'annual' || calendar.version !== 1
    || typeof state.runId !== 'string' || !state.runId || calendar.runId !== state.runId
    || !Number.isSafeInteger(calendar.startedDay) || calendar.startedDay < 1
    || !Number.isSafeInteger(calendar.completedYears) || calendar.completedYears < 0
    || day - calendar.startedDay !== calendar.completedYears || calendar.lastSettledDay !== day) return null;

  return calendar.startedDay - 1;
}

module.exports = { completedArchiveDays };
