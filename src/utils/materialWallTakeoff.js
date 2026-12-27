// Plan links are local to one immutable statement revision and its original
// array positions. Rows with identical text at different locations stay distinct.
export const markupOptions = [0, 3, 5, 7, 10];
export const lengthOptions = {
  runnerMM: [1800, 2000, 2600, 2610, 3000],
  studMM: [2600, 2610, 2640, 2700, 3000, 4000, 4250],
};
const clean = value => String(value ?? '').trim();
const positive = value => {
  const number = Number(clean(value).replaceAll(',', ''));
  return Number.isFinite(number) && number > 0 ? number : null;
};
const dims = s => clean(s).replaceAll(' ', '').replace(/[×x]/gi, '*').toUpperCase();
const form = name => clean(name).match(/(\d+)\s*형/)?.[1];

function part(items, type, shape, masters) {
  const found = items.filter(row => new RegExp('^C[-_ ]?' + type + '\\s*\\(', 'i').test(
    clean(row.item_name || row.material?.item_name)));
  if (found.length !== 1) return null;
  const item = found[0];
  const name = clean(item.item_name || item.material?.item_name);
  const spec = clean(item.specification || item.material?.specification);
  const net = positive(item.net_quantity);
  if (form(name) !== shape || !spec || !net || clean(item.unit || item.material?.unit).toUpperCase() !== 'M') return null;
  const candidates = masters.filter(m => clean(m.standard_name) === type + ' ' + shape + '형' && m.unit === 'EA');
  const master = candidates.length === 1 ? candidates[0].specification : '';
  const [width, height, thickness] = dims(spec).split('*');
  const mismatch = !master || dims(master) !== thickness + width + '*' + height;
  return { name, spec, net, master, mismatch };
}

export function wallTemplates(specs, masters) {
  return specs.map(s => {
    const shape = form(s.detail_category);
    const runner = part(s.items ?? [], 'RUNNER', shape, masters);
    const stud = part(s.items ?? [], 'STUD', shape, masters);
    const valid = Boolean(shape && runner && stud);
    return { id: s.id, label: s.detail_category, shape, runner, stud, valid,
      warn: valid && (runner.mismatch || stud.mismatch) };
  }).sort((a,b) => Number(a.shape) - Number(b.shape));
}

export function changeWallLinks(current, lines, id) {
  const links = { ...current };
  for (const line of lines) {
    if (id) links[line] = id;
    else delete links[line];
  }
  return links;
}

const sum = (rows, key) => rows.reduce((n, row) => n + (row[key] || 0), 0);
const rounded = n => Math.round(n * 1e6) / 1e6;
// Round up full stock pieces once per profile, after summing its lengths.
const pieces = (meters, mm) => Math.ceil(Math.round(meters * 1e6) / (mm * 1000));
function totals(rows) {
  return { area: rounded(sum(rows, 'area')), runner: rounded(sum(rows, 'runner')), stud: rounded(sum(rows, 'stud')) };
}

export function calculateWalls(walls, templates, { links, rate, runnerMM, studMM }) {
  const byId = new Map(templates.filter(t => t.valid).map(t => [t.id, t]));
  const groups = new Map();
  const measure = (area, part) => rounded(area * part.net * (100 + rate) / 100);
  const rows = walls.map(w => {
    const area = ['M2', 'M²', '㎡'].includes(clean(w.unit).toUpperCase()) ? positive(w.area) : null;
    const id = links[w.line];
    const template = byId.get(id);
    const row = { ...w, area, id, template };
    if (!area || !template) return row;
    row.runner = measure(area, template.runner);
    row.stud = measure(area, template.stud);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(row);
    return row;
  });
  const summary = Array.from(groups, ([id, items]) => {
    const total = totals(items);
    return { ...total, id, items, template: byId.get(id),
      runnerCount: pieces(total.runner, runnerMM), studCount: pieces(total.stud, studMM) };
  }).sort((a,b) => Number(a.template.shape) - Number(b.template.shape));
  const linked = rows.filter(row => row.runner != null);
  const total = { ...totals(linked), runnerCount: sum(summary,'runnerCount'), studCount: sum(summary,'studCount') };
  const unlinked = rows.filter(row => row.runner == null);
  const allArea = rounded(sum(rows, 'area'));
  // With equal net rates we can preview the length without guessing a profile.
  // Never count that preview in the linked quantities or stock piece totals.
  const first = templates[0];
  const same = first?.valid && templates.every(t => t.valid &&
    t.runner.net === first.runner.net && t.stud.net === first.stud.net);
  const estimate = same && unlinked.length && rows.every(w => w.area && (!w.id || w.template))
    ? { runner: measure(allArea,first.runner), stud: measure(allArea,first.stud), template: first } : null;
  return { rows, summary, total, allArea, linked: linked.length, unlinked, estimate };
}
