import { captureAuthSession, isCurrentAuthSession } from '../../../utils/api';
import { validateSimulationRunInput } from './simulationReplayRuntime';

const KEY = 'eh_simulation_restart_v1';
export const RESTART_CHANGE = 'eh-simulation-restart-change';
const owners = new WeakMap();

// 계정 세션은 메모리에만 연결한다. 시작 입력과 내보내기에는 넣지 않는다.
export function bindSimulationOwner(input, session) {
  owners.set(input, session);
}

export function isCurrentSimulationOwner(input) {
  const session = owners.get(input);
  return !session || isCurrentAuthSession(session);
}

export function restartScope() {
  return captureAuthSession().scope;
}

function slot(scope) {
  if (!scope) throw new Error('현재 계정을 확인할 수 없습니다.');
  return KEY + ':' + scope;
}

export function saveRestartInput(input, scope, storage = window.sessionStorage) {
  validateSimulationRunInput(input);
  const id = globalThis.crypto.randomUUID();
  storage.setItem(slot(scope), JSON.stringify({ id, startedAt: Date.now(), input }));
  return id;
}

export function readRestartInput(scope, storage = window.sessionStorage) {
  const raw = storage.getItem(slot(scope));
  if (!raw) return null;
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error('이 탭의 시작 조건이 손상되었습니다.'); }
  if (typeof data?.id !== 'string' || !data.id || !Number.isFinite(data.startedAt)) throw new Error('시작 시각을 확인할 수 없습니다.');
  validateSimulationRunInput(data.input);
  return { restart: true, id: data.id, startedAt: data.startedAt, input: data.input };
}

export function finishRestartInput(id, scope, storage = window.sessionStorage) {
  const key = slot(scope);
  const current = storage.getItem(key);
  if (current && JSON.parse(current)?.id === id) storage.removeItem(key);
}

export function guardSimulationExit(target) {
  function beforeUnload(event) {
    event.preventDefault();
    event.returnValue = true;
  }
  function followLink(event) {
    const link = event.target?.closest?.('a[href]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey
      || event.shiftKey || event.altKey || link.hasAttribute('download')
      || (link.target && link.target !== '_self')) return;
    const url = new URL(link.href, target.location.href);
    if (url.origin !== target.location.origin || (url.pathname === target.location.pathname
      && url.search === target.location.search)) return;
    if (target.confirm('경기를 나가면 현재 시점은 사라집니다. 이 페이지를 떠날까요?')) return;
    event.preventDefault();
    event.stopPropagation();
  }
  target.addEventListener('beforeunload', beforeUnload);
  target.addEventListener('click', followLink, true);
  return () => {
    target.removeEventListener('beforeunload', beforeUnload);
    target.removeEventListener('click', followLink, true);
  };
}
