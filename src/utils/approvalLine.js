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
  const [options, stored] = await Promise.all([
    type === 'labor' ? client.rpc('labor_approval_candidates_v1', {p_project:project})
      : client.rpc('list_report_approval_candidates'),
    Promise.resolve(client.rpc('get_default_approval_line_v1', args)).catch(error => ({error})),
  ]);
  if (options.error) throw options.error;
  const candidates = (options.data || []).map(row => ({
    userId:row.user_id, fullName:row.full_name || '성명 미등록', position:row.position_name || '직급 미등록',
  }));
  const preset = Array.isArray(stored.data) ? stored.data : [];
  return {candidates, preset, unavailable:Boolean(stored.error) || !Array.isArray(stored.data),
    ...initialApprovalLine(preferred, preset, candidates)};
}

export async function saveApprovalLine(client, project, type, ids, expected) {
  const {error, data} = await client.rpc('set_default_approval_line_v1', {
    p_project:project, p_type:type, p_ids:ids, p_expected:expected,
  });
  if (error) throw error;
  if (!Array.isArray(data) || data.join() !== ids.join()) throw Error('대표 결재선 저장 결과를 확인할 수 없습니다.');
  return data;
}
