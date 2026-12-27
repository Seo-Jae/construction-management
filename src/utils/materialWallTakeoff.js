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
    const double = /더블|DOUBLE/i.test(s.detail_category);
    return { id: s.id, label: s.detail_category, shape, double, runner, stud, valid,
      warn: valid && (runner.mismatch || stud.mismatch) };
  }).sort((a,b) => Number(a.shape) - Number(b.shape) || Number(a.double)-Number(b.double));
}

export function changeWallLinks(current, lines, id) {
  const links = { ...current };
  for (const line of lines) {
    if (id) links[line] = id;
    else delete links[line];
  }
  return links;
}

// Wall thickness is the finished dimension, not the C-stud width. Test both
// possible faces. A missing master must not make a second candidate disappear.
export function matchWallProfile(wall, templates) {
  const review = reason => ({ reason });
  if (!positive(wall.area) || !['M2','M²','㎡'].includes(clean(wall.unit).toUpperCase())) {
    return review('실행수량과 면적 단위를 확인해 주세요.');
  }
  const spec = dims(wall.spec);
  const explicit = [...spec.matchAll(/(?:C[-_]?STUD|스터드)\(?(\d+)형/g)];
  let choices, explanation;
  if (explicit.length === 1) {
    choices = [Number(explicit[0][1])];
    explanation = '내역서에 명시된 스터드 형번';
  } else {
    const match = spec.match(/^(\d+(?:\.\d+)?)T,?(?:방수|일반)?석고,?((?:(?:9\.5|12\.5|15)(?:T)?\*?[12]P)(?:\+(?:9\.5|12\.5|15)(?:T)?\*?[12]P)?),단열[유무]$/);
    if (!match) return review('석고 종류와 겹수가 섞여 있습니다. 양쪽 면의 구성을 확인해 주세요.');
    const width = Number(match[1]);
    const board = [...match[2].matchAll(/(9\.5|12\.5|15)T?\*?([12])P/g)]
      .reduce((sum, [,thickness, layers]) => sum + Number(thickness) * Number(layers), 0);
    choices = [width - board, width - 2 * board].filter(n => n > 0);
    explanation = width + 'T · 석고 ' + board + 'mm 기준';
  }
  // A finished thickness never implies a second frame.
  const double = /더블|DOUBLE/.test(spec);
  if (double && !explicit.length) return review('더블 시공 형번을 확인해 주세요.');
  const matches = templates.filter(t => Boolean(t.double) === double && choices.includes(Number(t.shape)));
  if (!matches.length) return review(explanation + ' · ' + (choices.length ? choices.join(' / ') + 'mm와 일치하는 형번이 없습니다.' : '벽체 두께를 확인해 주세요.'));
  if (matches.length > 1) return review(explanation + ' · ' + matches.map(t=>t.shape+'형').join(' / ') + ' 중 적용 형번을 확인해 주세요.');
  const [t] = matches;
  if (!t.valid || t.warn || Number(dims(t.stud.spec).split('*')[0]) !== Number(t.shape)) {
    return review(t.shape + '형의 일위대가와 주요 자재 규격 또는 정미수량을 확인해 주세요.');
  }
  return { id: t.id, shape: t.shape, reason: explanation + ' · ' +
    (explicit.length ? '' : choices.indexOf(Number(t.shape)) === 0 ? '한 면 차감 · ' : '양면 차감 · ') +
    t.shape + '형 일치' };
}

export function autoLinkWalls(walls, templates, links) {
  const result = { ...links };
  for (const wall of walls) {
    if (result[wall.line]) continue;
    const { id } = matchWallProfile(wall, templates);
    if (id) result[wall.line] = id;
  }
  return result;
}

const sum = (rows, key) => rows.reduce((n, row) => n + (row[key] || 0), 0);
const rounded = n => Math.round(n * 1e6) / 1e6;
const pieces = (meters, mm) => Math.ceil(Math.round(meters * 1e6) / (mm * 1000));
function totals(rows) {
  return { area: rounded(sum(rows, 'area')), runner: rounded(sum(rows, 'runner')), stud: rounded(sum(rows, 'stud')) };
}

// Keep existing one-to-one UUIDs compact. An array is an explicit breakdown of
// the original area, never a multiplier. UI input remains text until saving.
export function splitProblem(allocations, area) {
  if (allocations.length < 2 || allocations.some(a => !a.id)) return '배분할 형번을 모두 선택해 주세요.';
  if (new Set(allocations.map(a => a.id)).size !== allocations.length) return '같은 일위대가는 한 줄로 합쳐 주세요.';
  if (allocations.some(a => !/^\d+(?:\.\d{1,6})?$/.test(String(a.area))
      || !(Number(a.area) > 0) || Number(a.area) > area || !Number.isSafeInteger(Math.round(a.area * 1e6)))) {
    return '각 면적은 실행면적 이내에서 0보다 크게 입력해 주세요. 소수점은 6자리까지 가능합니다.';
  }
  const diff = remainingArea(area, allocations);
  if (diff) return '배분 면적이 ' + Math.abs(diff).toLocaleString('ko-KR',{ maximumFractionDigits: 6 }) +
    '㎡ ' + (diff > 0 ? '부족합니다.' : '초과합니다.');
  return '';
}

export function remainingArea(area, allocations) {
  return rounded(area - allocations.reduce((n,a) => n + (Number(a.area) || 0), 0));
}

export function changeAllocation(allocations, area, index, patch) {
  const next = allocations.map((a,i) => i === index ? { ...a,...patch } : a);
  if ('area' in patch && index < next.length-1) {
    const left = remainingArea(area,next.slice(0,-1));
    next[next.length-1] = { ...next.at(-1), area: left > 0 ? left : '' };
  }
  return next;
}

export function persistedLinks(links) {
  return Object.fromEntries(Object.entries(links).map(([line,value]) => [line,Array.isArray(value)
    ? value.map(({id,area}) => ({id,area:Number(area)})) : value]));
}

// Aggregate net metres by rate first, then ceil once per physical profile.
// A double rate already contains both frames. Its wall area is counted once.
export function calculateWalls(walls, templates, { links, rate, runnerMM, studMM }) {
  const byId = new Map(templates.filter(t => t.valid).map(t => [t.id, t]));
  const groups = new Map();
  const measure = (area, part) => rounded(area * part.net * (100 + rate) / 100);
  const rows = walls.map(w => {
    const area = ['M2', 'M²', '㎡'].includes(clean(w.unit).toUpperCase()) ? positive(w.area) : null;
    const link = links[w.line];
    const split = Array.isArray(link);
    const id = split ? undefined : link;
    const allocations = split ? link : id ? [{id,area}] : [];
    const row = { ...w, area, id, split, allocations, template: byId.get(id) };
    if (!link) return row;
    row.problem = !area ? '실행면적과 단위를 확인해 주세요.' : split ? splitProblem(allocations,area) : '';
    if (!row.problem && allocations.some(a => !byId.has(a.id))) row.problem = '사용할 수 없는 일위대가를 변경하거나 해제해 주세요.';
    if (row.problem) return row;
    const entries = allocations.map(a => {
      const template = byId.get(a.id);
      const entry = { ...w, id:a.id, template, area:Number(a.area),
        runner:measure(a.area,template.runner), stud:measure(a.area,template.stud) };
      // A mismatching master cannot be combined with another valid rate.
      const key = template.warn ? template.id : template.shape;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(entry);
      return entry;
    });
    row.entries = entries;
    row.warn = entries.some(e => e.template.warn);
    row.runner = rounded(sum(entries,'runner'));
    row.stud = rounded(sum(entries,'stud'));
    return row;
  });
  const summary = Array.from(groups, ([key, items]) => {
    const rates = new Map();
    for (const entry of items) {
      if (!rates.has(entry.id)) rates.set(entry.id,[]);
      rates.get(entry.id).push(entry);
    }
    const subtotals = Array.from(rates, ([id, entries]) => {
      const area = rounded(sum(entries,'area'));
      const template = byId.get(id);
      return { id, area, template, runner: measure(area,template.runner), stud: measure(area,template.stud) };
    });
    const total = totals(subtotals);
    return { ...total, id:subtotals[0].id, key, items, subtotals, template:subtotals[0].template,
      lineCount:new Set(items.map(item => item.line)).size,
      runnerCount: pieces(total.runner, runnerMM), studCount: pieces(total.stud, studMM) };
  }).sort((a,b) => Number(a.template.shape) - Number(b.template.shape));
  const linked = rows.filter(row => row.entries);
  const total = { ...totals(summary), area: rounded(sum(linked,'area')),
    runnerCount: sum(summary,'runnerCount'), studCount: sum(summary,'studCount') };
  const unlinked = rows.filter(row => !row.entries);
  const allArea = rounded(sum(rows, 'area'));
  const first = templates[0];
  const same = first?.valid && templates.every(t => t.valid &&
    t.runner.net === first.runner.net && t.stud.net === first.stud.net);
  const estimate = same && unlinked.length && rows.every(w => w.area && !w.problem)
    ? { runner: measure(allArea,first.runner), stud: measure(allArea,first.stud), template: first } : null;
  return { rows, summary, total, allArea, linked: linked.length, unlinked, estimate };
}
