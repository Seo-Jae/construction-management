import { useState } from 'react';
import { Dialog, Button } from '@mui/material';
import './ClaimImportDialog.css';

const number = n => Number(n).toLocaleString('ko-KR',{maximumFractionDigits:4});
const delta = n => (n>0?'+':'')+number(n);

export default function ClaimImportDialog({review, container, busy, onClose, onApply}) {
  const {details,sums,kept,imported,warnings,fileName,project,round} = review;
  const [filter,setFilter] = useState('전체');
  const [search,setSearch] = useState('');
  const [page,setPage] = useState(0);
  const groups = ['전체','추가','변경','삭제 후보','동일'];
  const count = name => name==='전체'?details.length:details.filter(d=>d.kind===name).length;
  const visible = details.filter(d=>(filter==='전체'||d.kind===filter)
    && [d.item.item_name,d.item.specification,d.formula].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const last = Math.max(0,Math.ceil(visible.length/50)-1);
  return <Dialog open container={container} onClose={busy?undefined:onClose} maxWidth={false}
    aria-labelledby="claim-review-title" className="claim-review-modal">
    <div className="claim-review">
      <header><strong id="claim-review-title">기성 양식 반영 전 검토</strong>
        <span>{project} · {round}회차 · {fileName}</span><Button disabled={busy} onClick={onClose} aria-label="닫기">✕</Button></header>
      <div className="cr-sums">{sums.map(({before,after},i)=><div key={i}>
        <b>{['계약 직접비','금회기성','누계기성'][i]}</b>
        <span>{number(before)} → <strong>{number(after)}원</strong></span>
        <em>{delta(after-before)}원</em></div>)}</div>
      <div className="cr-toolbar">{groups.map(g=><button type="button" aria-pressed={filter===g}
        key={g} onClick={()=>{setFilter(g);setPage(0);}}>{g} {count(g)}</button>)}
        <input aria-label="품목 검색" placeholder="품명 · 규격 · 수식 검색" value={search}
          onChange={e=>{setSearch(e.target.value);setPage(0);}}/></div>
      <div className="cr-list"><table><thead><tr>{['구분','품명 · 규격','금회 수량','반영 전 금액','반영 후 금액','금회 증감','금회 수식'].map(t=><th key={t}>{t}</th>)}</tr></thead>
      <tbody>{visible.slice(page*50,page*50+50).map(({item,old,kind,before,after,delta:diff,formula,kept:retained,input})=>
        <tr key={item.source_key}><td data-kind={kind}>{kind}</td>
          <td>{item.item_name} · {item.specification}
            {kind==='변경'&&<small>계약 증감 {delta(contract(item)-contract(old))}원</small>}</td>
          <td>{old && Number(old.current_quantity)!==Number(item.current_quantity) && number(old.current_quantity)+' → '}{number(item.current_quantity)}
            {retained && input!=null && input!==item.current_quantity && <small>파일 {number(input)}</small>}</td>
          <td>{number(before)}</td><td>{number(after)}</td><td>{delta(diff)}</td>
          <td>{formula?<>{retained?'유지':'신규'} {formula}</>:'–'}</td></tr>)}
          {!visible.length&&<tr><td colSpan={7}>표시할 품목이 없습니다.</td></tr>}</tbody></table></div>
      <div className="cr-info"><span>기존 수식 유지 {kept}건 · 엑셀 수식 반영 {imported}건</span>
        <Button disabled={!page} onClick={()=>setPage(page-1)}>이전</Button>{page+1} / {last+1}
        <Button disabled={page===last} onClick={()=>setPage(page+1)}>다음</Button></div>
      {count('삭제 후보')>0&&<p>삭제 후보 {count('삭제 후보')}개는 파일에서 빠진 품목입니다. 기존 내역과 연결을 유지합니다.</p>}
      {(warnings.length>0||review.error)&&<p role="alert">{review.error||warnings.slice(0,2).join(' · ')}</p>}
      <footer><span>반영 시 계약 품목이 동기화됩니다. 기성은 회차 저장을 눌러 저장하세요.</span>
        <Button variant="outlined" disabled={busy} onClick={onClose}>취소</Button>
        <Button variant="contained" disabled={busy||!!warnings.length} onClick={onApply}>{busy?'반영 중':'검토 내역 반영'}</Button></footer>
    </div>
  </Dialog>;
}

function contract(item) {
  return ['material','labor','expense'].reduce((sum,k)=>sum+Number(item['contract_'+k+'_amount']||0),0);
}
