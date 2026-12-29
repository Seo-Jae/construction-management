export function dailyWriter(profile) {
  const name = String(profile?.manager_name ?? '').trim();
  return name ? { name, position: String(profile.position_title ?? '').trim() || '담당' } : null;
}

export function dailyApprovalTitles(writer) {
  return [writer?.position || '담당', '이사', '실장', '대표이사'];
}

// The original print template has merged headings and a four-row signature area.
export function dailyApprovalCells(writer) {
  const [G1, I1, K1, L1] = dailyApprovalTitles(writer);
  return { G1, I1, K1, L1, G2: writer?.name || '' };
}

// The worker list remains the source for attendance. Notes, writer and layout
// belong to the protected sheet payload, never synthetic worker/task rows.
export function splitReportNotes(workers, sheet = {}) {
  const remarks = [];
  const roster = workers.map(worker => {
    const { remark, ...row } = worker;
    if (remark) remarks.push([row.id, remark]);
    return row;
  });
  const payload = { ...sheet };
  if (remarks.length) payload.remarks = remarks;
  else delete payload.remarks;
  return { roster, payload };
}

export function withReportNotes(workers, sheet) {
  if (!sheet?.remarks?.length) return workers;
  const notes = new Map(sheet.remarks);
  return workers.map((worker, index) => {
    const remark = notes.get(worker.id ?? 'saved-' + index);
    return remark ? { ...worker, remark } : worker;
  });
}

export function collectSheetNotes(rows, extras, workers) {
  const notes = {};
  const slots = new Set(workers.map(worker => worker.id));
  const positions = [], loose = [];
  rows.forEach((row, index) => {
    if (slots.has(row.id)) positions.push([row.id, index]);
    else if (row.remark) loose.push([index, row.remark]);
  });
  if (loose.length) notes.loose = loose;
  if (Object.keys(extras).length) notes.extras = extras;
  if (positions.some(([, slot], i) => slot !== i)) notes.positions = positions;
  if (rows.length > 500 && (notes.extras || notes.positions || loose.length)) notes.length = rows.length;
  return notes;
}

export function restoreSheetRows(workers, notes, makeBlanks) {
  const positions = new Map(notes?.positions || []);
  const count = Math.max(500, workers.length, Math.min(Number(notes?.length) || 0, 100000));
  const rows = makeBlanks(count);
  for (const [slot, remark] of notes?.loose || []) {
    if (rows[slot]) rows[slot] = { ...rows[slot], remark };
  }
  let cursor = 0;
  for (const worker of workers) {
    const slot = positions.get(worker.id);
    if (Number.isInteger(slot) && slot >= cursor && slot < count) cursor = slot;
    while (rows[cursor]?.remark) cursor++;
    rows[cursor++] = worker;
  }
  return rows;
}
