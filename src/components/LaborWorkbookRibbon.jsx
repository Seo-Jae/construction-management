import {useState} from 'react';
import LaborSheetFormatting from './LaborSheetFormatting';
const TABS=['홈','삽입','페이지 레이아웃','수식','데이터','검토','보기'];
export default function LaborWorkbookRibbon({meta={},disabled=true,onFormat=()=>{},onNote=()=>{},onAdd,onRemove,onCopy,onPaste,onClear,onFill,canSelect=false,query='',onSearch,freeze,onFreeze,gridlines,onGridlines,onPrint,onFit,onFormula,onRefresh,readonly=false}){
  const [tab,setTab]=useState('홈'),[fold,setFold]=useState(false);
  const group=(name,children)=><div className="lw-ribbon-group"><div>{children}</div><small>{name}</small></div>;
  return <div className="lw-ribbon"><div className="lw-ribbon-tabs" role="tablist" aria-label="리본 메뉴">{TABS.map(t=><button role="tab" aria-selected={tab===t} key={t} onClick={()=>{setTab(t);setFold(false);}}>{t}</button>)}<span className="spacer"/><button aria-label={fold?'리본 펼치기':'리본 접기'} onClick={()=>setFold(!fold)}>{fold?'⌄':'⌃'}</button></div>
    {!fold&&<div className="lw-ribbon-body">
      {tab==='홈'&&<>{group('클립보드',<><button disabled={!onPaste||disabled} onClick={onPaste}>▣<br/>붙여넣기</button><button disabled={!canSelect||!onCopy} onClick={onCopy}>복사</button></>)}{group('글꼴 · 맞춤 · 표시 형식',<LaborSheetFormatting meta={meta} disabled={disabled} onFormat={onFormat} onNote={onNote}/>)}{group('편집',<><button disabled={!onFill||disabled} onClick={onFill}>아래로 채우기</button><button disabled={!onClear||disabled} onClick={onClear}>내용 지우기</button></>)}</>}
      {tab==='삽입'&&group('행',<><button disabled={!onAdd||readonly} onClick={()=>onAdd(1)}>행 삽입</button><button disabled={!onAdd||readonly} onClick={()=>onAdd(10)}>10행 추가</button><button disabled={!onRemove||!canSelect||readonly} onClick={onRemove}>선택 행 삭제</button></>)}
      {tab==='페이지 레이아웃'&&group('인쇄',<><button disabled={!onPrint} onClick={onPrint}>인쇄 / PDF</button>{onPrint&&<span>가로 방향 · 선택한 시트 전체 인쇄</span>}</>)}
      {tab==='수식'&&group('계산',<><button disabled={!onFormula} onClick={onFormula}>선택 셀 계산식 보기</button><span>입력 변경 시 연결된 시트를 자동 계산합니다.</span></>)}
      {tab==='데이터'&&<>{onSearch&&group('찾기',<input aria-label="표 검색" placeholder="현재 시트에서 찾기" value={query} onChange={e=>onSearch(e.target.value)}/>)}{onRefresh&&group('연결',<button onClick={onRefresh}>시스템 자료 새로고침</button>)}</>}
      {tab==='검토'&&group('메모',<button disabled={!canSelect} onClick={onNote}>셀 메모 보기 / 편집</button>)}
      {tab==='보기'&&group('시트 보기',<><button aria-pressed={freeze} onClick={onFreeze} disabled={!onFreeze}>틀 고정 {freeze?'해제':''}</button><button aria-pressed={gridlines} onClick={onGridlines} disabled={!onGridlines}>눈금선</button><button onClick={onFit} disabled={!onFit}>화면 너비에 맞춤</button></>)}
    </div>}
  </div>;
}
