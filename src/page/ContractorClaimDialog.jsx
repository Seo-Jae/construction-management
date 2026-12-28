import { confirmIn } from '../utils/erpFeedback.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import ExcelJS from 'exceljs';
import { claimAmount } from '../utils/progressClaimReview.js';
import { auditClaim, blocks, detectFormat, makeRegistration, range, readContractorClaim } from '../utils/contractorClaim.js';
import { checkProjectFormat, saveProjectFormat } from '../utils/projectClaimFormat.js';
import { supabase } from '../supabaseClient.js';
import './ContractorClaimDialog.css';

const amount = n => n == null ? '—' : n.toLocaleString('ko-KR');
const money = n => n == null ? '대조 불가' : amount(n)+'원';
const errorMessage = e => e.message || '파일을 읽지 못했습니다.';

function compare(book, format, profile) {
  if (!book) return {};
  let claim;
  try {
    claim = readContractorClaim(book,format,profile);
    return { claim, registration: !profile && makeRegistration(claim) };
  } catch (error) {
    return { claim, problem: errorMessage(error) };
  }
}

function Totals({label, values}) {
  return <tr><th>{label}</th>{values.slice(1).map((v,i) => <td key={i}>{amount(v)}</td>)}</tr>;
}

function CarryReview({profile, claim, audit, previous, filter, setFilter}) {
  const issues = audit.rows.filter(r => r.errors.length).length;
  return <>
    <h3>회차별 검산 <small>직접비 · 원</small></h3>
    <table className="cc-totals"><thead><tr><th>구분</th><th>전회 누계</th><th>금회</th><th>누계</th></tr></thead>
      <tbody>
        <Totals label={profile.round+'회 등록본'} values={profile.totals}/>
        {audit.savedTotals && <Totals label={claim.round-1+'회 저장본'} values={audit.savedTotals}/>}
        <Totals label={claim.round+'회 업로드'} values={claim.totals}/>
      </tbody>
    </table>
    <div className="cc-sums">
      {audit.delta != null && <div><span>{claim.round}회 전회 − {profile.round}회 등록 누계</span><b className={audit.delta ? 'cc-warn' : 'cc-good'}>{money(audit.delta)}</b></div>}
      <div><span>{claim.round}회 전회 − {claim.round-1}회 저장 누계</span><b className={audit.savedDelta ? 'cc-warn' : 'cc-good'}>{previous.loading ? '조회 중' : money(audit.savedDelta)}</b></div>
    </div>
    <h3>품목 연결 결과 <small>구분 · 품명 · 규격 · 단위 · 계약수량</small></h3>
    <div className="cc-filters">
      {[[0,'전체',audit.rows.length],[1,'자동 연결',audit.matched],[2,'등록본 차이',audit.differences],[3,'확인 필요',issues+audit.missing.length]].map(([v,name,n]) =>
        <button type="button" key={v} aria-pressed={filter===v} disabled={!n} onClick={()=>setFilter(v)}>{name}<strong>{n}</strong></button>)}
    </div>
    {previous.problem && <p className="cc-alert">{previous.problem}</p>}
    {audit.missing.length > 0 && <details className="cc-alert"><summary>업로드에 없는 등록 품목 {audit.missing.length}개</summary>
      {audit.missing.map(r=><div key={r.source}>{r.row}행 · {r.source.split('|').slice(0,3).join(' · ')}</div>)}</details>}
    {audit.savedTotals && previous.items.length !== claim.items.length && <p className="cc-alert">저장본 {previous.items.length}행과 업로드 {claim.items.length}행의 품목 수가 다릅니다.</p>}
    {!!audit.differences && <p className="cc-alert">등록본과 다른 {audit.differences}개 품목은 ‘등록본 차이’에서 확인하세요.</p>}
  </>;
}

