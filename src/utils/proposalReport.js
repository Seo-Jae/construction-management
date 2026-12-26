export const proposalStates = {
  draft: '작성 중', pending: '결재 중', rejected: '반려', approved: '승인', cancelled: '취소',
};

export const proposalTitle = doc =>
  doc.payload?.title?.trim() || doc.title?.replace(/^품의\s*보고\s*-\s*/, '') || '제목 없음';

export function canEditProposal(doc, userId) {
  return Boolean(userId && doc.author_user_id === userId && ['draft', 'rejected'].includes(doc.status));
}

export function canDeleteProposal(doc, userId, role) {
  return doc.report_type === 'proposal' && Boolean(userId) && (
    role === '최고관리자' || canEditProposal(doc, userId) ||
    (doc.author_user_id === userId && doc.status === 'cancelled')
  );
}

// 기존 품의에는 숫자와 천 단위 쉼표가 포함된 문자열이 모두 저장돼 있다.
export function proposalAmountText(value) {
  return String(value ?? '').replace(/,/g, '').trim();
}

export function parseProposalAmount(value) {
  const text = proposalAmountText(value);
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

export function proposalAmount(value) {
  return parseProposalAmount(value)?.toLocaleString('ko-KR') ?? '';
}

export const proposalNarrative = title => title
  ? `당 현장의 ${title} 발생으로 관련 내용을 아래와 같이 보고드리오니 검토 후 재가 바랍니다.`
  : '관련 내용을 아래와 같이 보고드리오니 검토 후 재가 바랍니다.';

// Candidate IDs can disappear between editing the route and final submission.
// Never promote a later approver into an empty earlier slot.
export function availableApprovers(selected, candidates) {
  const result = [];
  for (let i = 0; i < 3; i++) {
    const match = candidates.find(person => person.userId === selected[i]?.userId);
    result.push(match && (!i || result[i - 1]) && !result.includes(match) ? match : null);
  }
  return result;
}
