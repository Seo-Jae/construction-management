import {worksheetFunctionNames} from '../utils/workbookExpression';
import {useLayoutEffect,useRef,useState} from 'react';
import {MAX_INSERT_IMAGE_BYTES,SHAPES,RANGE_KINDS,cleanInsertedObject,seriesFromRows,summarizeInsertedRows} from '../utils/laborWorkbookInsert';
import {parseFormula} from '../utils/workbookExpression';
import {FUNCTION_GROUPS} from './WorkbookCommandTabs';

const LABELS={table:'표',pivot:'피벗 집계',pivotChart:'피벗 차트',recommend:'추천 차트',image:'그림',shape:'도형',diagram:'흐름도',bar:'막대 차트',line:'꺾은선 차트',pie:'원형 차트',
  sparkLine:'꺾은선 스파크라인',sparkColumn:'열 스파크라인',sparkWin:'승패 스파크라인',
  link:'셀 링크',text:'텍스트 상자',wordArt:'강조 텍스트',formula:'수식 삽입',symbol:'기호'};
export const INSERT_GROUPS=[
  ['표',['table','pivot']],
  ['일러스트레이션',['image','shape','diagram']],
  ['차트',['recommend','bar','line','pie','pivotChart']],
  ['스파크라인',['sparkLine','sparkColumn','sparkWin']],
  ['링크',['link']],
  ['텍스트',['text','wordArt']],
  ['기호',['formula','symbol']],
].map(([name,tools])=>[name,tools.map(kind=>({kind,label:LABELS[kind]}))]);
const SYMBOLS=['±','×','÷','≠','≤','≥','≈','√','∞','π','Ω','㎡','㎥','℃','°','‰','※','✓','□','■','○','●','△','→','₩'];
const COLORS=['#176387','#4b8c65','#c77832','#845ba5','#b34f61','#627288','#2c8d89'];
const asText=value=>String(value??'');
const isDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(asText(value));

function TableView({object}){
  const {headers,rows}=object;
  const [search,setSearch]=useState(''),[field,setField]=useState(-1),[value,setValue]=useState(null);
  const [sort,setSort]=useState(null),[dateColumn,setDateColumn]=useState(-1),[from,setFrom]=useState(''),[to,setTo]=useState('');
  const dateColumns=headers.map((_,i)=>i).filter(i=>rows.some(row=>isDate(row[i])));
  const values=field<0?[]:[...new Set(rows.map(row=>asText(row[field])))];
  const displayed=rows.filter(row=>
    (!search||row.some(cell=>asText(cell).toLowerCase().includes(search.toLowerCase())))&&
    (field<0||value===null||asText(row[field])===value)&&
    (dateColumn<0||(!from&&!to)||(isDate(row[dateColumn])&&(!from||row[dateColumn]>=from)&&(!to||row[dateColumn]<=to))));
  if(sort)displayed.sort((a,b)=>(typeof a[sort.field]==='number'&&typeof b[sort.field]==='number'?a[sort.field]-b[sort.field]:
    asText(a[sort.field]).localeCompare(asText(b[sort.field]),'ko',{numeric:true}))*sort.direction);
  return <>
    <div className="lw-insert-filters">
      <input aria-label="표에서 찾기" placeholder="표에서 찾기" value={search} onChange={e=>setSearch(e.target.value)}/>
      <label>필터 열 <select value={field} onChange={e=>{setField(Number(e.target.value));setValue(null);}}>
        <option value={-1}>전체 열</option>{headers.map((header,i)=><option key={i} value={i}>{header}</option>)}
      </select></label>
      {field>=0&&<label>값 <select value={value===null?-1:values.indexOf(value)} onChange={e=>setValue(values[Number(e.target.value)]??null)}>
        <option value={-1}>전체</option>{values.map((entry,i)=><option key={i} value={i}>{entry||'(빈 셀)'}</option>)}
      </select></label>}
      {!!dateColumns.length&&<label>날짜 열 <select value={dateColumn} onChange={e=>setDateColumn(Number(e.target.value))}><option value={-1}>전체 기간</option>
        {dateColumns.map(i=><option key={i} value={i}>{headers[i]}</option>)}</select></label>}
      {dateColumn>=0&&<><input type="date" aria-label="시작 날짜" value={from} onChange={e=>setFrom(e.target.value)}/>
        <input type="date" aria-label="종료 날짜" value={to} onChange={e=>setTo(e.target.value)}/></>}
    </div>
    <div className="lw-insert-table"><table><thead><tr>{headers.map((header,i)=><th key={i} aria-sort={sort?.field===i?(sort.direction===1?'ascending':'descending'):'none'}>
      <button type="button" onClick={()=>setSort({field:i,direction:sort?.field===i?-sort.direction:1})}>{header}{sort?.field===i&&(sort.direction===1?' ↑':' ↓')}</button>
    </th>)}</tr></thead><tbody>{displayed.map((row,r)=><tr key={r}>{headers.map((_,i)=><td key={i}>{row[i]}</td>)}</tr>)}</tbody></table></div>
    <span role="status">{displayed.length} / {rows.length}행</span>
  </>;
}

