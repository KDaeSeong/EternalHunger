import assert from 'node:assert/strict';
import { Session } from 'node:inspector/promises';
import { parentPort } from 'node:worker_threads';

// Exclusive groups. Walk outward from the leaf so a path lookup inside a
// growth decision belongs to routing only. No time is charged to two groups.
function group({ functionName: fn, url }) {
  const file = url.split('/').pop();
  if (fn === '(idle)') return 'idle';
  if (fn === '(garbage collector)') return 'gc';
  if (fn === 'sendMeasuredMessage') return 'transport';
  if (file === 'simulationFrameRuntime.js' || fn === 'publishSimulationFrameFromSource'
    || fn === 'publishFrame') return 'frame';
  if (file === 'phaseActorStatusRuntime.js') return 'status';
  if (file === 'phaseDetonationTickRuntime.js') return 'cooldowns';
  if (/^(pathfinding|mapGraph|aiMoveTarget|routePlan|phaseRoute|phaseActorMovement|actorMovementDecision|kioskMovement|moveIntent)/.test(file)) return 'routing';
  if (/^(growthPlan|lateGrowth|growthEquipment|growthAcquisition|gear|itemUpgrade|craft|phaseCraft|autoEquip)/.test(file)) return 'equipment';
  if (/^(teamTactics|teamCoordination|teamCombat|teamStrategy)/.test(file)) return 'team';
  if (fn === 'advanceSpatialMovement' || fn === 'advanceSpatialSegment') return 'movement';
  if (/^(combatTiming|phasePvpTarget|phasePvpAvoidance|characterCast|wildlifeCombat|bossAssist|combatDecision)/.test(file)) return 'combatAI';
  if (/^(phaseCombat|phaseHunt|combatRuntime|combatDamage|equipmentEffect|characterSkill)/.test(file)) return 'combat';
  if (/^(phaseActorLoot|loot|phaseLoot|fieldLoot|phaseFacility|consumable|kiosk)/.test(file)) return 'supply';
  if (file === 'phaseActorActionPipelineRuntime.js' || fn === 'onGrowthSteps') return 'otherGrowth';
  if (fn === 'onElapsed' || fn === 'advanceWorldStep') return 'otherWorld';
  if (file === 'phasePvpActionLoopRuntime.js') return 'scheduler';
  return null;
}

const add = (counts, key, value) => { counts[key] = (counts[key] || 0) + value; };
function summarizeSamples(profile) {
  const nodes = new Map(profile.nodes.map(node => [node.id, node]));
  for (const parent of nodes.values()) {
    for (const id of parent.children || []) nodes.get(id).parent = parent;
  }
  const counts = {}, functions = {};
  for (const leaf of nodes.values()) {
    if (!leaf.hitCount) continue;
    let category;
    for (let node = leaf; node && !category; node = node.parent) category = group(node.callFrame);
    if (category === 'idle') continue;
    add(counts, category || 'other', leaf.hitCount);
    const { url, functionName, lineNumber } = leaf.callFrame;
    const name = (url.split('/').pop() || 'V8') + '/' + (functionName || 'L' + (lineNumber + 1));
    add(functions, name, leaf.hitCount);
  }
  return { counts, functions };
}

export function workerCpuProbe(mode) {
  const session = mode === 'profile' ? new Session() : null;
  session?.connect();
  let terminal, day, phase, frames;
  function sendMeasuredMessage(message) {
    // Release the terminal message after the measurements. The next phase
    // cannot start until this worker has finalized its current profile.
    if (message.kind === 'complete' || message.kind === 'failed') terminal = message;
    else parentPort.postMessage(message);
  }
  return {
    send: sendMeasuredMessage,
    observe(frame) {
      frames++;
      day = frame.day;
      phase = frame.phase;
    },
    async runPhase(runtime, message) {
      frames = 0;
      terminal = null;
      if (session) {
        await session.post('Profiler.enable');
        await session.post('Profiler.setSamplingInterval', { interval: 1000 });
        await session.post('Profiler.start');
      }
      const start = process.threadCpuUsage();
      const wall = performance.now();
      await runtime.receive(message);
      const elapsed = performance.now() - wall;
      const cpu = process.threadCpuUsage(start);
      const report = { day, phase, frames, cpuMs: (cpu.user + cpu.system) / 1000, wallMs: Math.round(elapsed) };
      if (session) {
        const { profile } = await session.post('Profiler.stop');
        await session.post('Profiler.disable');
        Object.assign(report, summarizeSamples(profile));
      }
      assert.ok(terminal && (frames > 0 || terminal.kind === 'failed'));
      parentPort.postMessage({ kind: 'cpu-report', report });
      parentPort.postMessage(terminal);
    },
  };
}

export function summarizeWorkerCpu(reports) {
  const cpuMs = reports.reduce((sum, row) => sum + row.cpuMs, 0);
  const wallMs = reports.reduce((sum, row) => sum + row.wallMs, 0);
  const byPhase = reports.map(({ day, phase, frames, cpuMs, wallMs }) => ({ day, phase, frames, cpuMs, wallMs }));
  if (!reports[0].counts) return { cpuMs, wallMs, byPhase };
  const groups = {}, functions = {};
  let samples = 0;
  const ranked = values => Object.entries(values).sort((a, b) => b[1] - a[1]).map(([key, ms]) => [key, Math.round(ms)]);
  for (const [index, report] of reports.entries()) {
    const count = Object.values(report.counts).reduce((a, b) => a + b, 0);
    assert.ok(count > 0);
    samples += count;
    // CPU is measured on the worker thread. Samples estimate the breakdown
    // within each phase, excluding idle time and host-side frame hashing.
    function estimate(hitsByName, totals) {
      const phaseMs = {};
      for (const [key, hits] of Object.entries(hitsByName)) {
        const ms = hits * report.cpuMs / count;
        add(totals, key, ms);
        phaseMs[key] = ms;
      }
      return ranked(phaseMs);
    }
    byPhase[index].samples = count;
    byPhase[index].stageMs = estimate(report.counts, groups);
    byPhase[index].selfMs = estimate(report.functions, functions).slice(0, 12);
  }
  assert.ok(Math.abs(Object.values(groups).reduce((a, b) => a + b, 0) - cpuMs) < 0.01);
  return { cpuMs, wallMs, byPhase, samples, estimateUnit: 'ms', stages: ranked(groups), self: ranked(functions).slice(0, 20) };
}
