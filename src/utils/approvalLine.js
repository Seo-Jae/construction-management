// An invalid preset must never turn into a shorter approval route.
export function validApprovalLine(ids, candidates) {
  return ids.length >= 1 && ids.length <= 3 && new Set(ids).size === ids.length &&
    ids.every(id => id && candidates.some(person => person.userId === id));
}

export function initialApprovalLine(preferred, preset, candidates) {
  const ids = preferred.length ? preferred : preset;
  if (!ids.length) return {ids: [], source:'empty'};
  if (!validApprovalLine(ids, candidates)) return {ids: [], source:'invalid'};
  return {ids, source:preferred.length ? 'document' : 'preset'};
}

export function editApprovalLine(ids, index, userId) {
  if (index < 0 || index > 2 || index > ids.length) return ids;
  if (!userId) return ids.slice(0,index);
  if (ids.includes(userId)) return ids;
  const next = [...ids];
  next[index] = userId;
  return next;
}

export async function loadApprovalLine(client, project, type, preferred) {
  const args = {p_project:project, p_type:type};
  const directory = type === 'proposal' || type === 'expense';
  const [options, stored] = await Promise.all([
    type === 'expense' ? client.rpc('expense_reviewers_v1',{p_project:project})
      : directory ? client.rpc('designated_report_approvers_v1',args)
      : type === 'labor' ? client.rpc('labor_approval_candidates_v1', {p_project:project})
      : client.rpc('list_report_approval_candidates'),
    Promise.resolve(client.rpc('get_default_approval_line_v1', args)).catch(error => ({error})),
  ]);
  if (options.error) throw options.error;
  const rows = [...(options.data || [])];
  if (directory) rows.sort((a,b) => a.approval_order - b.approval_order);
  const gaps = rows.filter(row => row.reason).map(row => `${row.approval_order}순위 ${row.reason}`);
  const candidates = rows.filter(row => row.user_id && !row.reason).map(row => ({
    userId:row.user_id, fullName:row.full_name || '성명 미등록', position:row.position_name || '직급 미등록',
    rank:row.approval_order,
    canReceive:type !== 'expense' || row.can_receive === true,
  }));
  const preset = Array.isArray(stored.data) ? stored.data : [];
  const unavailable = Boolean(stored.error) || !Array.isArray(stored.data);
  const line = initialApprovalLine(preferred, preset, candidates);
  if (directory && !unavailable && line.source === 'empty' && candidates.length &&
      candidates.length <= 3 && candidates.every(person => person.rank > 0)) {
    line.ids = candidates.map(person => person.userId);
    line.source = 'directory';
  }
  return {candidates, gaps, preset, unavailable, ...line};
}

export async function saveApprovalLine(client, project, type, ids, expected) {
  const {error, data} = await client.rpc('set_default_approval_line_v1', {
    p_project:project, p_type:type, p_ids:ids, p_expected:expected,
  });
  if (error) throw error;
  if (!Array.isArray(data) || data.join() !== ids.join()) throw Error('대표 결재선 저장 결과를 확인할 수 없습니다.');
  return data;
}