function PivotView({object,chart=false}){
  const [groupField,setGroupField]=useState(0),[valueField,setValueField]=useState(Math.min(1,object.headers.length-1));
  const [operation,setOperation]=useState('sum');
  const values=summarizeInsertedRows(object.rows,groupField,valueField,operation);
  const options=object.headers.map((header,i)=><option key={i} value={i}>{header}</option>);
  return <>
    <div className="lw-insert-filters">
      <label>그룹 열 <select value={groupField} onChange={e=>setGroupField(Number(e.target.value))}>{options}</select></label>
      <label>값 열 <select value={valueField} disabled={operation==='count'} onChange={e=>setValueField(Number(e.target.value))}>{options}</select></label>
      <label>집계 <select value={operation} onChange={e=>setOperation(e.target.value)}><option value="sum">합계</option><option value="count">행 개수</option><option value="average">평균</option></select></label>
    </div>
    {chart?<Chart object={{kind:'bar',rows:values.map(row=>[row.label,row.value])}}/>:
      <div className="lw-insert-table"><table><thead><tr><th>{object.headers[groupField]}</th><th>집계 결과</th></tr></thead>
        <tbody>{values.map((row,i)=><tr key={i}><td>{row.label}</td><td>{row.value.toLocaleString('ko-KR',{maximumFractionDigits:2})}</td></tr>)}</tbody>
      </table></div>}
  </>;
}

function Chart({object}){
  const series=seriesFromRows(object.rows);
  const spark=object.kind.startsWith('spark');
  const width=420,height=spark?90:210;
  const data=object.kind==='sparkWin'?series.map(point=>({...point,value:Math.sign(point.value)})):series;
  const high=Math.max(0,...data.map(point=>point.value)),low=Math.min(0,...data.map(point=>point.value));
  const top=8,bottom=height-12,step=(width-22)/Math.max(1,data.length);
  const y=value=>bottom-(high===low?0:(value-low)/(high-low))*(bottom-top);
  const points=data.map((point,index)=>({x:11+step*(index+0.5),y:y(point.value),...point}));
  if(!data.length)return <p>차트에 표시할 숫자가 없습니다.</p>;
  if(object.kind==='pie'){
    const slices=data.filter(point=>point.value>0);
    const total=slices.reduce((sum,point)=>sum+point.value,0);
    if(!total)return <p>원형 차트에 표시할 양수가 없습니다.</p>;
    let angle=0;
    const segments=slices.map(({value},i)=>{const start=angle;angle+=value/total*360;return COLORS[i%COLORS.length]+' '+start+'deg '+angle+'deg';});
    return <div className="lw-insert-pie">
      <div aria-hidden="true" style={{background:'conic-gradient('+segments.join(',')+')'}}/>
      <ul>{slices.map(({label,value},i)=><li key={i}><span style={{background:COLORS[i%COLORS.length]}}/>{label} · {value.toLocaleString('ko-KR')}</li>)}</ul>
    </div>;
  }
  const line=['line','sparkLine'].includes(object.kind);
  return <>
    <div className="lw-insert-chart" aria-hidden="true" style={{width,height}}>
      <div className="lw-chart-zero" style={{top:y(0)}}/>
      {points.map((point,i)=>{
        const next=points[i+1];
        return line?<div key={i}>
          {next&&<i className="lw-chart-segment" style={{left:point.x,top:point.y,width:Math.hypot(next.x-point.x,next.y-point.y),transform:'rotate('+Math.atan2(next.y-point.y,next.x-point.x)+'rad)'}}/>}
          <i className="lw-chart-point" style={{left:point.x,top:point.y}} title={point.label+' · '+point.value}/>
        </div>:<i key={i} className="lw-chart-bar" title={point.label+' · '+point.value} style={{
          left:point.x-step*0.34,width:step*0.68,top:Math.min(y(0),point.y),height:Math.max(1,Math.abs(y(0)-point.y)),
          background:point.value<0?COLORS[4]:COLORS[0]}}/>;
      })}
    </div>
    <details className="lw-chart-values"><summary>차트 값 {series.length}개</summary>
      <ul>{series.map(({label,value},i)=><li key={i}>{label} · {value.toLocaleString('ko-KR')}</li>)}</ul>
    </details>
  </>;
}

