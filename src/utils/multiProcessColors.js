import { DEFAULT_PROJECT_PROCESSES } from './projectProcesses.js';

// Key the standard trades by their stored names so filtering or reordering never swaps them.
const palette = [
  '#2176c2', '#e37c19', '#098773', '#9455bf', '#c84453', '#57813c',
  '#008fa9', '#bd5796', '#a37714', '#5351ad', '#995137', '#557388',
];
const defaults = new Map(DEFAULT_PROJECT_PROCESSES.map((name, i) => [name, palette[i]]));

export function resolveProcessColors(options, custom = {}) {
  const used = new Set();
  const result = new Map();
  function assign(name, color) {
    if (result.has(name) || !/^#[0-9a-f]{6}$/i.test(color)) return;
    const normalized = color.toLowerCase();
    if (used.has(normalized)) return;
    used.add(normalized);
    result.set(name, normalized);
  }

  // A legacy preset may assign one color twice. Keep the first and fill gaps without writing it back.
  for (const name of options) assign(name, custom?.[name]);
  for (const name of options) assign(name, defaults.get(name));
  let fallback = 0;
  for (const name of options) {
    while (!result.has(name)) {
      const index = fallback++;
      // Extra project-specific trades still need distinct, six-digit colors accepted by the preset API.
      const color = palette[index] ?? '#' + ((index * 0x9e3779) & 0xffffff).toString(16).padStart(6, '0');
      assign(name, color);
    }
  }
  return Object.fromEntries(result);
}
