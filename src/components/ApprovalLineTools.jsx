import {useState} from 'react';
import './ApprovalLineTools.css';

export default function ApprovalLineTools({line, disabled}) {
  const [confirm, setConfirm] = useState('');
  if (line.loading) return null;
  const hasPreset = line.preset.length > 0;
  const locked = disabled || line.saving;
  const hint = line.failure || line.notice || (
    line.unavailable ? '대표 결재선을 불러오지 못했습니다. 이번 문서는 직접 지정할 수 있습니다.' :
    line.source === 'invalid' ? '기존 결재자 중 선택할 수 없는 회원이 있습니다. 결재 순서를 다시 지정하세요.' :
    hasPreset && !line.usable ? '대표 결재선의 회원 또는 권한이 변경됐습니다. 새로 저장하거나 해제하세요.' :
    line.matches ? '대표 결재선을 적용했습니다. 결재자를 변경해도 이번 문서에만 반영됩니다.' :
    line.source === 'directory' ? '결재자 관리에 등록된 순위대로 적용했습니다.' :
    line.source === 'document' ? '이 문서에서 지정한 결재선입니다.' :
    '이 현장과 문서 종류에 사용할 나의 대표 결재선을 저장할 수 있습니다.');
  return <div className="approval-line-tools">
    <div><strong>내 대표 결재선</strong>
      {line.failure || line.unavailable ?
        <button type="button" disabled={locked} onClick={line.reload}>다시 조회</button> : <>
        {hasPreset && <button type="button" disabled={locked || !line.usable || line.matches}
          onClick={() => {setConfirm('');line.restore();}}>불러오기</button>}
        <button type="button" disabled={locked || !line.valid || line.matches}
          onClick={() => hasPreset ? setConfirm('replace') : line.persist(false)}>대표로 저장</button>
        {hasPreset && <button type="button" disabled={locked} onClick={() => setConfirm('clear')}>해제</button>}
      </>}
    </div>
    {confirm ? <div>
      <span>{confirm==='clear'?'대표 결재선을 해제할까요?':'선택한 순서로 대표 결재선을 변경할까요?'}</span>
      <button type="button" disabled={locked} onClick={() => setConfirm('')}>취소</button>
      <button type="button" disabled={locked || (confirm==='replace' && !line.valid)}
        onClick={() => {line.persist(confirm==='clear');setConfirm('');}}>확인</button>
    </div> : <span role="status">{line.saving ? '저장 중…' : hint}</span>}
  </div>;
}
