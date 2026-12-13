// client/src/utils/api.js
// Browser sessions use an HttpOnly cookie. A short in-memory marker preserves
// existing login guards without exposing the JWT to JavaScript storage.

import axios from 'axios';
import { createGamePersistence } from './gamePersistence.js';
import {
  AUTH_ERROR_CODES,
  authFailureMessage,
  classifyAuthFailure,
  isJwtExpired,
} from './auth-session';

export const DEFAULT_API_TIMEOUT_MS = 10000;
export const INIT_API_TIMEOUT_MS = 45000;
export const AUTH_SYNC_EVENT = 'eh:auth-sync';
export const COOKIE_SESSION_MARKER = 'cookie-session';
let cookieSessionRevision = 0;
let userSnapshotRevision = 0;
export const SERVICE_UNAVAILABLE_MESSAGE =
  '서비스 연결이 원활하지 않습니다. 잠시 후 다시 시도해 주세요.';
export const API_BASE_CONFIG_ERROR = SERVICE_UNAVAILABLE_MESSAGE;

export function normalizeApiBase(raw) {
  const v = String(raw || '').trim().replace(/\/+$/, '');
  if (!v) return '';
  if (/\/api(?:\/proxy)?$/.test(v)) return v;
  return `${v}/api`;
}

export function stripApiSuffix(raw) {
  return String(raw || '').trim().replace(/\/api\/?$/, '');
}

