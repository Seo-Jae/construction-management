import {validApprovalLine} from './approvalLine.js';

export const laborApprovalLabel = {
  loading: '결재 조회 중', error: '결재 다시 조회', stale: '저장본 변경',
  draft: '결재 요청', pending: '결재 진행 중', approved: '최종 승인',
  rejected: '반려 · 재결재 요청', cancelled: '재결재 요청',
};

export function canRequestLaborApproval(status) {
  return ['draft', 'rejected', 'cancelled'].includes(status);
}

export function laborCloseBlock({canCloseMonth, dirty, status}) {
  if (!canCloseMonth) return '이 현장의 노임 월마감 권한이 필요합니다.';
  if (dirty) return '변경 내용을 저장하고 다시 결재를 요청하세요.';
  if (status === 'stale') return '저장본이 변경됐습니다. 문서를 다시 열어 주세요.';
  return status === 'approved' ? '' : '현재 저장본의 최종 승인이 완료되어야 월마감할 수 있습니다.';
}

export function validLaborLine(ids, candidates) {
  return validApprovalLine(ids,candidates.map(person=>({userId:person.user_id})));
}

export function notifyLaborApprovalChange() {
  window.dispatchEvent(new Event('approval-workflow-changed'));
  window.dispatchEvent(new Event('report-documents-changed'));
}
