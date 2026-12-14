import { readdirSync, readFileSync } from 'node:fs';

// Text checks must also cover declarations moved out of the public entry point.
export function readEngineSources(entry, extraFiles = []) {
  const directory = new URL('./engine/', entry);
  const modules = readdirSync(directory).filter(f => f.endsWith('.js')).sort().map(f => new URL(f, directory));
  return [entry, ...extraFiles.map(f => new URL(f, entry)), ...modules]
    .map(file => readFileSync(file, 'utf8')).join('\n');
}
