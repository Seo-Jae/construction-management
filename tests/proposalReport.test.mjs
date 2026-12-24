import test from 'node:test';
import assert from 'node:assert/strict';
import {
  availableApprovers, canDeleteProposal, canEditProposal, proposalAmount, proposalTitle,
} from '../src/utils/proposalReport.js';

const proposal = { author_user_id: 'writer', report_type: 'proposal' };

test('품의 작성자는 작성 중·반려 문서만 수정하고 취소 문서까지 삭제할 수 있다', () => {
  for (const status of ['draft', 'pending', 'approved', 'rejected', 'cancelled']) {
    const doc = { ...proposal, status };
    assert.equal(canEditProposal(doc, 'writer'), ['draft', 'rejected'].includes(status));
    assert.equal(canDeleteProposal(doc, 'writer'), ['draft', 'rejected', 'cancelled'].includes(status));
    assert.equal(canEditProposal(doc, 'other'), false);
    assert.equal(canDeleteProposal(doc, 'other', '관리자'), false);
    assert.equal(canDeleteProposal(doc, 'admin', '최고관리자'), true);
    assert.equal(canDeleteProposal(doc, '', '최고관리자'), false);
    assert.equal(canDeleteProposal({ ...doc, report_type: 'weekly' }, 'admin', '최고관리자'), false);
  }
});

test('최종 요청 시 결재 순서를 유지하고 최신 결재자 정보로 확인한다', () => {
  const candidates = ['a', 'b', 'c', 'd'].map(userId => ({ userId, position: '부장' }));
  const selected = ['c', 'a', 'b', 'd'].map(userId => ({ userId, position: '과장' }));
  const [a, b, c] = candidates;
  assert.deepEqual(availableApprovers(selected, candidates), [c, a, b]);
  assert.deepEqual(availableApprovers(selected, [b, c]), [c, null, null]);
  assert.deepEqual(availableApprovers([null, a, b], candidates), [null, null, null]);
  assert.deepEqual(availableApprovers([a, a, c], candidates), [a, null, null]);
  assert.deepEqual(availableApprovers([a, b, a], candidates), [a, b, null]);
});

test('저장된 품의 제목을 표시하고 빈 금액과 0원을 구분한다', () => {
  const doc = { title: '품의 보고 - 이전 제목' };
  assert.equal(proposalTitle(doc), '이전 제목');
  assert.equal(proposalTitle({ ...doc, payload: { title: ' 변경 제목 ' } }), '변경 제목');
  assert.equal(proposalAmount(''), '');
  assert.equal(proposalAmount(null), '');
  assert.equal(proposalAmount(0), '0');
  assert.equal(proposalAmount('2860000'), '2,860,000');
  assert.equal(proposalAmount('2,860,000'), '2,860,000');
});
