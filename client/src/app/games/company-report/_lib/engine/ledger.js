import {
  LEDGER_RESTORE_MODES, LEDGER_RESTORE_TABLES, LEDGER_TABLE_PARENT_DEPENDENCIES,
} from '../companyReportData.js';
import {
  createNewState, inventoryWithOrderReservations, normalizeState, normalizeOperatingExpensePeriod,
  normalizeGlobalState, normalizeDebtState, normalizeCapitalMarketState,
} from '../companyReportState.js';
import { formatMoney, simpleChecksum, addLog } from './calendar.js';

export function createLedgerSnapshotAction(state) {
  const current = normalizeState(state);
  const payload = snapshotPayload(current);
  const checksum = simpleChecksum(JSON.stringify(payload));
  const snapshot = {
    id: `SNAP-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    label: `${current.company.year}-${String(current.company.month).padStart(2, '0')} 원장 스냅샷`,
    checksum,
    manifestChecksum: ledgerManifestChecksum(payload, LEDGER_RESTORE_TABLES),
    operatingExpenseChecksum: simpleChecksum(JSON.stringify(payload.operatingExpensePeriod)),
    debtStateChecksum: simpleChecksum(JSON.stringify(debtSnapshotPayload(payload.capitalMarket))),
    rowCount: ledgerRowCount(current),
    payload,
  };
  return addLog({
    ...current,
    ledgerSnapshots: [snapshot, ...current.ledgerSnapshots].slice(0, 8),
  }, `${snapshot.label}을 생성했습니다. checksum ${checksum}.`);
}

export function restoreLatestSnapshotAction(state) {
  const current = normalizeState(state);
  const snapshot = current.ledgerSnapshots[0];
  if (!snapshot?.payload) return addLog(current, '복원할 원장 스냅샷이 없습니다.');
  if (!validOperatingExpenseSnapshot(snapshot)) return addLog(current, '복원 차단: 스냅샷의 지급비용 집계가 손상되어 복원할 수 없습니다.');
  if (!validDebtSnapshot(snapshot)) return addLog(current, '복원 차단: 스냅샷의 부채·원금 상환 기록이 손상되어 복원할 수 없습니다.');
  const restored = normalizeState({
    ...current,
    ...snapshot.payload,
    cashFlowPeriod: snapshot.payload.cashFlowPeriod ?? null,
    operatingExpensePeriod: snapshot.payload.operatingExpensePeriod ?? null,
    capitalMarket: { ...snapshot.payload.capitalMarket, ...normalizeDebtState(snapshot.payload.capitalMarket) },
    ledgerSnapshots: current.ledgerSnapshots,
    restoreHistory: current.restoreHistory,
  });
  return addLog(restored, `${snapshot.label} 기준으로 원장 상태를 복원했습니다.`);
}

export function dryRunLedgerRestoreAction(state, restoreMode = 'FULL_LEDGER', tablesText = '') {
  const current = normalizeState(state);
  const plan = ledgerRestorePlan(current, restoreMode, tablesText);
  const historyItem = {
    id: `DRY-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    type: 'DRY_RUN',
    restoreMode: plan.restoreMode,
    status: plan.dryRunStatus,
    targetTableCount: plan.targetTables.length,
    deleteOrder: plan.deleteOrder,
    insertOrder: plan.insertOrder,
    cycleDetected: plan.cycleDetected,
    message: plan.message,
    checksum: plan.snapshotChecksum,
  };
  return addLog({
    ...current,
    restoreHistory: [historyItem, ...current.restoreHistory].slice(0, 12),
  }, `원장 복원 dry-run: ${plan.dryRunStatus} / ${plan.message}`);
}