function InsertedView({object,tools,onClose}){
  if(object.kind==='table')return <TableView object={object}/>;
  if(['pivot','pivotChart'].includes(object.kind))return <PivotView object={object} chart={object.kind==='pivotChart'}/>;
  if(RANGE_KINDS.includes(object.kind))return <Chart object={object}/>;
  if(object.kind==='image')return <img className="lw-insert-image" src={object.data} alt={object.title||'삽입한 그림'}/>;
  if(object.kind==='link')return <button className="primary" type="button" disabled={!tools.validAddress(object.text)} onClick={()=>{tools.jump(object.text);onClose();}}>{object.text} 셀로 이동</button>;
  if(object.kind==='diagram')return <div className="lw-insert-flow">{object.text.split(/\n|→/).map(s=>s.trim()).filter(Boolean).slice(0,8).map((step,i)=><span key={i}>{step}</span>)}</div>;
  if(object.kind==='shape')return <div className="lw-insert-shape" data-shape={object.shape}>{object.text||object.shape}</div>;
  return <div className={'lw-insert-text '+(object.kind==='wordArt'?'lw-insert-word-art':'')}>{object.text}</div>;
}

export default function WorkbookInsertDialog({kind,tools,onClose,onInserted,functionGroup}){
  const dialog=useRef(null);
  useLayoutEffect(()=>{dialog.current?.focus({preventScroll:true});},[]);
  const current=tools.current;
  const view=kind==='view', isRange=RANGE_KINDS.includes(kind)||kind==='recommend';
  const [title,setTitle]=useState(''),[text,setText]=useState(kind==='formula'?'=':''),[shape,setShape]=useState(SHAPES[0]);
  const [image,setImage]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [range]=useState(()=>isRange?tools.readRange():null);
  const [firstHeader,setFirstHeader]=useState(false);
  const [chartKind,setChartKind]=useState(()=>range?.rows.some(row=>row.some(isDate))?'line':'bar');
  const outputKind=kind==='recommend'?chartKind:kind;
  const label=view?(current.title||LABELS[current.kind]):LABELS[kind];
  async function loadImage(file){
    if(!file)return;
    setImage('');setError('');
    if(!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type)||file.size>MAX_INSERT_IMAGE_BYTES){
      setError('PNG, JPG, WebP 또는 GIF를 192KB 이하로 선택하세요.');
      return;
    }
    setBusy(true);
    try{
      const data=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);
        reader.onerror=()=>reject(Error('그림 파일을 읽지 못했습니다.'));
        reader.readAsDataURL(file);
      });
      if(!cleanInsertedObject({kind:'image',data}))throw Error('그림 파일 형식을 확인하세요.');
      setImage(data);
      setTitle(file.name);
    }catch(failure){setError(failure.message);}
    finally{setBusy(false);}
  }
  function submit(){
    setError('');
    try{
      if(kind==='symbol'||kind==='formula'){
        if(kind==='formula'){if(!text.startsWith('='))throw Error('수식은 = 기호로 시작해야 합니다.');parseFormula(text);}
        if(!text)throw Error('삽입할 값을 선택하세요.');
        if(!tools.writeValue(text))return;
      }else{
        const object=cleanInsertedObject({kind:outputKind,title,text,shape,data:image,
          headers:firstHeader?range?.headers.map((header,i)=>asText(range.rows[0]?.[i])||header):range?.headers,
          rows:firstHeader?range?.rows.slice(1):range?.rows});
        if(!object)throw Error('삽입할 값과 선택 범위를 확인하세요.');
        if(kind==='link'&&!tools.validAddress(object.text))throw Error('현재 시트에서 이동할 수 있는 셀 주소를 입력하세요.');
        if(!isRange&&!['image','shape','link'].includes(kind)&&!object.text)throw Error('삽입할 내용을 입력하세요.');
        if(kind==='diagram'&&object.text.split(/\n|→/).filter(s=>s.trim()).length<2)throw Error('흐름도에 두 단계 이상을 입력하세요.');
        if(isRange&&!['table','pivot','pivotChart'].includes(kind)&&(!seriesFromRows(object.rows).length||(outputKind==='pie'&&!seriesFromRows(object.rows).some(point=>point.value>0)))){
          throw Error(outputKind==='pie'?'원형 차트에는 양수가 필요합니다.':'숫자가 포함된 셀 범위를 선택하세요.');
        }
        if(!tools.writeObject(object))return;
        onInserted();
        return;
      }
      onClose();
    }catch(failure){setError(failure.message);}
  }
  return <div className="sheet-dialog-backdrop lw-insert-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <section className="sheet-dialog lw-insert-dialog" tabIndex={-1} ref={dialog} role="dialog" aria-modal="true" aria-label={label}
      onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}}}
      onPaste={e=>{e.stopPropagation();if(kind==='image'){const file=[...e.clipboardData.files].find(f=>f.type.startsWith('image/'));if(file){e.preventDefault();loadImage(file);}}}}>
      <header><h3>{label}</h3><span>{tools.address}</span></header>
      {view?<><InsertedView object={current} tools={tools} onClose={onClose}/>
        <footer>{tools.canChange&&<button type="button" onClick={()=>{if(tools.writeObject(null))onClose();}}>삽입 항목 삭제</button>}<button type="button" onClick={onClose}>닫기</button></footer></>:
        <form onSubmit={e=>{e.preventDefault();submit();}}>
          {isRange&&<>
            <p>{range?.rows.length||0}행 × {range?.headers.length||0}열의 현재 값을 삽입합니다.</p>
            {range?.overLimit&&<p role="alert">100행 × 12열 이내의 범위를 선택하세요.</p>}
            {['table','pivot','pivotChart'].includes(kind)&&range?.rows.length>1&&<label><input type="checkbox" checked={firstHeader} onChange={e=>setFirstHeader(e.target.checked)}/> 첫 행을 머리글로 사용</label>}
          </>}
          {kind==='recommend'&&<label>차트 종류 <select value={chartKind} onChange={e=>setChartKind(e.target.value)}>
            {['bar','line','pie'].map(type=><option key={type} value={type}>{LABELS[type]}</option>)}
          </select></label>}
          {kind==='image'&&<><label>그림 파일 <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e=>loadImage(e.target.files?.[0])}/></label>
            <p>캡처한 그림도 이 창에 붙여넣을 수 있습니다. 파일 한도는 192KB입니다.</p>
            {image&&<img className="lw-insert-image" src={image} alt="삽입할 그림 미리보기"/>}</>}
          {!['symbol','formula'].includes(kind)&&<label>제목 <input maxLength={100} value={title} onChange={e=>setTitle(e.target.value)}/></label>}
          {kind==='shape'&&<label>도형 종류 <select value={shape} onChange={e=>setShape(e.target.value)}>{SHAPES.map(item=><option key={item}>{item}</option>)}</select></label>}
          {['text','wordArt','shape','diagram'].includes(kind)&&<label>{kind==='diagram'?'단계별 텍스트 (한 줄에 한 단계)':'내용'}
            <textarea rows={4} maxLength={1000} value={text} onChange={e=>setText(e.target.value)}/></label>}
          {kind==='link'&&<label>현재 시트의 이동 주소 <input required placeholder="A1" maxLength={9} value={text} onChange={e=>setText(e.target.value)}/></label>}
          {kind==='formula'&&<>
            {functionGroup&&<label>함수 <select aria-label="함수 선택" value=""
              onChange={event=>{if(event.target.value)setText('='+event.target.value+'()');}}>
              <option value="">함수를 선택하세요</option>
              {(FUNCTION_GROUPS[functionGroup]||worksheetFunctionNames.map(name=>[name])).map(([name,args])=>
                <option key={name} value={name}>{args?name+"("+args+")":name}</option>)}
            </select></label>}
            <label>수식 <input required maxLength={1000} value={text} onChange={e=>setText(e.target.value)} placeholder="=SUM(A1:A5)"/></label>
          </> }
          {kind==='symbol'&&<div className="lw-insert-symbols" role="group" aria-label="기호 선택">{SYMBOLS.map(symbol=>
            <button type="button" key={symbol} aria-pressed={text===symbol} onClick={()=>setText(symbol)}>{symbol}</button>)}</div>}
          {error&&<p role="alert" className="lw-issue">{error}</p>}
          <footer><button className="primary" type="submit" disabled={busy||range?.overLimit}>{current&&!['formula','symbol'].includes(kind)?'교체':'삽입'}</button><button type="button" onClick={onClose}>취소</button></footer>
        </form>}
    </section>
  </div>;
}