export function getApiBase() {
  const env = process.env.NEXT_PUBLIC_API_BASE;
  if (env && String(env).trim()) return normalizeApiBase(env);

  // Client bundlers can fold `typeof window` even in a dedicated Worker entry.
  // Inspect the host at runtime instead; Workers must not read browser storage.
  const browserWindow = globalThis.window;
  if (browserWindow?.location) {
    // Debug override for local development only: in production a stored value
    // (e.g. planted by injected script) must not redirect API calls elsewhere.
    if (process.env.NODE_ENV !== 'production') {
      try {
        const saved = browserWindow.localStorage.getItem('EH_API_BASE');
        if (saved && String(saved).trim()) return normalizeApiBase(saved);
      } catch {}
    }

    const { hostname, origin } = browserWindow.location;
    if (hostname === 'localhost' || hostname === '127.0.0.1') return 'http://localhost:5000/api';
    if (origin && /^https?:\/\//.test(origin)) return `${origin}/api/proxy`;
  }

  return '';
}

export const API_BASE = getApiBase();

export function normalizeToken(raw) {
  if (raw === undefined || raw === null) return null;
  const v = String(raw).trim();
  if (!v || v === 'undefined' || v === 'null') return null;
  return v;
}

export function getUser() {
  if (typeof window === 'undefined') return null;
  try {
    return JSON.parse(window.localStorage.getItem('user') || 'null');
  } catch {
    return null;
  }
}

export function getToken() {
  return getUser() ? COOKIE_SESSION_MARKER : null;
}

export function getFallbackToken() {
  return null;
}

export function getAnyToken() {
  return getToken();
}

function getCookieValue(name) {
  if (typeof document === 'undefined') return '';
  try {
    const prefix = `${name}=`;
    const part = document.cookie.split(';').map((value) => value.trim()).find((value) => value.startsWith(prefix));
    return part ? decodeURIComponent(part.slice(prefix.length)) : '';
  } catch {
    return '';
  }
}

function expireVisibleLegacyCookie(name) {
  if (typeof document === 'undefined' || !getCookieValue(name)) return;
  const secure = typeof window !== 'undefined' && window.location?.protocol === 'https:' ? '; Secure' : '';
  try {
    document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax${secure}`;
  } catch {}
}

function clearLegacyTokenStorage() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem('token');
    window.localStorage.removeItem('accessToken');
    window.localStorage.removeItem('authToken');
  } catch {}
  expireVisibleLegacyCookie('token');
  expireVisibleLegacyCookie('accessToken');
  expireVisibleLegacyCookie('authToken');
}

export function syncAuthCookie() {
  clearLegacyTokenStorage();
}

export function emitAuthSync(detail = {}) {
  if (typeof window === 'undefined') return;
  try {
    const payload = { at: Date.now(), ...detail };
    window.localStorage.setItem('eh_auth_sync_ts', JSON.stringify(payload));
    window.dispatchEvent(new CustomEvent(AUTH_SYNC_EVENT, { detail: payload }));
  } catch {}
}

function readStoredUserRaw() {
  if (typeof window === 'undefined') return null;
  try { return window.localStorage.getItem('user'); } catch { return null; }
}

export function captureStoredUserSnapshot() {
  return { revision: userSnapshotRevision, raw: readStoredUserRaw() };
}

export function isCurrentStoredUserSnapshot(snapshot) {
  return Boolean(snapshot) && snapshot.revision === userSnapshotRevision
    && snapshot.raw === readStoredUserRaw();
}

function storedUserIdentity(user) {
  return String(user?.id || user?._id || user?.username || '').trim();
}

function persistUserSnapshot(user) {
  if (typeof window === 'undefined') return;
  // Any accepted authoritative user snapshot retires older in-flight profile
  // refreshes, even when its stored JSON is byte-for-byte unchanged or storage
  // rejects the write.
  userSnapshotRevision += 1;
  clearLegacyTokenStorage();
  let didChange = false;
  try {
    const nextUserRaw = user === null ? null : JSON.stringify(user);
    const prevUserRaw = readStoredUserRaw();
    if (nextUserRaw === null) window.localStorage.removeItem('user');
    else window.localStorage.setItem('user', nextUserRaw);
    didChange = prevUserRaw !== nextUserRaw;
  } catch {}
  clearApiGetCache();
  if (didChange) emitAuthSync({ reason: 'saveAuth' });
}

export function saveAuth(_token, user) {
  if (typeof window === 'undefined') return;
  cookieSessionRevision += 1;
  if (user !== undefined) persistUserSnapshot(user);
  else {
    clearLegacyTokenStorage();
    clearApiGetCache();
  }
}

function requestServerLogout() {
  if (typeof window === 'undefined') return;
  const url = buildApiUrl('/auth/logout');
  if (!url) return;
  const csrfToken = getCookieValue('eh_csrf');
  const headers = csrfToken ? { 'X-CSRF-Token': csrfToken } : {};
  void fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers,
  }).catch(() => {});
}

export function clearAuth(detail = {}) {
  if (typeof window === 'undefined') return;
  cookieSessionRevision += 1;
  userSnapshotRevision += 1;
  requestServerLogout();
  try {
    window.localStorage.removeItem('user');
  } catch {}
  clearLegacyTokenStorage();
  clearApiGetCache();
  emitAuthSync({ reason: 'clearAuth', ...(detail || {}) });
}

export function updateStoredUser(patch, { session } = {}) {
  if (typeof window === 'undefined') return null;
  if (session && !isCurrentAuthSession(session)) return null;
  const current = getUser();
  if (!current || typeof current !== 'object') return null;
  const next = typeof patch === 'function' ? patch(current) : { ...current, ...(patch || {}) };
  if (!next || typeof next !== 'object') return null;
  if (storedUserIdentity(next) !== storedUserIdentity(current)) saveAuth(undefined, next);
  else persistUserSnapshot(next);
  return next;
}

export function isAdmin() {
  return Boolean(getUser()?.isAdmin);
}

export function buildAuthHeaders(tokenOverride) {
  const token = normalizeToken(tokenOverride !== undefined ? tokenOverride : getAnyToken());
  if (!token || token === COOKIE_SESSION_MARKER) return {};
  return { Authorization: token.startsWith('Bearer ') ? token : `Bearer ${token}` };
}

function comparableToken(rawToken) {
  return String(normalizeToken(rawToken) || '').replace(/^Bearer\s+/i, '');
}

function clearRejectedStoredAuth(requestToken, authCode, requestContext) {
  if (typeof window === 'undefined') return;
  const currentToken = getAnyToken();
  if (!currentToken || comparableToken(currentToken) !== comparableToken(requestToken)) return;
  if (requestToken === COOKIE_SESSION_MARKER && (
    requestContext?.scope !== getAuthScope(currentToken)
    || requestContext?.revision !== cookieSessionRevision
    || requestContext?.csrfToken !== getCookieValue('eh_csrf')
  )) return;
  clearAuth({ reason: 'auth-invalidated', authCode });
}

function createAuthSessionError(authCode, requestUrl, method) {
  const err = new Error(authFailureMessage(authCode));
  err.code = authCode;
  err.authCode = authCode;
  err.status = 401;
  err.isAuthError = true;
  err.isTimeout = false;
  err.isNetwork = false;
  err.requestUrl = requestUrl;
  err.method = method;
  return err;
}

function shouldAttachStoredAuth(url, options = {}) {
  if (options.auth === false) return false;
  if (options.tokenOverride !== undefined) return true;
  return !/^\/?auth\/(?:login|signup|reset-password)(?:[/?#]|$)/i.test(String(url || ''));
}

export function buildApiUrl(url, options = {}) {
  const base = normalizeApiBase(options.baseOverride || getApiBase());
  if (!base) return '';
  return `${base}${String(url || '').startsWith('/') ? url : `/${url}`}`;
}

const GET_CACHE = new Map();
const PERSISTENT_GET_CACHE_PREFIX = 'eh_get_cache:';
const PERSISTENT_GET_CACHE_INDEX = 'eh_get_cache:index';

function hashCacheKey(value) {
  const text = String(value || '');
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) + hash) + text.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

function getAuthScope(token) {
  if (!token) return 'anon';
  if (token !== COOKIE_SESSION_MARKER) return `auth:${hashCacheKey(token)}`;
  const user = getUser();
  const identity = String(user?.id || user?._id || user?.username || '').trim();
  if (!identity) return null;
  // The marker is identical for every HttpOnly session; it is not an identity.
  return `auth:cookie:${encodeURIComponent(identity)}`;
}

export function captureAuthSession() {
  return { scope: getAuthScope(getAnyToken()), revision: cookieSessionRevision, csrfToken: getCookieValue('eh_csrf') };
}

export function isCurrentAuthSession(session) {
  const current = captureAuthSession();
  return Boolean(session) && current.scope === session.scope
    && current.revision === session.revision && current.csrfToken === session.csrfToken;
}

export async function refreshStoredAuthSession(options = {}) {
  const { shouldApply = () => true, ...requestOptions } = options;
  const session = captureAuthSession();
  const storedUserRaw = readStoredUserRaw();
  const snapshotRevision = userSnapshotRevision;
  const data = await apiGet('/auth/session', { timeoutMs: 15000, ...requestOptions });
  // A late successful response must be isolated just like a late 401: account
  // changes, logout, cookie renewal and newer progress updates retire it.
  if (!shouldApply() || !isCurrentAuthSession(session) || !data?.user || typeof data.user !== 'object'
    || snapshotRevision !== userSnapshotRevision || storedUserRaw !== readStoredUserRaw()) return false;
  if (storedUserIdentity(data.user) !== storedUserIdentity(getUser())) saveAuth(undefined, data.user);
  else persistUserSnapshot(data.user);
  return true;
}

function buildGetCacheKey(url, options = {}) {
  const fullUrl = buildApiUrl(url, { baseOverride: options.baseOverride });
  const token = normalizeToken(options.tokenOverride !== undefined ? options.tokenOverride : getAnyToken());
  const tokenScope = getAuthScope(token);
  if (tokenScope === null) return null;
  return `${fullUrl}::${tokenScope}`;
}

function canUseSessionGetCache(options = {}) {
  if (options.storage !== 'session' || typeof window === 'undefined') return false;
  try {
    return Boolean(window.sessionStorage);
  } catch {
    return false;
  }
}

function getPersistentCacheIndex() {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(window.sessionStorage.getItem(PERSISTENT_GET_CACHE_INDEX) || '{}') || {};
  } catch {
    return {};
  }
}

function setPersistentCacheIndex(index) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(PERSISTENT_GET_CACHE_INDEX, JSON.stringify(index || {}));
  } catch {}
}

function persistentGetCacheKey(rawKey) {
  return `${PERSISTENT_GET_CACHE_PREFIX}${hashCacheKey(rawKey)}`;
}

function readPersistentGetCache(rawKey, options = {}) {
  if (!canUseSessionGetCache(options)) return null;
  const storageKey = persistentGetCacheKey(rawKey);
  try {
    const cached = JSON.parse(window.sessionStorage.getItem(storageKey) || 'null');
    if (!cached || cached.key !== rawKey || cached.expiresAt <= Date.now()) {
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    return cached;
  } catch {
    return null;
  }
}

function writePersistentGetCache(rawKey, data, expiresAt, options = {}) {
  if (!canUseSessionGetCache(options)) return;
  const storageKey = persistentGetCacheKey(rawKey);
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify({ key: rawKey, data, expiresAt }));
    const index = getPersistentCacheIndex();
    index[storageKey] = rawKey;
    setPersistentCacheIndex(index);
  } catch {}
}

function clearPersistentGetCache(match = '') {
  if (typeof window === 'undefined') return;
  let storage = null;
  try {
    storage = window.sessionStorage;
  } catch {
    return;
  }
  if (!storage) return;

  const index = getPersistentCacheIndex();
  const needle = String(match || '');
  let didChange = false;
  Object.entries(index).forEach(([storageKey, rawKey]) => {
    if (!needle || String(rawKey || '').includes(needle)) {
      try { storage.removeItem(storageKey); } catch {}
      delete index[storageKey];
      didChange = true;
    }
  });
  if (!needle) {
    try {
      Object.keys(storage)
        .filter((key) => key.startsWith(PERSISTENT_GET_CACHE_PREFIX))
        .forEach((key) => storage.removeItem(key));
    } catch {}
  }
  if (didChange || !needle) setPersistentCacheIndex(index);
}

export function clearApiGetCache(match = '') {
  const needle = String(match || '');
  if (!needle) {
    GET_CACHE.clear();
    clearPersistentGetCache();
    return;
  }
  for (const key of GET_CACHE.keys()) {
    if (key.includes(needle)) GET_CACHE.delete(key);
  }
  clearPersistentGetCache(needle);
}

export async function apiRequest(method, url, data, options = {}) {
  const attachStoredAuth = shouldAttachStoredAuth(url, options);
  const requestToken = normalizeToken(attachStoredAuth
    ? (options.tokenOverride !== undefined ? options.tokenOverride : getAnyToken())
    : null);
  const requestContext = { scope: getAuthScope(requestToken), revision: cookieSessionRevision,
    csrfToken: getCookieValue('eh_csrf') };
  const headers = { ...buildAuthHeaders(requestToken), ...(options.headers || {}) };
  const upperMethod = String(method || 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(upperMethod) && options.csrf !== false) {
    const csrfToken = getCookieValue('eh_csrf');
    if (csrfToken && !headers['X-CSRF-Token'] && !headers['x-csrf-token']) {
      headers['X-CSRF-Token'] = csrfToken;
    }
  }

  const fullUrl = buildApiUrl(url, { baseOverride: options.baseOverride });
  if (!fullUrl) {
    const err = new Error(API_BASE_CONFIG_ERROR);
    err.code = 'API_BASE_MISSING';
    err.status = 0;
    err.isConfigError = true;
    err.isTimeout = false;
    err.isNetwork = false;
    err.requestUrl = url;
    err.method = method;
    throw err;
  }

  if (requestToken && requestToken !== COOKIE_SESSION_MARKER && isJwtExpired(requestToken)) {
    clearRejectedStoredAuth(requestToken, AUTH_ERROR_CODES.expired, requestContext);
    throw createAuthSessionError(AUTH_ERROR_CODES.expired, fullUrl, method);
  }

  try {
    const res = await axios({
      method,
      url: fullUrl,
      data,
      headers,
      timeout: Number(options.timeoutMs || DEFAULT_API_TIMEOUT_MS),
      withCredentials: options.withCredentials !== false,
      responseType: options.responseType,
    });
    if (options.returnFullResponse) {
      return { data: res.data, status: res.status, headers: res.headers };
    }
    return res.data;
  } catch (e) {
    const status = Number(e?.response?.status || 0);
    const isTimeout = e?.code === 'ECONNABORTED';
    const isNetwork = !status && !isTimeout;
    const responseCode = String(e?.response?.data?.code || '').trim();
    const authCode = classifyAuthFailure({
      status,
      data: e?.response?.data,
      hadToken: Boolean(requestToken),
    });
    if (authCode) clearRejectedStoredAuth(requestToken, authCode, requestContext);
    const isServiceFailure = isNetwork || status >= 500 || responseCode === 'SERVICE_CONFIGURATION_ERROR';
    const msg = authCode
      ? authFailureMessage(authCode)
      : isTimeout
        ? '요청이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.'
        : isServiceFailure
          ? SERVICE_UNAVAILABLE_MESSAGE
          : (e?.response?.data?.error || e?.response?.data?.message || e.message || '요청을 처리하지 못했습니다.');
    const err = new Error(msg);
    err.response = e?.response;
    err.code = responseCode || e?.code || '';
    err.status = status;
    err.isTimeout = isTimeout;
    err.isNetwork = isNetwork;
    err.requestUrl = fullUrl;
    err.method = method;
    err.timeoutMs = Number(options.timeoutMs || DEFAULT_API_TIMEOUT_MS);
    err.originalMessage = e?.message || msg;
    err.authCode = authCode;
    err.isAuthError = Boolean(authCode);
    throw err;
  }
}

const gameRequest = createGamePersistence({
  request: apiRequest,
  capture: captureAuthSession,
  current: isCurrentAuthSession,
  confirmReplace: (save) => typeof window !== 'undefined' && window.confirm(
    '불러오지 않은 계정 저장본이 있습니다.\n' + save.saveName + ' · ' + new Date(save.updatedAt).toLocaleString('ko-KR')
    + '\n현재 진행으로 이 저장본을 교체할까요? 취소하면 양쪽 진행이 유지됩니다.'
  ),
});

export const apiGet = (url, options) => gameRequest('GET', url, undefined, options);

export async function apiGetCached(url, options = {}) {
  const ttlMs = Math.max(0, Number(options.ttlMs || 10000));
  if (options.force || ttlMs <= 0) return apiGet(url, options);
  const key = buildGetCacheKey(url, options);
  if (!key) return apiGet(url, options);
  const now = Date.now();
  const hit = GET_CACHE.get(key);
  if (hit && hit.expiresAt > now) return hit.promise || hit.data;
  const persisted = readPersistentGetCache(key, options);
  if (persisted) {
    GET_CACHE.set(key, { data: persisted.data, expiresAt: persisted.expiresAt });
    return persisted.data;
  }
  const entry = { promise: null, expiresAt: now + ttlMs };
  entry.promise = apiGet(url, options)
    .then((responseData) => {
      const expiresAt = Date.now() + ttlMs;
      // Clearing/replacing a request or changing accounts retires this entry.
      // Its caller still gets the response, but it cannot repopulate the cache.
      if (GET_CACHE.get(key) === entry && buildGetCacheKey(url, options) === key) {
        GET_CACHE.set(key, { data: responseData, expiresAt });
        writePersistentGetCache(key, responseData, expiresAt, options);
      }
      return responseData;
    })
    .catch((err) => {
      if (GET_CACHE.get(key) === entry) GET_CACHE.delete(key);
      throw err;
    });
  GET_CACHE.set(key, entry);
  return entry.promise;
}

export const apiPost = (url, data, options) => gameRequest('POST', url, data, options);
export const apiPut = (url, data, options) => gameRequest('PUT', url, data, options);
export const apiDelete = (url, options) => gameRequest('DELETE', url, undefined, options);
