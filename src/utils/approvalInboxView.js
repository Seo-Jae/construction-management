export const INBOX_FILTERS = [
  { value: 'all', label: '전체' },
  { value: 'approval-waiting', label: '결재 대기' },
  { value: 'approval-requested', label: '결재 요청' },
  { value: 'approval-completed', label: '결재 완료' },
  { value: 'rejected', label: '반려' },
];

export const RECENT_DAY_OPTIONS = [
  { value: 7, label: '최근 7일' },
  { value: 14, label: '최근 14일' },
  { value: 21, label: '최근 21일' },
  { value: 0, label: '전체 기간' },
];

export const getInboxItemFilter = (item) => {
  const request = item?.approval_requests;
  if (['labor','expense','claim'].includes(request?.report_type)) {
    if (request.status === 'cancelled') return 'other';
    if (request.status === 'rejected') return 'rejected';
  }

  if (
    item?.item_kind === 'approver' &&
    item?.status === 'pending' &&
    request?.status === 'pending'
  ) {
    return 'approval-waiting';
  }

  if (
    item?.item_kind === 'requester' &&
    request?.status === 'pending'
  ) {
    return 'approval-requested';
  }

  if (
    (item?.item_kind === 'approver' &&
      item?.status === 'approved') ||
    (item?.item_kind === 'requester' &&
      request?.status === 'approved')
  ) {
    return 'approval-completed';
  }

  if (
    item?.status === 'rejected' ||
    request?.status === 'rejected'
  ) {
    return 'rejected';
  }

  return 'other';
};

const getInboxItemDate = (item) => {
  const request = item?.approval_requests || {};
  const candidates =
    request.status === 'approved'
      ? [
          request.completed_at,
          item?.acted_at,
          request.updated_at,
          request.submitted_at,
          request.created_at,
        ]
      : [
          item?.acted_at,
          request.updated_at,
          request.submitted_at,
          request.created_at,
          item?.created_at,
        ];

  const value = candidates.find(Boolean);
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

export const initialInbox = {
  items: [], stepsByRequest: {}, userLabel: '', userRole: '',
  days: 7, filter: 'all', selectedId: null, loaded: false,
};

export function getInboxRows({ items, days, filter }, today = new Date()) {
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const counts = Object.fromEntries(INBOX_FILTERS.map(({ value }) => [value, 0]));
  const visible = [];
  for (const item of items) {
    if (days) {
      const itemDate = getInboxItemDate(item);
      if (!itemDate || itemDate < start) continue;
    }
    counts.all += 1;
    const group = getInboxItemFilter(item);
    if (Object.hasOwn(counts, group)) counts[group] += 1;
    if (filter === 'all' || filter === group) visible.push(item);
  }
  return { counts, visible };
}

// Use the inbox row ID for selection. A requester and a reviewer may see
// different actions on the same document. Mutations always use the document ID.
export function inboxReducer(state, action) {
  switch (action.type) {
    case 'loaded': {
      const { items, stepsByRequest, displayName, role } = action.result;
      const next = { ...state, items, stepsByRequest, userLabel: displayName || '사용자', userRole: role || '', loaded: true };
      const { visible } = getInboxRows(next, action.today);
      if (!state.loaded) {
        const linked = action.requestedId && items.find(row => String(row.request_id) === action.requestedId);
        if (linked) {
          return { ...next, selectedId: linked.id, days: visible.includes(linked) ? state.days : 0 };
        }
        return { ...next, selectedId: visible[0]?.id ?? null };
      }
      // A timer, tab focus or a workflow event must not reopen a closed panel
      // or silently move the decision buttons to a different request.
      return visible.some(row => row.id === state.selectedId) ? next : { ...next, selectedId: null };
    }
    case 'filter': {
      if (state.filter === action.filter && state.days === action.days) return state;
      const next = { ...state, filter: action.filter, days: action.days };
      return { ...next, selectedId: getInboxRows(next, action.today).visible[0]?.id ?? null };
    }
    case 'toggle':
      return { ...state, selectedId: state.selectedId === action.id ? null : action.id };
    case 'close':
      return { ...state, selectedId: null };
    default:
      return state;
  }
}
