const { test } = require('node:test');
const assert = require('node:assert/strict');
const { verifyToken, verifyAdmin } = require('../middleware/authMiddleware');
const { createAchievementTotalsLoader } = require('../utils/achievementTotals');
const { SIMULATION_RECORD_CASES } = require('../../shared/simulationRecordPolicy.cjs');
const records = require('../routes/records');
const rankings = require('../routes/rankings');
const User = require('../models/User');
const Character = require('../models/Characters');
const GameLog = require('../models/GameLog');
const TeamRecord = require('../models/TeamRecord');

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

function query(rows) {
  return { select() { return this; }, lean() { return Promise.resolve(rows); }, sort() { return this; }, limit() { return this; },
    then(resolve, reject) { return Promise.resolve(rows).then(resolve, reject); } };
}

const id = '111111111111111111111111';
const other = '222222222222222222222222';
const runId = '333333333333333333333333';
async function get(router, path, userId = id) {
  const handler = router.stack.find(layer => layer.route?.path === path).route.stack[0].handle;
  const res = response();
  await handler({ params: { id: runId }, user: userId ? { id: userId } : null }, res);
  return res;
}

test('손님과 일반 사용자의 운영 권한은 제한하고 관리자는 저장된 권한을 확인한다', async t => {
  const guest = response();
  const refused = () => assert.fail('접근을 허용하면 안 됩니다.');
  await verifyToken({ headers: {}, method: 'GET' }, guest, refused);
  assert.equal(guest.statusCode, 401);
  t.mock.method(User, 'findById', key => query({ isAdmin: key === id }));
  const normal = response();
  await verifyAdmin({ user: { id: other, isAdmin: true } }, normal, refused);
  assert.equal(normal.statusCode, 403);
  let allowed = 0;
  await verifyAdmin({ user: { id, isAdmin: false } }, response(), () => { allowed++; });
  assert.equal(allowed, 1);
});

test('기록소와 경기 상세, 개인 순위, 업적 합계가 같은 계정의 경기만 집계한다', async t => {
  const totals = { gamesPlayed: 1, totalWins: 1, totalKills: 3, totalAssists: 2, deathCount: 0 };
  const character = { _id: 'a', name: '가', records: totals };
  const team = { ...totals, _id: 't', teamName: '가 팀' };
  const log = { _id: runId, winnerName: '가', trustedOutcome: false, rewardStatus: 'client_reported', lpAwarded: 150,
    engineVersion: 'readback-test', participants: [{ charId: 'a', name: '가', isWinner: true, killCount: 3, assistCount: 2 }],
    summary: { totalKills: 3, totalAssists: 2 }, fullLog: ['완주'] };
  const user = { _id: id, nickname: '시험 계정', username: 'private', lp: 150,
    statistics: { totalGames: 1, totalWins: 1, totalKills: 3 } };
  t.mock.method(Character, 'find', filter => query(!filter.userId || String(filter.userId) === id ? [character] : []));
  t.mock.method(TeamRecord, 'find', filter => query(String(filter.userId) === id ? [team] : []));
  t.mock.method(GameLog, 'find', filter => query(String(filter.userId) === id ? [log] : []));
  t.mock.method(GameLog, 'findOne', filter => query(String(filter.userId) === id && String(filter._id) === runId ? log : null));
  t.mock.method(User, 'find', () => query([user]));
  assert.equal((await get(records, '/', null)).statusCode, 401);
  assert.deepEqual((await get(records, '/', other)).body.runs, []);
  assert.equal((await get(records, '/runs/:id', other)).statusCode, 404);
  const list = (await get(records, '/')).body;
  const detail = (await get(records, '/runs/:id')).body;
  assert.deepEqual(list.runs[0], detail.run);
  assert.equal(detail.run.engineVersion, log.engineVersion);
  assert.equal(detail.run.trustedOutcome, false);
  assert.equal(detail.run.lpAwarded, 150);
  assert.equal(detail.participants[0].assists, 2);
  assert.equal(list.totals.characters.totalAssists, detail.participants[0].assists);
  assert.equal(list.totals.teams.totalAssists, detail.participants[0].assists);
  assert.equal(list.totals.teams.gamesPlayed, 1);
  const publicRows = (await get(rankings, '/')).body;
  assert.equal(publicRows.wins[0].records.totalWins, list.totals.characters.totalWins);
  assert.equal(publicRows.points[0].lp, 150);
  assert.equal(publicRows.points[0].username, undefined);
  const empty = { countDocuments: () => 0, aggregate: () => [], exists: () => false };
  const load = createAchievementTotalsLoader({
    User: { findById: key => query(key === id ? user : null) },
    Character: { countDocuments: () => list.characters.length },
    TeamRecord: { aggregate: () => [{ teams: list.teams.length, wins: list.totals.teams.totalWins }] },
    GameLog: { countDocuments: ({ userId }) => userId === id ? list.runs.length : 0 },
    Post: empty, TwentyQuestionsRoom: empty, GamePlayRecord: empty, PrimitiveArchiveReward: empty,
  });
  const account = (await load(id)).totals;
  assert.equal(account.runs, 1);
  assert.equal(account.totalGames, account.runs);
  assert.equal(account.teamWins, account.totalWins);
  assert.equal(account.lp, publicRows.points[0].lp);
});

test('자격표는 후원과 규칙 변경을 허용하되 검증된 경쟁 전적을 만들지 않는다', () => {
  assert.equal(SIMULATION_RECORD_CASES.length, 9);
  assert.equal(SIMULATION_RECORD_CASES.filter(row => row.competitive || row.trustedOutcome).length, 0);
  assert.equal(SIMULATION_RECORD_CASES.filter(row => row.reward).length, 3);
  assert.equal(SIMULATION_RECORD_CASES.filter(row => row.personal && row.achievements).length, 4);
});
