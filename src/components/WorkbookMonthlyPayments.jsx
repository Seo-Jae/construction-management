import {useId,useLayoutEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import {PROCESS_STANDARDS} from '../config/laborStatementStandards';
import {formatLaborPaymentAmount as money,laborPaymentGapDetails} from '../utils/laborPaymentReview';

const number=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:0});

function householdLabel(households){
  const [first]=households;
  if(!first)return '–';
  const location=String(first.building).replace(/동$/,'')+'동 '+String(first.unit).replace(/호$/,'')+'호';
  return households.length>1?location+' 외 '+number.format(households.length-1)+'세대':location;
}

const processNames=new Map(PROCESS_STANDARDS.map(({code,label})=>[code,label]));
const processLabel=code=>processNames.has(code)?code+' '+processNames.get(code):code||'–';

function LinkedLaborTable({records,label,showTrade=false,showCodes=false}){
  return <table aria-label={label}>
    <thead><tr>{showCodes&&<th scope="col">관련 공종</th>}<th scope="col">연결 품목</th><th scope="col">사유</th><th scope="col">연결액</th></tr></thead>
    <tbody>{records.map(({item,trade,link})=><tr key={item.id+':'+link.payrollId}>
      {showCodes&&<td>{processLabel(link.relatedProcess)}<small>원가 {processLabel(link.costProcess)}</small></td>}
      <td>{item.label}{(item.description||showTrade)&&<small>{[showTrade&&trade,item.description].filter(Boolean).join(' · ')}</small>}</td>
      <td>{link.reason||'–'}</td><td>{money(link.amount)}</td>
    </tr>)}</tbody>
  </table>;
}

function GapSection({label,amount,children}){
  return <details className="lw-monthly-payment-group">
    <summary><span>{label}</span><strong>{amount?money(amount):'–'}</strong></summary>
    <div className="lw-monthly-payment-phase">{children||<p>해당 내역이 없습니다.</p>}</div>
  </details>;
}

function PaymentGapBody({directLinks,otherTradeLinks,outsideExpenses}){
  return <>
    <p className="lw-payment-gap-note">직영은 관련 공종 기준으로 집계합니다. 타 공종 품목에 연결한 직영은 두 상세 목록에 표시됩니다.</p>
    <GapSection label="직영 연결액" amount={directLinks.reduce((total,{link})=>total+link.amount,0)}>
      {directLinks.length>0&&<LinkedLaborTable records={directLinks} label="직영 연결액 상세" showTrade/>}
    </GapSection>
    <GapSection label="타 공종 품목 반영액" amount={otherTradeLinks.reduce((total,{link})=>total+link.amount,0)}>
      {otherTradeLinks.length>0&&<LinkedLaborTable records={otherTradeLinks} label="타 공종 품목 반영액 상세" showTrade showCodes/>}
    </GapSection>
    <GapSection label="계약 외 경비" amount={outsideExpenses.reduce((total,item)=>total+item.amount,0)}>
      {outsideExpenses.length>0&&<table aria-label="계약 외 경비 상세">
        <thead><tr><th scope="col">경비 항목</th><th scope="col">금월 금액</th></tr></thead>
        <tbody>{outsideExpenses.map(item=><tr key={item.id}>
          <td>{item.label}{item.description&&<small>{item.description}</small>}</td><td>{money(item.amount)}</td>
        </tr>)}</tbody>
      </table>}
    </GapSection>
  </>;
}

