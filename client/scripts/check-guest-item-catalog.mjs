import './lib/register-simulation-modules.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import {
  GUEST_ITEM_CATALOG_SCHEMA_VERSION,
  OUTPUT_PATH,
  SOURCE_PATH,
  buildGuestItemCatalog,
  generateGuestItemCatalog,
} from './generate-guest-item-catalog.mjs';

const { loadGuestSimulationItemCatalog, buildGuestSimulationMap } = await import('../src/app/simulation/_lib/guestSimulationBootstrap.js');
const { inferEquipSlot } = await import('../src/app/simulation/_lib/inventoryRules.js');
const { createFieldResources, getFieldItemSourceZones } = await import('../src/app/simulation/_lib/fieldResourceRuntime.js');
const { getRuleset } = await import('../src/utils/rulesets.js');

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

await generateGuestItemCatalog({ check: true });

const generatedSource = await readFile(OUTPUT_PATH, 'utf8');
assert.doesNotMatch(generatedSource, /\brequire\s*\(/, 'Generated client catalog must not use CommonJS require.');
assert.doesNotMatch(generatedSource, /\bmongoose\b/i, 'Generated client catalog must not depend on Mongoose.');
assert.doesNotMatch(
  generatedSource,
  /(?:from|import\s*)\s*['"][^'"]*server[\\/]/i,
  'Generated client catalog must not import server modules.',
);

const generatedModule = await import(`${pathToFileURL(OUTPUT_PATH).href}?check=${Date.now()}`);
const items = generatedModule.GUEST_ITEM_CATALOG;
const metadata = generatedModule.GUEST_ITEM_CATALOG_META;
const expected = buildGuestItemCatalog(await readFile(SOURCE_PATH));

assert.equal(metadata.schemaVersion, GUEST_ITEM_CATALOG_SCHEMA_VERSION, 'Catalog schema version must match the generator.');
assert.deepEqual(metadata, expected.metadata, 'Generated metadata must match the current server source.');
assert.deepEqual(items, expected.items, 'Generated catalog data must be a deterministic source transformation.');
assert.equal(items.length, metadata.itemCount, 'Catalog item count metadata must be exact.');
assert.equal(items.length, 774, 'Version 1.1.0 pins the server-effective 774-item seed.');
assert.equal(items.filter((item) => item.recipe.ingredients.length).length, 644);
const restoredRecipes = {
  'namu:창:죽창': ['namu:창:단창', 'namu:material:나뭇가지'],
  'namu:창:파이크': ['namu:창:단창', 'namu:material:고철'],
  'namu:석궁:저격궁': ['namu:석궁:크로스보우', 'namu:material:레이저 포인터'],
  'namu:석궁:헤비 크로스보우': ['namu:석궁:쇠뇌', 'namu:material:고철'],
  'namu:아르카나:거울구슬': ['namu:아르카나:유리구슬', 'namu:material:오일'],
  'namu:아르카나:얼음구슬': ['namu:아르카나:유리구슬', 'namu:material:얼음'],
  'namu:활:목궁': ['namu:활:양궁', 'namu:material:피아노선'],
  'namu:활:컴포지트 보우': ['namu:활:목궁', 'namu:material:못'],
  'namu:양손검:바스타드 소드': ['namu:양손검:장검', 'namu:material:고철'],
  'namu:양손검:보검': ['namu:양손검:장검', 'namu:material:원석'],
};
for (const [key, ingredientKeys] of Object.entries(restoredRecipes)) {
  const recipe = items.find((item) => item._id === key)?.recipe;
  assert.deepEqual(recipe?.ingredients.map(({ itemId, qty }) => [itemId, qty]).sort(),
    ingredientKeys.map((itemId) => [itemId, 1]).sort(), `Restored recipe must remain obtainable: ${key}`);
}
assert.ok(items.every((item) => item.itemKey.startsWith('namu:')), 'Legacy core rows must not leak into guest matches.');
assert.equal(sha256(Buffer.from(JSON.stringify(items), 'utf8')), metadata.catalogSha256, 'Catalog content hash must match.');

const ids = items.map((item) => String(item?._id || ''));
const idSet = new Set(ids);
assert.equal(idSet.size, items.length, 'Generated item IDs must be unique.');
assert.ok(items.every((item) => item._id && item._id === item.itemKey), 'Every generated item must use its stable key as _id and itemKey.');

let recipeReferenceCount = 0;
let upgradeReferenceCount = 0;
for (const item of items) {
  const ingredients = Array.isArray(item?.recipe?.ingredients) ? item.recipe.ingredients : [];
  for (const ingredient of ingredients) {
    recipeReferenceCount += 1;
    assert.ok(idSet.has(String(ingredient?.itemId || '')), `Missing recipe reference: ${item._id} -> ${ingredient?.itemId}`);
    assert.ok(Number.isInteger(ingredient?.qty) && ingredient.qty > 0, `Invalid recipe quantity: ${item._id}`);
  }
  for (const upgradeItemKey of Array.isArray(item?.upgradeItemKeys) ? item.upgradeItemKeys : []) {
    upgradeReferenceCount += 1;
    assert.ok(idSet.has(String(upgradeItemKey || '')), `Missing upgrade reference: ${item._id} -> ${upgradeItemKey}`);
  }
}

assert.equal(recipeReferenceCount, metadata.recipeReferenceCount, 'Recipe reference count metadata must be exact.');
assert.equal(upgradeReferenceCount, metadata.upgradeReferenceCount, 'Upgrade reference count metadata must be exact.');

// 원본과 생성본이 함께 잘못되어도 조합식 순환과 재료 출처 누락을 찾는다.
const byKey = new Map(items.map(item => [item._id, item]));
const needed = new Set(), visited = new Set(), path = new Set(), weapons = new Set();
function visit(item) {
  const key = item._id;
  if (visited.has(key)) return;
  assert.ok(!path.has(key), `순환 조합식 ${[...path, key].join(' → ')}`);
  path.add(key);
  for (const row of item.recipe.ingredients) {
    needed.add(row.itemId);
    visit(byKey.get(row.itemId));
  }
  path.delete(key);
  visited.add(key);
}
for (const item of items) {
  visit(item);
  for (const cost of [item.value, item.baseCreditValue, item.droneCreditsCost, item.recipe.creditsCost]) {
    assert.ok(Number.isFinite(cost) && cost >= 0, `잘못된 가격 ${item._id}`);
  }
  assert.ok(Number.isInteger(item.recipe.resultQty) && item.recipe.resultQty > 0);
  if (item.type === '무기') {
    assert.ok(item.weaponType, item._id);
    assert.equal(inferEquipSlot(item), 'weapon', item._id);
    if (!item.equipSlot) assert.ok(item.tags.includes('coverage_seed'), item._id);
    weapons.add(item.weaponType);
  } else if (item.type === '방어구') {
    assert.ok(['head', 'clothes', 'arm', 'shoes'].includes(inferEquipSlot(item)), item._id);
  }
}
const map = buildGuestSimulationMap();
const zones = new Set(map.zones.map(row => row.zoneId));
const sourceNames = new Set([...zones, ...map.zones.map(row => row.name)]);
for (const item of items) for (const source of item.spawnZones || []) {
  if (sourceNames.has(source)) continue;
  // 수집 원문 armor_shoes.code도 ‘창개’다. 임의로 창고로 연결하지 않는다.
  assert.ok(item._id === 'namu:shoes:슬리퍼' && source === '창개', `알 수 없는 발견 장소 ${item._id} → ${source}`);
  assert.ok(getFieldItemSourceZones(item, map).length > 0, '잘못된 장소만 남은 품목');
}
for (const crate of map.itemCrates || []) {
  assert.ok(zones.has(crate.zoneId), `상자 지역 누락 ${crate.zoneId}`);
  for (const row of crate.lootTable || []) {
    assert.ok(idSet.has(row.itemId), `상자 품목 누락 ${row.itemId}`);
    assert.ok(Number.isFinite(row.weight ?? 1) && (row.weight ?? 1) >= 0, `상자 가중치 오류 ${row.itemId}`);
  }
}
// 손님 기본 지도에는 별도 상자 목록이 없어 양수·제외·가중치 0을 분리 검증한다.
const [open, denied, empty] = [...zones];
const probe = { _id: 'fixture:crate-source', name: '상자 공급지 확인용' };
const crateMap = { ...map, crateAllowDeny: { [denied]: ['food'] },
  itemCrates: [open, denied, empty].map(zoneId => ({ zoneId, crateType: 'food',
    lootTable: [{ itemId: probe._id, weight: zoneId === empty ? 0 : 1 }] })) };
assert.deepEqual(getFieldItemSourceZones(probe, crateMap), [open]);
const resources = createFieldResources(map, items, getRuleset('ER_S11'));
const field = new Set(Object.values(resources.byZone).flatMap(stock =>
  Object.keys(stock).filter(key => stock[key].remaining > 0)));
const special = new Set(['진홍의 샤드', '새벽빛 샤드', 'VF 혈액 샘플', '미스릴', '생명의 나무', '운석']
  .map(name => 'namu:material:' + name));
// 일반 필드 재고만으로 공급을 증명할 수 없는 비특수 원료. 지급이나 가상의 경로를 만들지 않는다.
const outsideField = new Set(['namu:head:만개하는 선율', 'namu:consumable:망원 카메라',
  'namu:consumable:모닥불', 'namu:consumable:연어', 'namu:consumable:트러플', 'namu:consumable:호박 고구마']);
const raw = [...needed].filter(key => !byKey.get(key).recipe.ingredients.length);
const indirect = raw.filter(key => !field.has(key));
for (const key of indirect) assert.ok(special.has(key) || outsideField.has(key), `재료 출처 확인 필요 ${key}`);
assert.equal(visited.size, items.length);

const variants = items.filter((item) => item.tier >= 6 && /[-\s]+(진홍|새벽)$/.test(item.name));
assert.ok(variants.length > 0, 'Shard variant fixtures must exist.');
for (const variant of variants) {
  const shardName = variant.name.endsWith('진홍') ? '진홍의 샤드' : '새벽빛 샤드';
  assert.equal(variant.recipe.ingredients.length, 2);
  assert.ok(variant.recipe.ingredients.some((ingredient) => ingredient.itemId === `namu:material:${shardName}`));
}
const firstRunItems = await loadGuestSimulationItemCatalog();
firstRunItems[0].name = 'mutated';
firstRunItems[0].tags.push('mutated');
const secondRunItems = await loadGuestSimulationItemCatalog();
assert.deepEqual(secondRunItems, items, 'Each match must receive isolated catalog data.');

console.log(JSON.stringify({
  schemaVersion: metadata.schemaVersion,
  sourceSha256: metadata.sourceSha256,
  catalogSha256: metadata.catalogSha256,
  itemCount: items.length,
  recipeReferenceCount,
  upgradeReferenceCount,
  weaponTypes: weapons.size,
  requiredLeaves: raw.length,
  fieldLeaves: raw.length - indirect.length,
  specialLeaves: indirect.filter(key => special.has(key)).length,
  outsideField: indirect.filter(key => !special.has(key)),
  deterministic: true,
  clientOnly: true,
}, null, 2));
