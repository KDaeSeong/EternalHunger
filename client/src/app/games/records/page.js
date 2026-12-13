'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import SiteHeader from '../../../components/SiteHeader';
import { useToast } from '../../../components/ToastProvider';
import { apiDelete, apiGetCached, captureAuthSession, clearApiGetCache, isCurrentAuthSession } from '../../../utils/api';
import { useAuthUser, useHydrated } from '../../../utils/client-auth';
import { GAME_CATALOG, GAME_ROADMAP, dynamicGameCandidateToGame } from '../_lib/gameCatalog';
import outcomes from '../../../../../shared/gameRecordResults.cjs';

function normalizeList(value) {
  return Array.isArray(value) ? value : [];
}

function cleanKey(value, fallback = '') {
  return String(value || fallback)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function normalizeDynamicGames(payload) {
  return normalizeList(payload?.candidates).map(dynamicGameCandidateToGame).filter(Boolean);
}

function getGameOptions(dynamicGames = []) {
  const map = new Map();
  [...GAME_CATALOG, ...GAME_ROADMAP, ...dynamicGames].forEach((game) => {
    if (!game?.slug) return;
    map.set(game.slug, { slug: game.slug, title: game.title || game.slug });
  });
  return Array.from(map.values());
}

function formatDateTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('ko-KR', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString('ko-KR');
}

function formatDuration(sec) {
  const total = Math.max(0, Math.floor(Number(sec || 0)));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours > 0) return `${hours}시간 ${minutes}분`;
  return `${minutes}분`;
}

function summarizeRecord(record) {
  const summary = record?.summary && typeof record.summary === 'object' ? record.summary : {};
  const rows = Object.entries(summary)
    .filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '')
    .slice(0, 4);
  return rows.length ? rows.map(([key, value]) => `${key}: ${String(value)}`).join(' · ') : '요약 없음';
}

