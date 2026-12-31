export let writes = 0;
export const mobile = { allowed: false, connected: false, enabled: ['signup','bug'] };
function mobileSettings(args) {
  if (!mobile.allowed) return { data: null };
  if (args.p_action === 'save') mobile.enabled = args.p_choices;
  if (args.p_action === 'disconnect') mobile.connected = false;
  return { data: { ...mobile, owner:'owner' } };
}
const sample = [
  { id: 'sample', node_type: 'person', person_name: '시험 직원', position_title: '과장', sort_order: 1 },
  { id: 'parent', node_type: 'department', department: '대표이사', sort_order: 2 },
];
export const supabase = {
  functions: {
    async invoke(_, { body }) {
      if (body.action === 'begin') return { data: { status:'ready',username:'example_bot',challenge:'00000000-0000-0000-0000-000000000001' } };
      if (body.action === 'pair') mobile.connected = true;
      return { data: { status: body.action === 'pair' ? 'linked' : 'sent' } };
    },
  },
  rpc: (name, args) => name === 'erp_mobile_settings' ? mobileSettings(args) : name === 'list_report_approval_candidates'
    ? { data: [{ user_id: 'sample', full_name: '시험 직원', position_name: '과장' }] }
    : { data: [], range: () => ({ data: [] }) },
  from: () => ({
    select() { return this; }, order() { return this; }, eq() { return this; }, limit() { return this; },
    update() { writes++; return this; },
    then(resolve) { resolve({ data: writes ? sample.slice(1) : sample }); },
  }),
};