function Preview({claim, audit, filter}) {
  const [query,setQuery] = useState('');
  const rows = audit?.rows || claim.items.map(item=>({item,errors:item.validation_errors}));
  const matches = rows.filter(({item,linked,different,errors}) =>
    [true,linked,different,errors.length][filter] &&
    [item.classification,item.item_name,item.specification,item.source_row_no].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="cc-preview">
    <h3>엑셀 원본 <small>{matches.length} / {rows.length}행 · 직접비</small>
      <input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="행 · 구분 · 품명 · 규격 검색" aria-label="원본 품목 검색"/>
    </h3>
    <div className="cc-scroll" key={filter}>
      <table><thead><tr>{['행','구분','품명 · 규격','단위','계약수량',...(audit?['등록 누계']:[]),'전회 누계',...(audit?['등록본 차액']:[]),'금회','누계'].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{matches.map(({item,ref,errors,delta,different,savedDelta,saved})=>
          <tr key={item.source_row_no} className={errors.length?'cc-error':different?'cc-changed':''}>
            <td>{item.source_row_no}</td><td>{item.classification}</td>
            <td><b>{item.item_name}</b><small>{item.specification}</small>
              {errors.length>0 && <small className="cc-warn">{errors.join(' · ')}</small>}
              {savedDelta != null && savedDelta !== 0 && <small>저장본 차액 {money(savedDelta)}</small>}
              {saved && Math.abs(item.previous_quantity-saved.cumulative_quantity)>0.00001 && <small>저장 수량 {amount(Number(saved.cumulative_quantity))} → 전회 {amount(item.previous_quantity)}</small>}
              {different && Math.abs(item.previous_quantity-ref.end[0])>0.00001 && <small>등록 누계 수량 {amount(ref.end[0])} → 전회 {amount(item.previous_quantity)}</small>}
            </td>
            <td>{item.unit}</td><td>{amount(item.contract_quantity)}</td>
            {audit && <td title={ref ? '등록본 '+ref.row+'행' : undefined}>{amount(ref?.end.slice(1).reduce((a,b)=>a+b,0))}</td>}
            <td>{amount(claimAmount(item,'previous'))}</td>
            {audit && <td className={different?'cc-warn':''}>{amount(delta)}</td>}
            <td>{amount(claimAmount(item,'current'))}</td><td>{amount(claimAmount(item,'cumulative'))}</td>
          </tr>)}</tbody>
      </table>
      {!matches.length && <p>해당하는 원본 행이 없습니다.</p>}
    </div>
  </section>;
}

export default function ContractorClaimDialog({site,initialShared,initial,claims,onClose,onApply,canApply}) {
  const dialog = useRef(null);
  const picker = useRef(null);
  const [shared,setShared] = useState(initialShared);
  const profile = shared.registration;
  const mayRegister = profile ? shared.canEdit : shared.canCreate;
  const [setup,setSetup] = useState(!profile);
  const [file,setFile] = useState(initial);
  const [format,setFormat] = useState(()=>profile?.format || (initial && detectFormat(initial.book)));
  const [checked,setChecked] = useState(false);
  const [filter,setFilter] = useState(0);
  const [loading,setLoading] = useState(false);
  const [pending,setPending] = useState(false);
  const [message,setMessage] = useState('');
  const [prior,setPrior] = useState(null);
  const baseline = setup ? null : profile;
  const {claim,registration,problem} = useMemo(()=>compare(file?.book,format,baseline),[file,format,baseline]);
  const previousId = baseline && claim && claims.find(c=>Number(c.claim_no)===claim.round-1)?.id;
  useEffect(()=>{
    const el = dialog.current;
    el.showModal();
    return ()=>el.close();
  },[]);
  useEffect(()=>{
    if (!previousId) return;
    let active = true;
    (async()=>{
      try {
        const {data,error} = await supabase.rpc('get_progress_claim_detail',{p_claim_id:previousId});
        if (error || !data?.items?.length) throw Error();
        if (active) setPrior({id:previousId,items:data.items});
      } catch {
        if (active) setPrior({id:previousId,problem:'직전 저장본 조회에 실패했습니다. 다시 업로드해 주세요.'});
      }
    })();
    return ()=>{active=false;};
  },[previousId,file]);
  const previous = !previousId ? {} : prior?.id === previousId ? prior : {loading:true};
  const audit = useMemo(()=>baseline && claim && auditClaim(baseline,claim,previous.items),[baseline,claim,previous.items]);

  const reset = isSetup => {
    setFile(null); setFilter(0); setChecked(false); setSetup(isSetup); setPrior(null);
    setMessage(''); setFormat(isSetup ? null : profile.format);
  };
  const openFile = async event => {
    const source = event.target.files?.[0];
    event.target.value = '';
    if (!source || pending) return;
    reset(setup);
    setLoading(true);
    try {
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(new Uint8Array(await source.arrayBuffer()));
      setFormat(baseline?.format || detectFormat(book));
      setFile({name:source.name,book});
    } catch { setMessage('엑셀 파일을 열지 못했습니다. 원본을 확인해 주세요.'); }
    finally { setLoading(false); }
  };
  const register = async () => {
    if (pending || !mayRegister || !checked) return;
    if (profile && !await confirmIn(dialog.current.ownerDocument.defaultView, site+'의 모든 담당자가 사용하는 양식을 교체할까요? 기존 기성 자료는 유지됩니다.')) return;
    setPending(true);
    try {
      const result = await saveProjectFormat(supabase,site,shared,registration);
      setShared(result); setFile(null); setChecked(false); setSetup(false);
      setMessage(registration.round+'회차 양식을 현장에 공유했습니다. 다음 회차 원본을 선택하세요.');
    } catch (e) { setMessage(errorMessage(e)); }
    finally { setPending(false); }
  };
  const mismatch = claim?.detailRound && claim.detailRound !== claim.round;
  const transferable = shared.canCreate && audit && !audit.blocked && !previous.loading && !previous.problem && canApply(claim);
  const apply = async () => {
    if (pending || !transferable || !checked) return;
    setPending(true);
    try {
      await checkProjectFormat(supabase,site,shared.revision);
      if (dialog.current?.open) await onApply(claim,audit,file.name);
    } catch (e) { setMessage(errorMessage(e)); }
    finally { setPending(false); }
  };
  const update = patch => {setFormat({...format,...patch});setChecked(false);setMessage('');};
  return <dialog ref={dialog} className="cc-dialog" aria-label="원청 기성청구서" onCancel={e=>{e.preventDefault();if (!pending) onClose();}}>
    <header><strong>원청 기성청구서</strong><span>{site} · 현장 공용</span><button disabled={pending} onClick={onClose} aria-label="검산 닫기">×</button></header>
    <nav inert={pending}>
      <button disabled={loading || !mayRegister} aria-pressed={setup} onClick={()=>reset(true)}>{profile?'양식 재등록':'최초 등록'}</button>
      <button disabled={loading || !profile} aria-pressed={!setup} onClick={()=>reset(false)}>회차 업로드</button>
      <span title={file?.name}>{file?.name || (profile && !setup ? profile.round+'회차 양식 · '+profile.project : '갑지와 내역서를 포함한 엑셀 원본')}</span>
      <input hidden ref={picker} type="file" accept=".xlsx,.xlsm" onChange={openFile}/>
      <button className="cc-primary" disabled={loading || (setup && !mayRegister)} onClick={()=>picker.current.click()}>{loading?'읽는 중…':setup?'기준 엑셀 선택':'회차 엑셀 선택'}</button>
    </nav>
    <main inert={pending}>
      {claim ? <Preview key={file.name} claim={claim} audit={audit} filter={filter}/> :
        <section className="cc-empty"><strong>{problem || message || (setup?'기준 회차의 원본을 선택하세요.':'검산할 기성청구서를 선택하세요.')}</strong>
          <span>{setup?'직접공사비 상세 품목과 전회·금회·누계 열을 확인한 뒤 등록합니다.':'등록한 양식으로 품목을 연결하고 직전 회차의 누계와 대조합니다.'}</span></section>}
      <aside>
        {audit && <CarryReview {...{profile,claim,audit,previous,filter,setFilter}}/>}
        <h3>{setup?'현장 양식 설정':'등록 양식'}<small>{claim && claim.month+' · '+claim.round+'회차'}</small></h3>
        {format && <div className="cc-config">
          {['cover','sheet'].map((k,i)=><label key={k}>{i?'내역서':'갑지 · A1'}
            {setup ? <select value={format[k]} onChange={e=>update({[k]:e.target.value})}>{file.book.worksheets.map(s=><option key={s.id}>{s.name}</option>)}</select>:<b>{format[k]}</b>}
          </label>)}
          {setup ? blocks.map((name,i)=><label key={name}>{name}
            <select value={format.starts[i]} onChange={e=>update({starts:format.starts.map((c,j)=>i===j?Number(e.target.value):c)})}>
              {Array.from({length:Math.min(124,Math.max(29,file.book.getWorksheet(format.sheet).columnCount)-4)},(_,j)=><option key={j} value={j+5}>{range(j+5,i)}열</option>)}
            </select></label>) : <small>{blocks.map((b,i)=>b+' '+range(format.starts[i],i)).join(' · ')}</small>}
        </div>}
        {claim && <p>{claim.project}<br/>계약 직접비 <b>{money(claim.totals[0])}</b> · 소계 및 간접비 제외</p>}
        {registration && <table className="cc-totals"><thead><tr><th>구분</th><th>전회 누계</th><th>금회</th><th>누계</th></tr></thead><tbody><Totals label={claim.round+'회 원본'} values={claim.totals}/></tbody></table>}
        {!!mismatch && <p className="cc-alert">내역서 제목은 {claim.detailRound}회차입니다. 갑지의 {claim.round}회차를 기준으로 읽었습니다.</p>}
        {claim && problem && <p className="cc-alert">{problem}</p>}
        {setup && <p>양식 설정과 품목별 검산 기준을 이 현장의 기성 담당자와 공유합니다. 엑셀 원본은 업로드하지 않습니다.</p>}
        {!mayRegister && <p>{profile?'공유 양식 교체에는 기성 수정 권한이 필요합니다.':'최초 등록에는 기성 작성 권한이 필요합니다.'}</p>}
      </aside>
    </main>
    <footer>{claim && <label className="cc-check"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>현장명과 갑지 {claim.round}회차{audit?.differences?' 및 이월 차이':''}를 확인했습니다.</label>}
      <span role="status">{pending?'현장 양식 확인 중…':file && message ? message : setup?'현장 공용 양식　|　기존 기성 자료 유지':
      !shared.canCreate?'조회 전용 · 기성 작성 권한이 필요합니다.':
      audit && !transferable ? audit.blocked || previous.problem ? '이월 금액 또는 품목 확인 필요 · 작성 반영 보류' : previous.loading ? '저장본을 대조하고 있습니다.' : '조회 전용 · 같은 연월의 미저장 신규 회차에서만 작성할 수 있습니다.' : '검산 후 작성 화면에만 불러옵니다. 저장은 별도입니다.'}</span>
      <button disabled={pending} onClick={onClose}>닫기</button>
      {setup ? <button className="cc-primary" disabled={pending || !mayRegister || !registration || !checked || loading} onClick={register}>양식 등록</button> :
        <button className="cc-primary" disabled={pending || !transferable || !checked || loading} onClick={apply}>작성 화면에 반영</button>}
    </footer>
  </dialog>;
}
