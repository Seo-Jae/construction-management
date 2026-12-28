export let writes = 0;
const sample = [
  { id: 'sample', node_type: 'person', person_name: '시험 직원', position_title: '과장', sort_order: 1 },
  { id: 'parent', node_type: 'department', department: '대표이사', sort_order: 2 },
];
export const supabase = {
  rpc: name => name === 'list_report_approval_candidates'
    ? { data: [{ user_id: 'sample', full_name: '시험 직원', position_name: '과장' }] }
    : { data: [], range: () => ({ data: [] }) },
  from: () => ({
    select() { return this; }, order() { return this; }, eq() { return this; }, limit() { return this; },
    update() { writes++; return this; },
    then(resolve) { resolve({ data: writes ? sample.slice(1) : sample }); },
  }),
};
