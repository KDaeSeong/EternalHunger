import { getActorGrowthProgress, getGrowthRecipeWork } from '../_lib/growthPlanRuntime.js';
import { getInvItemId, inferEquipSlot } from '../_lib/inventoryRules.js';
import { getActorTeamId } from '../_lib/teamRuntime.js';
import { buildObserverRoster } from '../_lib/teamObserverRuntime.js';
import { formatClock } from '../_lib/simulationFormattingRuntime.js';
import { buildCreditSourceSummary } from '../_lib/runGainSummaries.js';

const slots = { weapon: '무기', head: '머리', clothes: '옷', arm: '팔', shoes: '신발' };
const amount = value => Number.isFinite(value) && value >= 0 ? value : 0;
const idOf = actor => String(actor?._id || actor?.id || '');
const secOf = event => event?.at?.sec ?? event?.atSec;

function equipmentReport(actor, items) {
  const progress = getActorGrowthProgress(actor, items);
  const inventory = Array.isArray(actor.inventory) ? actor.inventory : [];
  return Object.entries(slots).map(([slot, label]) => {
    const equipped = actor.equipped?.[slot];
    const worn = equipped && inventory.find(it => getInvItemId(it) === String(equipped));
    const target = progress.targets.find(it => inferEquipSlot(it) === slot);
    const pending = target && progress.remaining.includes(target);
    const issue = progress.goalIssues.find(row => row.slot === slot);
    const info = [equipped ? worn?.name || String(equipped) : '미착용'];
    if (issue) {
      const causes = { missing_target: '목록에서 찾을 수 없음', unavailable_target: '사용 불가', weapon_mismatch: '무기 불일치',
        slot_mismatch: '부위 불일치', not_equipment: '장비 아님' };
      info.push('지정 목표 ' + (causes[issue.reason] || '설정 확인 필요'));
    } else if (target) {
      info.push((pending ? '미확보 ' : '확보 ') + target.name);
      if (pending) {
        const work = getGrowthRecipeWork(actor, items, target._id, { targetIds: progress.targetIds });
        if (work.blocked === 'insufficient_credits') info.push('제작비 부족');
        if (work.blocked === 'inventory_full') info.push('가방 부족');
        if (work.missing.length) info.push('현재 부족 ' + work.missing.slice(0, 3).map(it => it.name + ' ×' + it.need).join(', '));
      }
    } else if (!equipped) info.push('확인 가능한 시작 목표 없음');
    return { slot, label, text: info.join(' · ') };
  });
}

function tradeReport(events, ids, members) {
  const own = events.filter(e => ids.has(String(e.who)));
  let crafts = 0, orders = 0, revives = 0, sales = 0;
  for (const e of events) {
    if (e.kind === 'revive' && e.paid) {
      if (Array.isArray(e.payments)) {
        for (const p of e.payments) if (ids.has(String(p.who))) revives += amount(p.amount);
      } else if (ids.has(String(e.who))) revives += amount(e.cost);
    }
    if (!ids.has(String(e.who))) continue;
    if (e.kind === 'craft' && e.receiptVersion === 1 && e.receivedQty === e.qty) crafts += amount(e.paidCost);
    if (e.kind === 'procurement' && e.outcome === 'completed') {
      orders += amount(e.paidCost);
      sales += amount(e.gainedCredits);
    }
  }
  return { crafts, orders, revives, sales, gains: buildCreditSourceSummary(own),
    remaining: members.reduce((sum, actor) => sum + amount(actor.simCredits), 0) };
}

// Placement is derived only from final exits. Mid-match deaths and pending
// revivals are not exits. An incomplete history must not invent a ranking.
export function watchedOutcome({ events = [], survivors, dead, observedTeamId, publicItems = [], zoneName = String }) {
  if (!events?.length) return null;
  const { team, teams, actors } = buildObserverRoster(survivors, dead, observedTeamId);
  if (!team) return null;
  const end = events.findLast(e => e.kind === 'match_end');
  if (!end) return null;
  const exits = new Map();
  const solo = teams.every(t => t.members.length === 1);
  const ids = new Set(team.members.map(idOf));
  let lastKill, lastLoss;
  for (const e of events) {
    if (e.kind === 'team_status') {
      if (e.status === 'eliminated') exits.set(e.teamId, e);
      else exits.delete(e.teamId);
    }
    if (e.kind === 'elimination') {
      if (ids.has(String(e.who))) lastKill = e;
      if (ids.has(String(e.victimId))) lastLoss = e;
    }
    if (solo && (e.kind === 'death' || e.kind === 'elimination')) {
      const victim = actors.get(String(e.kind === 'death' ? e.who : e.victimId));
      if (victim) exits.set(getActorTeamId(victim), e);
    }
    if (solo && e.kind === 'revive' && actors.has(String(e.who))) exits.delete(getActorTeamId(actors.get(String(e.who))));
  }
  const win = end.outcome !== 'no_survivors' && (team.id === end.winnerTeamId || (solo && ids.has(String(end.winnerId))));
  const exit = exits.get(team.id);
  const known = teams.every(t => t.alive || Number.isFinite(secOf(exits.get(t.id))));
  const ahead = teams.filter(t => t.alive || secOf(exits.get(t.id)) > secOf(exit)).length;
  const tied = teams.some(t => t.id !== team.id && secOf(exits.get(t.id)) === secOf(exit));
  const placement = win ? '우승' : !team.alive && exit && known && ahead
    ? (tied ? '공동 ' : '') + (ahead + 1) + '위' : !team.alive ? '최종 탈락' : '생존';
  const moment = win ? lastKill : lastLoss;
  const reason = !solo && exit ? (exit.reason === 'protection_expired' ? '전멸 보호 종료' : '복귀 가능한 대원 없음') : '';
  const describe = id => actors.get(String(id))?.name || '참가자';
  const detail = moment ? [formatClock(secOf(moment)), moment.zoneId && zoneName(moment.zoneId),
    describe(moment.who) + ' → ' + describe(moment.victimId), win ? '마지막 처치' : '마지막으로 당한 처치'].filter(Boolean).join(' · ') : '';
  const equipment = team.members.map(actor => ({ id: idOf(actor), name: actor.name, rows: equipmentReport(actor, publicItems || []) }));
  const gap = equipment.find(member => member.rows.some(row => row.text.includes('미확보')));
  const suggestion = gap ? gap.name + '의 목표 장비 한 부위를 바꿔 첫 제작 시점을 비교해 보세요.'
    : solo ? '전술 스킬 하나를 바꿔 발동 시점을 비교해 보세요.' : '같은 편성에서 팀 전술만 바꿔 합류와 교전 결과를 비교해 보세요.';
  return { title: (solo ? team.members[0].name : team.name) + ' · ' + placement,
    detail, reason, equipment, suggestion, credits: tradeReport(events, ids, team.members) };
}
