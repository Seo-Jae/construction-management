import {workbookWarningText} from '../utils/workbookWarning';
import {useId,useLayoutEffect,useRef,useState} from 'react';

export default function WorkbookWorkerImportReview({review,refreshed,error,onApply,onClose}){
  const dialog=useRef(null),title=useId();
  const [selected,setSelected]=useState(new Map());
  useLayoutEffect(()=>{if(!dialog.current.open)dialog.current.showModal();},[]);
  function choose(id,key,value){
    setSelected(previous=>{
      const next=new Map(previous),fields={...next.get(id)};
      if(value===undefined)delete fields[key];
      else fields[key]=value;
      if(Object.keys(fields).length)next.set(id,fields);
      else next.delete(id);
      return next;
    });
  }
  const totalSelected=[...selected.values()].reduce((total,fields)=>total+Object.keys(fields).length,0);
  const breakdown=[
    review.repeated>0&&`파일 내 반복 ${review.repeated}건`,
    review.unchanged>0&&`기존 정보와 동일 ${review.unchanged}건`,
    review.ambiguous>0&&`근로자DB에 동일 주민등록번호가 여러 건인 경우 ${review.ambiguous}건`,
  ].filter(Boolean).join(', ');
  return <dialog ref={dialog} className="lw-direct-labor-dialog lw-worker-import-review" aria-labelledby={title}
    onCancel={event=>{event.preventDefault();onClose();}}>
    <header><h2 id={title}>근로자 엑셀 업로드 확인</h2><button type="button" aria-label="닫기" onClick={onClose}>×</button></header>
    <dl className="lw-worker-import-counts">
      <div><dt>신규 등록</dt><dd>{review.registrations.length}건</dd></div>
      <div><dt>기존 정보 변경</dt><dd>{review.updates}건</dd></div>
      <div><dt>중복</dt><dd>{review.duplicates}건</dd></div>
    </dl>
    {breakdown&&<p className="lw-worker-import-detail">{breakdown}</p>}
    {refreshed&&<p role="status" className="lw-worker-import-detail">근로자DB가 변경되어 비교 결과를 다시 불러왔습니다.</p>}
    {error&&<p role="alert" className="lw-worker-import-detail lw-direct-labor-error">{workbookWarningText(error)}</p>}
    <div className="lw-worker-import-comparisons">
      {review.comparisons.length>0?<table>
        <thead><tr><th scope="col">변경 항목</th><th scope="col">기존 값</th><th scope="col">엑셀 값</th></tr></thead>
        {review.comparisons.map(({id,name,maskedNumber,existing,fields},workerIndex)=><tbody key={id}>
          <tr className="lw-worker-import-person"><th colSpan={3} scope="rowgroup">
            {name}{maskedNumber&&<span>{maskedNumber}</span>}{!existing&&<span>신규 등록</span>}
          </th></tr>
          {fields.map(({key,label,current,candidates})=>{
            const choice=selected.get(id)?.[key],radioName=`${title}-${workerIndex}-${key}`;
            return <tr key={key}>
              <th scope="row">{label}</th>
              <td><label><input type="radio" name={radioName} checked={choice===undefined}
                aria-label={`${name} ${label} ${existing?'기존 값 유지':'기본값 유지'}`}
                onChange={()=>choose(id,key,undefined)}/>{current||'미입력'}</label></td>
              <td>{candidates.map(value=><label key={value}>
                <input type="radio" name={radioName} checked={choice===value} aria-label={`${name} ${label} 엑셀 값 ${value}`}
                  onChange={()=>choose(id,key,value)}/>{value}
              </label>)}</td>
            </tr>;
          })}
        </tbody>)}
      </table>:<p>{review.registrations.length?'신규 근로자 정보를 추가할 수 있습니다.':'반영할 신규 근로자나 변경 사항이 없습니다.'}</p>}
    </div>
    <footer>
      {review.comparisons.length>0&&<span aria-live="polite">선택한 변경 {totalSelected}개 항목</span>}
      <button type="button" onClick={onClose}>취소</button>
      <button type="button" className="lw-direct-labor-primary" disabled={!review.registrations.length&&!totalSelected}
        onClick={()=>onApply(selected)}>문서에 반영</button>
    </footer>
  </dialog>;
}
