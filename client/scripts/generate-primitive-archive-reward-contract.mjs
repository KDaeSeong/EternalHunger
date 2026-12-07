import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import './lib/register-simulation-modules.mjs';

// Load the current module graph with the same local-import resolution as the
// runtime checks. Added catalog dependencies must not be copied into data URLs.
const data = await import('../src/app/games/primitive-archive/_lib/primitiveArchiveData.js');

// A completed run whose days were mostly played by "하루 자동 운영" is
// `assisted`: it keeps a credit reward but grants no LP, so LP comes from runs
// the player actually directed. Share = automatic days / elapsed days.
const rules = {
  basic: { lp: 500, credits: 1000 },
  full: { lp: 1500, credits: 3000 },
  assisted: { lp: 0, credits: 1000 },
  dailyLimit: { lp: 5000, credits: 10000 },
  assistedAutoDayShare: 0.5,
};
const contract = {
  contractVersion: 1,
  gameSlug: data.GAME_SLUG,
  baseDays: data.ARCHIVE_VICTORY_DAY,
  core: {
    technologies: data.TECHNOLOGY_TREE.filter((row) => row.archiveRequired).map((row) => row.id),
    civics: data.CIVIC_TREE.filter((row) => row.archiveRequired).map((row) => row.id),
  },
  full: {
    technologies: data.TECHNOLOGY_TREE.map((row) => row.id),
    civics: data.CIVIC_TREE.map((row) => row.id),
  },
  campRequirements: {
    archiveRoomLevel: 1,
    scribeDeskLevel: 1,
    libraryShelfLevel: 1,
  },
  bookRequirements: ['book_craft_guide', 'book_camp_manual'],
  survivorCount: 3,
  rules,
};

assert.ok(contract.core.technologies.length > 0 && contract.core.civics.length > 0);
assert.equal(contract.core.technologies.every((id) => contract.full.technologies.includes(id)), true);
assert.equal(contract.core.civics.every((id) => contract.full.civics.includes(id)), true);

const outputs = [
  [new URL('../src/app/games/primitive-archive/_lib/primitiveArchiveRewardRules.json', import.meta.url), rules],
  [new URL('../../server/generated/primitiveArchiveRewardContract.json', import.meta.url), contract],
];
const checkOnly = process.argv.includes('--check');
for (const [url, value] of outputs) {
  const expected = `${JSON.stringify(value, null, 2)}\n`;
  if (checkOnly) {
    const current = await readFile(url, 'utf8').catch(() => null);
    assert.equal(current, expected, `${url.pathname} is stale; regenerate reward contracts.`);
  } else {
    await writeFile(url, expected, 'utf8');
  }
}

if (checkOnly) process.stdout.write('Primitive Archive reward contracts are current.\n');