export default function WorkbookMonthlyPayments({popup,month,groups,reportRows=[],process,gap,onClose}){
  const dialog=useRef(null);
  const title=useId();
  useLayoutEffect(()=>{
    const modal=dialog.current;
    modal.showModal();
    return ()=>{if(modal.open)modal.close();};
  },[]);
  const difference=gap?laborPaymentGapDetails(reportRows,process):null;
  const constructionByCode=new Map(groups.map(group=>[group.code,group]));
  const rows=reportRows.filter(row=>!row._footer);
  const shown=rows.filter(row=>(row._hasLaborPayments||row._hasConstructionPayments)&&(!process||row.code===process));
  const ledgerTotal=difference?.ledgerTotal??shown.reduce((sum,row)=>sum+row.laborPaymentAmount,0);
  const constructionTotal=difference?.constructionTotal??shown.reduce((sum,row)=>sum+row.constructionPaymentAmount,0);
  const linksByRelated=new Map();
  for(const row of gap?[]:rows){
    for(const item of row.currentDetails){
      for(const link of item.links??[]){
        const code=link.relatedProcess||'';
        if(!linksByRelated.has(code))linksByRelated.set(code,[]);
        linksByRelated.get(code).push({item,trade:row.code+' '+row.label,code:row.code,link});
      }
    }
  }
  return createPortal(<dialog ref={dialog} className="lw-monthly-payment-dialog" data-gap={gap||undefined} aria-modal="true" aria-labelledby={title}
    onCancel={event=>{event.preventDefault();onClose();}}>
    <header>
      <div><h2 id={title}>{gap?'집행·지급 차액':'금월 노무지급 내역'}</h2>
        <p>{month.replace('-','년 ')}월{gap&&' · '+(process?(rows.find(row=>row.code===process)?.label||process):'전체 공종')}</p>
      </div>
      <button type="button" onClick={onClose} autoFocus>닫기</button>
    </header>
    <div className="lw-monthly-payment-body">
      {difference?<PaymentGapBody {...difference}/>:shown.length?shown.map(row=>{
        const construction=constructionByCode.get(row.code);
        const p20Groups=row.code==='P20'?[...linksByRelated].flatMap(([related,records])=>{
          const matches=records.filter(record=>record.code===row.code);
          return matches.length?[[related,matches]]:[];
        }).sort(([a],[b])=>(a||'Z').localeCompare(b||'Z')):[];
        const otherTradeLinks=(linksByRelated.get(row.code)??[]).filter(record=>record.code!==row.code);
        return <details key={row.code} className="lw-monthly-payment-group" open={Boolean(process)}>
          <summary>
            <span>{row.code===row.label?row.label:row.code+' '+row.label}</span>
            <strong>{row.laborPaymentAmount?money(row.laborPaymentAmount):'–'}</strong>
          </summary>
          {row.currentDetails.length>0&&<div className="lw-monthly-payment-phase">
            <table aria-label={row.label+' 금월 집계 품목'}>
              <thead><tr><th scope="col">집계 품목</th><th scope="col">금월 집행액</th></tr></thead>
              <tbody>{row.currentDetails.map(detail=><tr key={detail.id}>
                <td>{detail.label}{detail.description&&<small>{detail.description}</small>}
                  {detail.linkedAmount>0&&<small>명세서 연결액 {money(detail.linkedAmount)}</small>}
                  {detail.teamLinkedAmount>0&&<small>시공팀 연결액 {money(detail.teamLinkedAmount)}</small>}</td>
                <td>{money(detail.amount)}</td>
              </tr>)}</tbody>
            </table>
          </div>}
          {p20Groups.length>0&&<section className="lw-monthly-payment-phase">
            <h3>명세서 연결 · 관련 공종별</h3>
            {p20Groups.map(([code,records])=>{
              const label=code?code+' '+(processNames.get(code)??''):'관련 공종 미지정';
              const subtotal=records.reduce((sum,{link})=>sum+link.amount,0);
              return <details key={code} className="lw-monthly-payment-related">
                <summary><span>{label}</span><strong>{money(subtotal)}</strong></summary>
                <LinkedLaborTable records={records} label={label+' 연결 품목'}/>
              </details>;
            })}
          </section>}
          {otherTradeLinks.length>0&&<details className="lw-monthly-payment-phase lw-monthly-payment-related">
            <summary>
              <span>관련 공종으로 연결된 품목</span>
              <strong>{money(otherTradeLinks.reduce((sum,{link})=>sum+link.amount,0))}</strong>
            </summary>
            <LinkedLaborTable records={otherTradeLinks} label="관련 공종으로 연결된 품목" showTrade/>
          </details>}
          {construction&&<section className="lw-monthly-payment-phase">
            <h3><span>시공팀 지급작성</span><strong>{money(construction.total)}</strong></h3>
            {construction.phases.map(phase=><details key={phase.id} className="lw-monthly-payment-phase">
              <summary><span>{phase.label}</span><strong>{money(phase.total)}</strong></summary>
              <table aria-label={phase.label+' 시공팀 지급작성'}>
                <thead><tr><th scope="col">지급대상</th><th scope="col">세대</th><th scope="col">지급액</th></tr></thead>
                <tbody>{phase.records.map(record=><tr key={record.id}>
                  <td>{record.name||'–'}</td><td>{householdLabel(record.households)}</td><td>{money(record.net)}</td>
                </tr>)}</tbody>
              </table>
            </details>)}
          </section>}
        </details>;
      }):<p>해당 월에 반영된 노무지급 내역이 없습니다.</p>}
    </div>
    <footer>
      <div><span>내역서 기준 집행액</span><strong>{money(ledgerTotal)}</strong></div>
      <div><span>시공팀 지급작성액</span><strong>{money(constructionTotal)}</strong></div>
      {difference&&<div><span>집행·지급 차액</span><strong data-negative-amount={difference.amount<0||undefined}>{money(difference.amount)}</strong></div>}
    </footer>
  </dialog>,popup.document.body);
}