function RecordMetric({ label, value }) {
  return (
    <div className="games-metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function GameRecordsContent() {
  const hydrated = useHydrated();
  const user = useAuthUser();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useToast();
  const requestedGameSlug = cleanKey(searchParams.get('gameSlug'));
  const [records, setRecords] = useState([]);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('newest');
  const [pages, setPages] = useState(1);
  const [totals, setTotals] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const requestId = useRef(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [dynamicGames, setDynamicGames] = useState([]);
  const [gameSlug, setGameSlug] = useState(requestedGameSlug);
  const gameOptions = useMemo(() => getGameOptions(dynamicGames), [dynamicGames]);

  useEffect(() => {
    setPage(1);
    setGameSlug(requestedGameSlug);
  }, [requestedGameSlug]);

  const loadGameCandidates = useCallback(async () => {
    try {
      const payload = await apiGetCached('/public/game-candidates', {
        ttlMs: 30000,
        timeoutMs: 15000,
        storage: 'session',
      });
      setDynamicGames(normalizeDynamicGames(payload));
    } catch {
      setDynamicGames([]);
    }
  }, []);

  const loadRecords = useCallback(async (options = {}) => {
    const id = Symbol('game-records');
    requestId.current = id;
    const session = captureAuthSession();
    const active = () => requestId.current === id && isCurrentAuthSession(session);
    setRecords([]);
    setTotals(null);
    if (!user) {
      setLoading(false);
      setPages(1);
      return;
    }
    setLoading(true);
    setMessage('');
    try {
      const params = new URLSearchParams({ page: String(page), sort, limit: '25' });
      if (gameSlug) params.set('gameSlug', gameSlug);
      const endpoint = `/game-records${params.toString() ? `?${params.toString()}` : ''}`;
      const data = await apiGetCached(endpoint, {
        ttlMs: 15000,
        timeoutMs: 15000,
        storage: 'session',
        force: Boolean(options.force),
      });
      if (!active()) return;
      setPages(data?.pagination?.pages || 1);
      setPage(data?.pagination?.page || 1);
      setTotals(data?.stats || null);
      setRecords(normalizeList(data?.records));
    } catch (err) {
      if (!active()) return;
      const nextMessage = err?.message || '게임 기록을 불러오지 못했습니다.';
      setMessage(nextMessage);
      showToast({ tone: 'danger', message: nextMessage });
    } finally {
      if (requestId.current === id) setLoading(false);
    }
  }, [gameSlug, page, sort, showToast, user]);

  useEffect(() => {
    if (hydrated) void loadRecords();
    return () => { requestId.current = null; };
  }, [hydrated, loadRecords]);

  useEffect(() => {
    void loadGameCandidates();
  }, [loadGameCandidates]);

  const deleteRecord = async (record) => {
    if (!record?.id || deleting || loading) return;
    const ok = window.confirm(`"${record.title || record.gameSlug}" 기록을 삭제하시겠습니까?`);
    if (!ok) return;
    const session = captureAuthSession();
    const id = requestId.current;
    setDeleting(true);
    try {
      const res = await apiDelete(`/game-records/${record.id}`, { timeoutMs: 15000 });
      clearApiGetCache('/game-records');
      if (id !== requestId.current || !isCurrentAuthSession(session)) return;
      const nextMessage = res?.message || '게임 기록을 삭제했습니다.';
      setMessage(nextMessage);
      showToast({ tone: 'success', message: nextMessage });
      void loadRecords({ force: true });
    } catch (err) {
      if (id !== requestId.current || !isCurrentAuthSession(session)) return;
      const nextMessage = err?.message || '게임 기록 삭제에 실패했습니다.';
      setMessage(nextMessage);
      showToast({ tone: 'danger', message: nextMessage });
    } finally {
      setDeleting(false);
    }
  };

  const gameTitleBySlug = useMemo(() => {
    const map = new Map();
    gameOptions.forEach((game) => map.set(game.slug, game.title));
    return map;
  }, [gameOptions]);
  const selectedGameTitle = gameSlug ? gameTitleBySlug.get(gameSlug) || gameSlug : '전체 게임';
  const recordStats = useMemo(() => {
    if (totals) return totals;
    const total = records.length;
    const wins = records.filter((record) => ['win', 'clear'].includes(record.result)).length;
    const bestScore = records.reduce((best, record) => Math.max(best, Number(record.score || 0)), 0);
    const totalPlayTimeSec = records.reduce((sum, record) => sum + Number(record.playTimeSec || 0), 0);
    return { total, wins, bestScore, totalPlayTimeSec };
  }, [records, totals]);

  const updateGameFilter = (nextValue) => {
    const nextGameSlug = cleanKey(nextValue);
    setPage(1);
    setGameSlug(nextGameSlug);
    const href = nextGameSlug ? `/games/records?gameSlug=${encodeURIComponent(nextGameSlug)}` : '/games/records';
    router.push(href);
  };

  const busy = loading || deleting;
  const pager = pages > 1 && (
    <nav className="game-records-pager" aria-label="기록 페이지 이동">
      <button type="button" disabled={busy || page === 1} onClick={() => setPage(1)}>처음</button>
      <button type="button" disabled={busy || page === 1} onClick={() => setPage(page - 1)}>이전</button>
      <span aria-live="polite">{page} / {pages}쪽</span>
      <button type="button" disabled={busy || page >= pages} onClick={() => setPage(page + 1)}>다음</button>
      <button type="button" disabled={busy || page >= pages} onClick={() => setPage(pages)}>마지막</button>
    </nav>
  );

  return (
    <main className="games-page-shell">
      <SiteHeader />
      <section className="games-page game-records-page">
        <section className="games-hero">
          <div>
            <p className="games-kicker">Records</p>
            <h1 className="ui-page-title">게임 기록</h1>
            <p>이식 게임들이 공통으로 남길 플레이 결과입니다.</p>
          </div>
          <div className="games-hero-actions">
            <button type="button" onClick={() => void loadRecords({ force: true })} disabled={busy || !user}>
              {loading ? '갱신 중...' : '새로고침'}
            </button>
            <Link href="/games">게임 허브</Link>
          </div>
        </section>

        {!hydrated ? (
          <div className="games-empty">계정 정보를 확인하는 중입니다.</div>
        ) : !user ? (
          <div className="games-empty">
            <span>로그인이 필요합니다.</span>
            <Link href="/login">로그인</Link>
          </div>
        ) : (
          <>
            <section className="game-room-toolbar" aria-label="게임 기록 필터">
              <select aria-label="게임 선택" disabled={deleting} value={gameSlug} onChange={(event) => updateGameFilter(event.target.value)}>
                <option value="">전체 게임</option>
                {gameOptions.map((game) => <option value={game.slug} key={game.slug}>{game.title}</option>)}
              </select>
              {gameSlug ? <Link href={`/games/${gameSlug}`}>게임 상세</Link> : <Link href="/games">게임 허브</Link>}
              <Link href={`/games/rooms${gameSlug ? `?gameSlug=${gameSlug}` : ''}`}>게임방</Link>
            </section>

            <section className="games-summary" aria-label="게임 기록 요약">
              <RecordMetric label="범위" value={selectedGameTitle} />
              <RecordMetric label="기록" value={`${formatNumber(recordStats.total)}건`} />
              <RecordMetric label="승리/클리어" value={`${formatNumber(recordStats.wins)}건`} />
              <RecordMetric label="최고 점수" value={formatNumber(recordStats.bestScore)} />
              <RecordMetric label="플레이 시간" value={formatDuration(recordStats.totalPlayTimeSec)} />
            </section>

            <p className="game-records-note">각 게임에서 계정에 등록한 전적을 모아 보여줍니다. 문명 아카이브는 런 종료 후 ‘런 기록·보상 받기’를 눌러 저장하세요.</p>
            {message ? <div className="account-message">{message}</div> : null}

            <section className="games-panel">
              <div className="games-panel-title">
                <h2>플레이 기록</h2>
                <select aria-label="기록 정렬" value={sort} disabled={deleting} onChange={(event) => {
                  setPage(1);
                  setSort(event.target.value);
                }}>
                  <option value="newest">최신순</option>
                  <option value="oldest">오래된 순</option>
                </select>
              </div>
              {pager}
              {records.length ? (
                <div className="game-save-list">
                  {records.map((record) => (
                    <article className="game-save-row" key={record.id || `${record.gameSlug}-${record.playedAt}`}>
                      <div>
                        <span>{gameTitleBySlug.get(record.gameSlug) || record.gameSlug}</span>
                        <strong>{record.title || '플레이 기록'}</strong>
                        <small>{outcomes.recordResultLabel(record)} · {formatNumber(record.score)}점 · {formatDateTime(record.playedAt)}</small>
                        <p>{record.mode || '모드 없음'} · {summarizeRecord(record)}</p>
                      </div>
                      <button type="button" disabled={busy} onClick={() => void deleteRecord(record)}>삭제</button>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="games-empty">{loading ? '게임 기록을 불러오는 중입니다.' : '게임 기록이 없습니다.'}</div>
              )}
              {records.length > 8 && pager}
            </section>
          </>
        )}
      </section>
    </main>
  );
}

export default function GameRecordsPage() {
  return (
    <Suspense fallback={(
      <main className="games-page-shell">
        <SiteHeader />
        <section className="games-page game-records-page">
          <div className="games-empty">게임 기록을 불러오는 중입니다.</div>
        </section>
      </main>
    )}>
      <GameRecordsContent />
    </Suspense>
  );
}
