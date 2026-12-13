import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../../src/app/games/_hooks/useGamePersistence.js', import.meta.url), 'utf8');
const hooks = source.slice(source.indexOf('const failures')).replace(/export (default )?function /g, 'function ');

// Execute the production hook with deterministic commit and unmount points.
export function persistenceHarness(overrides) {
  const refs = [];
  let cursor = 0;
  const cleanup = [];
  const runtime = {
    useState: value => [value, () => {}],
    useRef: value => (refs[cursor++] ??= { current: value }),
    useLayoutEffect: effect => {
      const stop = effect();
      if (stop) cleanup.push(stop);
    },
    captureAuthSession: () => ({ scope: 'fixture', revision: 1 }),
    isCurrentAuthSession: () => true,
    clearApiGetCache: () => {},
    ...overrides,
  };
  const shared = runInNewContext(hooks + '\n({ useGamePersistence, useStateGamePersistence })', runtime);
  return {
    ...runtime, ...shared,
    render(options) {
      cursor = 0;
      return shared.useStateGamePersistence(options);
    },
    unmount() { cleanup.splice(0).forEach(stop => stop()); },
  };
}
