export let writes = 0;
const sample = [{ id: 'sample', node_type: 'person', person_name: '시험 직원', position_title: '과장', sort_order: 1 }];
export const supabase = {
  rpc: () => ({ data: [], range: () => ({ data: [] }) }),
  from: () => ({
    select() { return this; }, order() { return this; }, eq() { return this; }, limit() { return this; },
    update() { writes++; return this; },
    then(resolve) { resolve({ data: writes ? [] : sample }); },
  }),
};
