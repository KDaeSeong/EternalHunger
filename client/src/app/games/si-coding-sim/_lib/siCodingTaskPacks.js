import initialPack from '../_data/task-pack-stepAQ_AR.json';

export const DEFAULT_TASK_PACK_ID = 'stepAQ_AR';

// The catalogue is used by the picker and the porting report. Only reading
// task bodies requires the pack. Retain the original titles of older packs.
function optionalPack(id, version, taskCount, rewardScore, load, originalTitle) {
  const label = 'Step ' + id.slice(4).replace('_', '/');
  let data;
  let pending;
  return {
    id, label, version, taskCount, rewardScore,
    title: originalTitle || 'SI Coding Sim Prototype ' + label,
    summary: label + ' task pack',
    get pack() {
      if (!data) throw new Error(label + ' 과제팩을 먼저 불러와 주세요.');
      return data;
    },
    get tasks() { return this.pack.tasks; },
    async prepare() {
      if (data) return;
      if (!pending) {
        pending = load().then(({ default: pack }) => {
          if (pack?.meta?.version !== version || !Array.isArray(pack.tasks) || pack.tasks.length !== taskCount) {
            throw new Error('과제팩 정보가 일치하지 않습니다.');
          }
          data = pack;
        }).catch(() => {
          pending = null;
          throw new Error(label + ' 과제팩을 불러오지 못했습니다. 현재 작업을 유지합니다. 다시 시도해 주세요.');
        });
      }
      await pending;
    },
  };
}

export const DEFAULT_TASK_PACK = {
  id: DEFAULT_TASK_PACK_ID,
  label: 'Step AQ/AR',
  title: initialPack.meta.title,
  version: initialPack.meta.version,
  summary: 'Step AQ/AR task pack',
  taskCount: initialPack.tasks.length,
  rewardScore: Number(initialPack.meta.contractRewardScore),
  pack: initialPack,
  tasks: initialPack.tasks,
};

export const TASK_PACKS = [
  optionalPack('stepU', '1.4.0', 3, 96, () => import('../_data/task-pack-stepU.json')),
  optionalPack('stepV', '1.5.0', 3, 96, () => import('../_data/task-pack-stepV.json')),
  optionalPack('stepW', '1.6.0', 3, 96, () => import('../_data/task-pack-stepW.json')),
  optionalPack('stepX', '1.7.0', 3, 96, () => import('../_data/task-pack-stepX.json')),
  optionalPack('stepY', '1.9.0', 3, 96, () => import('../_data/task-pack-stepY.json')),
  optionalPack('stepZ', '2.1.0', 3, 96, () => import('../_data/task-pack-stepZ.json')),
  optionalPack('stepAA_AB', '2.2.0', 3, 96, () => import('../_data/task-pack-stepAA_AB.json'), 'SI Coding Sim Prototype Step Z'),
  optionalPack('stepAC_AD', '2.3.0', 3, 96, () => import('../_data/task-pack-stepAC_AD.json')),
  optionalPack('stepAE_AF', '2.4.0', 5, 96, () => import('../_data/task-pack-stepAE_AF.json')),
  optionalPack('stepAG_AH', '1.11.0', 5, 96, () => import('../_data/task-pack-stepAG_AH.json'), 'SI Coding Sim Prototype Step AE/AF'),
  optionalPack('stepAI_AJ', '1.12.0', 7, 96, () => import('../_data/task-pack-stepAI_AJ.json')),
  optionalPack('stepAK_AL', '2.8.0', 7, 96, () => import('../_data/task-pack-stepAK_AL.json'), 'SI Coding Sim Prototype Step AI/AJ'),
  optionalPack('stepAM_AN', '2.10.0', 9, 96, () => import('../_data/task-pack-stepAM_AN.json')),
  optionalPack('stepAO_AP', '2.11.0', 9, 96, () => import('../_data/task-pack-stepAO_AP.json')),
  DEFAULT_TASK_PACK,
];

export const TASKS = DEFAULT_TASK_PACK.tasks;

export function taskPackById(packId) {
  const key = String(packId || '').trim();
  return TASK_PACKS.find((entry) => entry.id === key) || DEFAULT_TASK_PACK;
}

export async function prepareTaskPack(packId) {
  const key = String(packId || '').trim() || DEFAULT_TASK_PACK_ID;
  const pack = taskPackById(key);
  if (key !== pack.id) throw new Error('등록되지 않은 과제팩입니다. 현재 작업을 유지합니다.');
  await pack.prepare?.();
  return pack;
}

export async function prepareSavedTaskPack(payload) {
  const state = payload?.state;
  if (!state || (Array.isArray(state.activeTasks) && state.activeTasks.length)) return;
  await prepareTaskPack(state.taskSet?.packId);
}