export function restoreLedgerSnapshotAction(state, restoreMode = 'FULL_LEDGER', tablesText = '') {
  const current = normalizeState(state);
  const snapshot = current.ledgerSnapshots[0];
  if (!snapshot?.payload) return addLog(current, '복원할 원장 스냅샷이 없습니다.');
  const plan = ledgerRestorePlan(current, restoreMode, tablesText);
  if (!plan.restorable) return addLog(current, `물리 복원 차단: ${plan.message}`);

  const payload = snapshot.payload;
  const targetTableNames = new Set(plan.targetTables.map((row) => row.tableName));
  const restoredPayload = restoreMode !== 'SELECTED_TABLES'
    ? payload
    : LEDGER_RESTORE_TABLES.reduce((next, table) => {
      if (!targetTableNames.has(table.tableName)) return next;
      return setPathValue(next, table.key, cloneValue(getPathValue(payload, table.key)));
    }, {});

  const restored = normalizeState({
    ...current,
    ...restoredPayload,
    cashFlowPeriod: targetTableNames.has('company_info')
      ? payload.cashFlowPeriod ?? null
      : current.cashFlowPeriod,
    operatingExpensePeriod: targetTableNames.has('company_info')
      ? normalizeOperatingExpensePeriod(payload.operatingExpensePeriod, payload.company || current.company, payload.capitalMarket?.disclosures)
      : current.operatingExpensePeriod,
    global: {
      ...current.global,
      ...(restoredPayload.global || {}),
    },
    capitalMarket: {
      ...current.capitalMarket,
      ...(restoredPayload.capitalMarket || {}),
      // Cash and debt must return to the same ledger point. Missing legacy
      // repayment history is empty, not a reason to retain newer repayments.
      ...(targetTableNames.has('company_info') ? normalizeDebtState(payload.capitalMarket) : {}),
    },
    ledgerSnapshots: current.ledgerSnapshots,
    restoreHistory: current.restoreHistory,
    reportBookmarks: current.reportBookmarks,
    exportHistory: current.exportHistory,
  });
  const afterPlan = ledgerRestorePlan(restored, restoreMode, tablesText);
  const historyItem = {
    id: `RST-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    type: 'RESTORE',
    restoreMode: plan.restoreMode,
    status: afterPlan.afterDiffStatus === 'MATCH' ? 'SUCCESS' : 'CHECK',
    physicalRestore: restoreMode !== 'CORE_STATE',
    dryRunPassed: plan.dryRunStatus === 'READY',
    beforeDiffStatus: plan.beforeDiffStatus,
    afterDiffStatus: afterPlan.afterDiffStatus,
    targetTableCount: plan.targetTables.length,
    deletedRowCount: plan.deletedRowCount,
    insertedRowCount: plan.insertedRowCount,
    deleteOrder: plan.deleteOrder,
    insertOrder: plan.insertOrder,
    cycleDetected: plan.cycleDetected,
    checksum: plan.snapshotChecksum,
  };
  return addLog({
    ...restored,
    restoreHistory: [historyItem, ...current.restoreHistory].slice(0, 12),
  }, `${plan.restoreModeLabel} 완료. 대상 ${plan.targetTables.length}개 테이블, ${plan.insertedRowCount} rows 복원.`);
}

export function ledgerDiffRows(state) {
  const current = normalizeState(state);
  const snapshot = current.ledgerSnapshots[0];
  if (!snapshot?.payload) return [];
  const before = ledgerComparableSummary(snapshot.payload);
  const after = ledgerComparableSummary(snapshotPayload(current));
  return [
    textDiffRow('월', before.period, after.period),
    moneyDiffRow('현금', before.cashKrw, after.cashKrw),
    moneyDiffRow('상장 부채', before.debtKrw, after.debtKrw),
    numberDiffRow('원금 상환', before.debtRepaymentCount, after.debtRepaymentCount, '건'),
    moneyDiffRow('재고 장부', before.inventoryAmount, after.inventoryAmount),
    moneyDiffRow('채권 잔액', before.receivableAmount, after.receivableAmount),
    moneyDiffRow('외화채권', before.foreignReceivableAmount, after.foreignReceivableAmount),
    moneyDiffRow('시가총액', before.marketCapKrw, after.marketCapKrw),
    numberDiffRow('주문', before.orderCount, after.orderCount, '건'),
    numberDiffRow('출고 주문', before.shippedOrders, after.shippedOrders, '건'),
    numberDiffRow('미수 채권', before.openReceivables, after.openReceivables, '건'),
    numberDiffRow('VAT 납부', before.vatPaymentCount, after.vatPaymentCount, '건'),
    moneyDiffRow('재고 손상 순액', before.inventoryWriteDownAmount, after.inventoryWriteDownAmount),
    numberDiffRow('수출 결과', before.exportResultCount, after.exportResultCount, '건'),
    numberDiffRow('수입 결과', before.importResultCount, after.importResultCount, '건'),
    numberDiffRow('결산', before.settlementCount, after.settlementCount, '건'),
    numberDiffRow('평판', before.reputation, after.reputation),
    numberDiffRow('팬덤', before.fanBase, after.fanBase, '명'),
    numberDiffRow('투자자 신뢰', before.investorTrust, after.investorTrust),
    numberDiffRow('공시위험', before.disclosureRisk, after.disclosureRisk),
  ];
}

export function ledgerRestorePlan(state, restoreMode = 'FULL_LEDGER', tablesText = '') {
  const current = normalizeState(state);
  const snapshot = current.ledgerSnapshots[0];
  const mode = LEDGER_RESTORE_MODES.some((item) => item.id === restoreMode) ? restoreMode : 'FULL_LEDGER';
  const modeLabel = LEDGER_RESTORE_MODES.find((item) => item.id === mode)?.label || mode;
  if (!snapshot?.payload) {
    return {
      restoreMode: mode,
      restoreModeLabel: modeLabel,
      dryRunStatus: 'BLOCKED',
      restorable: false,
      physicalRestore: mode !== 'CORE_STATE',
      beforeDiffStatus: 'NO_SNAPSHOT',
      afterDiffStatus: 'NO_SNAPSHOT',
      message: '복원할 스냅샷이 없습니다.',
      warnings: ['먼저 원장 스냅샷을 생성하세요.'],
      targetTables: [],
      deleteOrder: [],
      insertOrder: [],
      cycleDetected: false,
      missingDependencies: [],
      tableDiffs: [],
      deletedRowCount: 0,
      insertedRowCount: 0,
      snapshotChecksum: '',
      recalculatedSnapshotChecksum: '',
      currentChecksum: '',
    };
  }

  const selection = resolveRestoreTables(mode, tablesText);
  const snapshotChecksum = snapshot.manifestChecksum || snapshot.checksum || simpleChecksum(JSON.stringify(snapshot.payload || {}));
  const fullManifestChecksum = ledgerManifestChecksum(snapshot.payload, LEDGER_RESTORE_TABLES);
  const snapshotChecksumValid = snapshot.manifestChecksum ? snapshot.manifestChecksum === fullManifestChecksum : true;
  const operatingExpenseChecksumValid = validOperatingExpenseSnapshot(snapshot);
  const debtStateChecksumValid = validDebtSnapshot(snapshot);
  const debtStateChanged = selection.tables.some((table) => table.tableName === 'company_info')
    && JSON.stringify(debtSnapshotPayload(snapshot.payload.capitalMarket)) !== JSON.stringify(debtSnapshotPayload(current.capitalMarket));
  const operatingExpenseChanged = selection.tables.some((table) => table.tableName === 'company_info')
    && snapshot.payload.operatingExpensePeriod
    && JSON.stringify(snapshot.payload.operatingExpensePeriod) !== JSON.stringify(current.operatingExpensePeriod);
  const currentPayload = snapshotPayload(current);
  // Keep the original checksum check above. Compare derived reservations using
  // the orders that will actually be present after this selection is restored.
  const restoreOrders = selection.tables.some(table => table.key === 'orders') ? snapshot.payload.orders : current.orders;
  const restorePayload = snapshot.payload.inventory ? { ...snapshot.payload,
    inventory: inventoryWithOrderReservations(snapshot.payload.inventory, restoreOrders ?? []) } : snapshot.payload;
  const recalculatedSnapshotChecksum = ledgerManifestChecksum(restorePayload, selection.tables);
  const currentChecksum = ledgerManifestChecksum(currentPayload, selection.tables);
  const tableDiffs = selection.tables.map((table) => tableDiffFor(restorePayload, currentPayload, table));
  const changedCount = tableDiffs.filter((row) => row.diffStatus !== 'MATCH').length;
  const restoreOrder = buildLedgerRestoreOrder(selection.tables);
  const warnings = [
    ...selection.warnings,
    ...(!snapshotChecksumValid ? ['스냅샷 manifest checksum이 전체 row JSON 재계산값과 다릅니다.'] : []),
    ...(!operatingExpenseChecksumValid ? ['스냅샷의 지급비용 집계가 손상되어 복원할 수 없습니다.'] : []),
    ...(!debtStateChecksumValid ? ['스냅샷의 부채·원금 상환 기록이 손상되어 복원할 수 없습니다.'] : []),
    ...(debtStateChanged ? ['부채 잔액·원금 상환 기록을 현금과 함께 복원합니다.'] : []),
    ...(operatingExpenseChanged ? ['월간 지급비용 집계가 스냅샷과 다릅니다.'] : []),
    ...(restoreOrder.cycleDetected ? ['FK 의존성 그래프에 순환이 감지되어 자동 물리 복원 전 별도 검토가 필요합니다.'] : []),
    ...restoreOrder.missingDependencies.map((entry) => `${entry.tableName} 복원 시 부모 테이블 ${entry.missing.join(', ')}이(가) 선택되지 않았습니다.`),
    ...(changedCount ? [`현재 원장과 스냅샷 사이에 ${changedCount}개 테이블 차이가 있습니다.`] : operatingExpenseChanged || debtStateChanged ? [] : ['현재 원장과 선택 스냅샷이 이미 일치합니다.']),
  ];
  const blocked = Boolean(selection.blocked || !snapshotChecksumValid || !operatingExpenseChecksumValid || !debtStateChecksumValid || restoreOrder.cycleDetected);
  const changed = changedCount > 0 || Boolean(operatingExpenseChanged) || debtStateChanged;
  const deletedRowCount = tableDiffs.reduce((sum, row) => sum + row.currentRowCount, 0);
  const insertedRowCount = tableDiffs.reduce((sum, row) => sum + row.snapshotRowCount, 0);
  return {
    restoreMode: mode,
    restoreModeLabel: modeLabel,
    dryRunStatus: blocked ? 'BLOCKED' : 'READY',
    restorable: !blocked,
    physicalRestore: mode !== 'CORE_STATE',
    beforeDiffStatus: changed ? 'DIFF' : 'MATCH',
    afterDiffStatus: changed ? 'PENDING_RESTORE' : 'MATCH',
    message: blocked
      ? selection.message || '복원 검증에 실패했습니다.'
      : `${modeLabel} dry-run 준비 완료. 삭제 ${deletedRowCount} rows / 삽입 ${insertedRowCount} rows 예정.`,
    warnings,
    targetTables: selection.tables.map((table) => ({
      tableName: table.tableName,
      label: table.label,
      snapshotRowCount: tableRows(snapshot.payload, table).length,
      currentRowCount: tableRows(snapshotPayload(current), table).length,
    })),
    deleteOrder: restoreOrder.deleteOrder,
    insertOrder: restoreOrder.insertOrder,
    cycleDetected: restoreOrder.cycleDetected,
    missingDependencies: restoreOrder.missingDependencies,
    tableDiffs,
    deletedRowCount,
    insertedRowCount,
    snapshotChecksum,
    recalculatedSnapshotChecksum,
    currentChecksum,
  };
}

function validOperatingExpenseSnapshot(snapshot) {
  if (!Object.hasOwn(snapshot, 'operatingExpenseChecksum')) return true;
  return typeof snapshot.operatingExpenseChecksum === 'string'
    && snapshot.operatingExpenseChecksum === simpleChecksum(JSON.stringify(snapshot.payload?.operatingExpensePeriod ?? null));
}

function debtSnapshotPayload(capitalMarket) {
  return {
    debtKrw: capitalMarket?.debtKrw ?? 0,
    debtRepayments: capitalMarket?.debtRepayments ?? [],
    nextDebtRepaymentNo: capitalMarket?.nextDebtRepaymentNo ?? 1,
  };
}

function validDebtSnapshot(snapshot) {
  if (!Object.hasOwn(snapshot, 'debtStateChecksum')) {
    const capital = snapshot.payload?.capitalMarket || {};
    return !Object.hasOwn(capital, 'debtRepayments') && !Object.hasOwn(capital, 'nextDebtRepaymentNo');
  }
  return typeof snapshot.debtStateChecksum === 'string'
    && snapshot.debtStateChecksum === simpleChecksum(JSON.stringify(debtSnapshotPayload(snapshot.payload?.capitalMarket)));
}

function snapshotPayload(state) {
  return {
    company: { ...state.company },
    cashFlowPeriod: { ...state.cashFlowPeriod },
    operatingExpensePeriod: { ...state.operatingExpensePeriod },
    inventory: JSON.parse(JSON.stringify(state.inventory)),
    orders: JSON.parse(JSON.stringify(state.orders)),
    receivables: JSON.parse(JSON.stringify(state.receivables)),
    vatPayments: JSON.parse(JSON.stringify(state.vatPayments || [])),
    inventoryValuations: JSON.parse(JSON.stringify(state.inventoryValuations || [])),
    inventoryWriteDowns: JSON.parse(JSON.stringify(state.inventoryWriteDowns || [])),
    settlements: JSON.parse(JSON.stringify(state.settlements)),
    global: JSON.parse(JSON.stringify(state.global)),
    capitalMarket: JSON.parse(JSON.stringify(state.capitalMarket)),
    nextOrderNo: state.nextOrderNo,
    nextReceivableNo: state.nextReceivableNo,
  };
}

function ledgerComparableSummary(payload) {
  const inventoryEntries = Object.values(payload.inventory || {});
  const receivableEntries = Object.values(payload.receivables || {});
  const orderEntries = Object.values(payload.orders || {});
  const vatPaymentEntries = Object.values(payload.vatPayments || {});
  const inventoryWriteDownEntries = Object.values(payload.inventoryWriteDowns || {});
  const company = payload.company || {};
  const global = normalizeGlobalState(payload.global, createNewState().global);
  const capitalMarket = normalizeCapitalMarketState(payload.capitalMarket, createNewState().capitalMarket);
  const foreignReceivableAmount = global.foreignReceivables.reduce((sum, row) => sum + Math.max(0, Number(row.amountKrw || 0) - Number(row.collectedKrw || 0)), 0);
  const marketCapKrw = Number(capitalMarket.sharePrice || 0) * Number(capitalMarket.sharesOutstanding || 0);
  return {
    period: `${company.year || '-'}-${String(company.month || 0).padStart(2, '0')}`,
    cashKrw: Number(company.cashKrw || 0),
    debtKrw: capitalMarket.debtKrw,
    debtRepaymentCount: capitalMarket.debtRepayments.length,
    inventoryAmount: inventoryEntries.reduce((sum, row) => sum + Number(row.onHand || 0) * Number(row.avgCost || 0), 0),
    receivableAmount: receivableEntries.reduce((sum, row) => sum + Math.max(0, Number(row.amount || 0) - Number(row.collected || 0)), 0),
    foreignReceivableAmount,
    marketCapKrw,
    orderCount: orderEntries.length,
    shippedOrders: orderEntries.filter((row) => row.status === 'SHIPPED' || row.status === 'COMPLETED').length,
    openReceivables: receivableEntries.filter((row) => Math.max(0, Number(row.amount || 0) - Number(row.collected || 0)) > 0).length,
    exportResultCount: global.exportResults.length,
    importResultCount: global.importResults.length,
    settlementCount: Array.isArray(payload.settlements) ? payload.settlements.length : 0,
    vatPaymentCount: vatPaymentEntries.length,
    inventoryWriteDownAmount: inventoryWriteDownEntries.reduce((sum, row) => sum + Number(row.netEffectAmount || 0), 0),
    reputation: Number(company.reputation || 0),
    fanBase: Number(company.fanBase || 0),
    investorTrust: Number(capitalMarket.investorTrust || 0),
    disclosureRisk: Number(capitalMarket.disclosureRisk || 0),
  };
}

function resolveRestoreTables(restoreMode, tablesText = '') {
  if (restoreMode !== 'SELECTED_TABLES') return { tables: LEDGER_RESTORE_TABLES, warnings: [], blocked: false, message: '' };
  const requested = String(tablesText || '')
    .split(/[,\n]/)
    .map((value) => value.trim())
    .filter(Boolean);
  if (!requested.length) {
    return {
      tables: [],
      warnings: ['선택 테이블 복원은 최소 1개 이상의 테이블명을 입력해야 합니다.'],
      blocked: true,
      message: '선택된 복원 테이블이 없습니다.',
    };
  }
  const tableByName = new Map(LEDGER_RESTORE_TABLES.map((table) => [table.tableName, table]));
  const missing = requested.filter((name) => !tableByName.has(name));
  const tables = requested.map((name) => tableByName.get(name)).filter(Boolean);
  return {
    tables,
    warnings: missing.length ? [`스냅샷 복원 대상이 아닌 테이블: ${missing.join(', ')}`] : [],
    blocked: Boolean(missing.length),
    message: missing.length ? '지원하지 않는 테이블이 포함되어 있습니다.' : '',
  };
}

function buildLedgerRestoreOrder(tables) {
  const selectedNames = tables.map((table) => table.tableName);
  const selected = new Set(selectedNames);
  const availableTables = new Set(LEDGER_RESTORE_TABLES.map((table) => table.tableName));
  const parentDependencies = new Map();
  const missingDependencies = [];

  selectedNames.forEach((tableName) => {
    const parents = (LEDGER_TABLE_PARENT_DEPENDENCIES[tableName] || []).filter((parent) => availableTables.has(parent));
    const selectedParents = parents.filter((parent) => selected.has(parent));
    const missing = parents.filter((parent) => !selected.has(parent));
    parentDependencies.set(tableName, selectedParents);
    if (missing.length) missingDependencies.push({ tableName, missing });
  });

  const insertOrder = [];
  const visiting = new Set();
  const visited = new Set();
  let cycleDetected = false;

  const visit = (tableName) => {
    if (visited.has(tableName)) return;
    if (visiting.has(tableName)) {
      cycleDetected = true;
      return;
    }
    visiting.add(tableName);
    (parentDependencies.get(tableName) || []).forEach(visit);
    visiting.delete(tableName);
    visited.add(tableName);
    if (!insertOrder.includes(tableName)) insertOrder.push(tableName);
  };

  selectedNames.forEach(visit);

  const stableInsertOrder = cycleDetected ? selectedNames : insertOrder;
  return {
    insertOrder: stableInsertOrder,
    deleteOrder: [...stableInsertOrder].reverse(),
    cycleDetected,
    missingDependencies,
  };
}

function getPathValue(source, path) {
  return String(path || '').split('.').reduce((current, key) => (current == null ? undefined : current[key]), source);
}

function setPathValue(source, path, value) {
  const keys = String(path || '').split('.').filter(Boolean);
  if (!keys.length) return source;
  const next = { ...source };
  let cursor = next;
  keys.forEach((key, index) => {
    if (index === keys.length - 1) {
      cursor[key] = value;
      return;
    }
    cursor[key] = { ...(cursor[key] || {}) };
    cursor = cursor[key];
  });
  return next;
}

function cloneValue(value) {
  return JSON.parse(JSON.stringify(value ?? null));
}

function tableRows(payload, table) {
  const value = getPathValue(payload, table.key);
  if (table.kind === 'object') return value && typeof value === 'object' ? [{ _pk: table.tableName, ...value }] : [];
  if (table.kind === 'objectMap') {
    return Object.entries(value || {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, row]) => ({ _pk: key, ...(row || {}) }));
  }
  if (Array.isArray(value)) return value.map((row, index) => ({ _pk: row?.id || row?.no || row?.yearMonth || String(index), ...(row || {}) }));
  return [];
}

function rowKey(row) {
  return String(row?._pk || row?.id || row?.no || JSON.stringify(row));
}

function rowChecksum(row) {
  return simpleChecksum(JSON.stringify(row));
}

function tableChecksum(payload, table) {
  const rows = tableRows(payload, table);
  return simpleChecksum(rows.map((row) => `${rowKey(row)}:${rowChecksum(row)}`).join('\n'));
}

function ledgerManifestChecksum(payload, tables = LEDGER_RESTORE_TABLES) {
  return simpleChecksum(tables.map((table) => `${table.tableName}:${tableRows(payload, table).length}:${tableChecksum(payload, table)}`).join('\n'));
}

function tableDiffFor(snapshotPayloadValue, currentPayloadValue, table) {
  const snapshotRows = tableRows(snapshotPayloadValue, table);
  const currentRows = tableRows(currentPayloadValue, table);
  const currentByKey = new Map(currentRows.map((row) => [rowKey(row), rowChecksum(row)]));
  const snapshotByKey = new Map(snapshotRows.map((row) => [rowKey(row), rowChecksum(row)]));
  let missingInCurrentCount = 0;
  let changedRowCount = 0;
  snapshotByKey.forEach((checksum, key) => {
    if (!currentByKey.has(key)) {
      missingInCurrentCount += 1;
      return;
    }
    if (currentByKey.get(key) !== checksum) changedRowCount += 1;
  });
  let extraInCurrentCount = 0;
  currentByKey.forEach((_, key) => {
    if (!snapshotByKey.has(key)) extraInCurrentCount += 1;
  });
  const diffStatus = missingInCurrentCount || extraInCurrentCount || changedRowCount ? 'DIFF' : 'MATCH';
  return {
    tableName: table.tableName,
    label: table.label,
    snapshotRowCount: snapshotRows.length,
    currentRowCount: currentRows.length,
    missingInCurrentCount,
    extraInCurrentCount,
    changedRowCount,
    snapshotChecksum: tableChecksum(snapshotPayloadValue, table),
    currentChecksum: tableChecksum(currentPayloadValue, table),
    diffStatus,
  };
}

function ledgerRowCount(state) {
  return currentArrayCount(state.orders)
    + currentArrayCount(state.receivables)
    + currentArrayCount(state.vatPayments)
    + currentArrayCount(state.inventoryValuations)
    + currentArrayCount(state.inventoryWriteDowns)
    + Object.keys(state.inventory || {}).length
    + currentArrayCount(state.settlements)
    + currentArrayCount(state.global?.exportPlans)
    + currentArrayCount(state.global?.importPlans)
    + currentArrayCount(state.global?.exportResults)
    + currentArrayCount(state.global?.importResults)
    + currentArrayCount(state.global?.foreignReceivables)
    + currentArrayCount(state.global?.hedgeContracts)
    + currentArrayCount(state.capitalMarket?.disclosures)
    + currentArrayCount(state.capitalMarket?.dividends)
    + currentArrayCount(state.capitalMarket?.financingPlans)
    + currentArrayCount(state.capitalMarket?.stockHistory)
    + 1;
}

function currentArrayCount(value) {
  return Array.isArray(value) ? value.length : 0;
}

function moneyDiffRow(label, before, after) {
  const delta = Number(after || 0) - Number(before || 0);
  return {
    label,
    before: formatMoney(before),
    after: formatMoney(after),
    deltaValue: delta,
    deltaText: `${delta >= 0 ? '+' : ''}${formatMoney(delta)}`,
  };
}

function numberDiffRow(label, before, after, suffix = '') {
  const delta = Number(after || 0) - Number(before || 0);
  const format = (value) => `${Math.round(Number(value || 0)).toLocaleString('ko-KR')}${suffix}`;
  return {
    label,
    before: format(before),
    after: format(after),
    deltaValue: delta,
    deltaText: `${delta >= 0 ? '+' : ''}${format(delta)}`,
  };
}

function textDiffRow(label, before, after) {
  return {
    label,
    before,
    after,
    deltaValue: before === after ? 0 : 1,
    deltaText: before === after ? '변동 없음' : '변경',
  };
}
