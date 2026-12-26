// 경기 전체 원문과 분리한다. 진단 파일에는 정해진 필드만 기록한다.
const ACCOUNT_FIELDS = /^(?:authorization|cookie|setcookie|password|passphrase|token|accessToken|refreshToken|csrfToken|authToken|sessionToken|sessionId|apiKey|secret|authSession|userProgress|expectedUserId|email)$/i;
const SECRET_IN_TEXT = /\b(?:bearer\s+[^\s"',;]+|(?:authorization|cookie|password|access[_-]?token|refresh[_-]?token|token|eh_csrf|eh_session|api[_-]?key)\s*[:=]\s*[^\s"',;]+)/gi;

export function safeLogValue(key, value) {
  if (ACCOUNT_FIELDS.test(String(key).replace(/[_-]/g, ''))) return undefined;
  return typeof value === 'string' ? value.replace(SECRET_IN_TEXT, '[비공개]') : value;
}

const code = (value) => typeof value === 'string' && /^[a-z0-9_.-]{1,90}$/i.test(value) ? value : null;
const number = (value) => typeof value === 'number' && Number.isFinite(value) ? value : null;

export function buildSimulationDiagnostic({ input, state, now = new Date(), agent = '' }) {
  const events = Array.isArray(state.runEvents) ? state.runEvents : [];
  const summary = state.resultSummary;
  const browser = agent.match(/(?:Edg|Firefox|Chrome|Version)\/\d+/g)?.at(-1) || 'unknown';
  return {
    schema: 'eternal-hunger.diagnostic.v1',
    exportedAt: now.toISOString(), browser,
    engineVersion: code(input?.engineVersion), runSeed: safeLogValue('runSeed', input?.runSeed) || null,
    rulesetId: code(input?.settings?.rulesetId), matchMode: code(input?.settings?.matchMode),
    clock: { day: number(state.day), phase: code(state.phase), seconds: number(state.matchSec) },
    settlement: {
      status: code(summary?.rewardStatus) || 'in_progress',
      accountSave: code(summary?.saveStatus?.userStats), deviceSave: code(summary?.saveStatus?.localRun),
      outcome: code(summary?.ending?.outcome), endSec: number(summary?.ending?.atSec),
    },
    eventCount: events.length,
    recentEvents: events.slice(-24).map((event, index, tail) => ({
      index: events.length - tail.length + index + 1, kind: code(event?.kind), subkind: code(event?.subkind),
      day: number(event?.at?.day), phase: code(event?.at?.phase), seconds: number(event?.at?.sec),
    })),
    sharing: { automaticUpload: false, accountCredentialsIncluded: false, includesUserSeed: true,
      excluded: ['account', 'balance', 'actorNames', 'identifiers', 'map', 'catalog', 'rawLogs', 'rawEventPayloads'] },
  };
}
