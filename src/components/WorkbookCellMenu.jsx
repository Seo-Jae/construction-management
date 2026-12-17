import {useId,useState} from 'react';
import {pasteOperations,pasteSpecialChoices} from './PastePalette';
import WorkbookColorMenu from './WorkbookColorMenu';
import {FONTS,FONT_SIZES} from '../utils/laborSheetFormatting';

export function cellMenuAt(event,cell){
  if(event.type==='keydown'){
    const rect=cell?.getBoundingClientRect();
    return {x:rect?.left??0,y:rect?.bottom??0};
  }
  return {x:event.clientX,y:event.clientY};
}

const cellMenuKeys={
  '잘라내기':'T','복사':'C','붙여넣기':'P','선택하여 붙여넣기…':'S','행 삽입':'I','행 삭제':'D',
  '내용 지우기':'N','빠른 분석…':'Q','메모 삽입':'M','메모 편집':'E','메모 보기':'E',
  '메모 삭제':'M','메모 표시/숨기기':'O','셀 서식…':'F','페이지 나누기 삽입':'B',
  '페이지 나누기 모두 원래대로':'A','인쇄 영역 설정':'S','인쇄 영역 다시 설정':'R','페이지 설정…':'U',
};
export function cellMenuActions({cut,copy,paste,pasteOptions,insert,remove,clear,edit,analyze,format,note,noteLabel,noteRemove,noteToggle,pageBreak,clearPageBreaks,printArea,clearPrintArea,print}){
  const commands=[
    ['잘라내기',cut,'✂','Ctrl+X'],
    ['복사',copy,'□','Ctrl+C'],
    ['붙여넣기',paste,'▣','Ctrl+V',true],
    ['선택하여 붙여넣기…',pasteOptions],
    ...(insert||remove?[['행 삽입',insert,null,null,true],['행 삭제',remove]]:[]),
    ['내용 지우기',clear,null,'Delete',!insert&&!remove],
    ['셀 편집',edit,null,'F2'],
    ['빠른 분석…',analyze,'▥',null,true],
    [noteLabel||'메모 삽입',note,'✎',null,Boolean(noteToggle)],
    ...(noteRemove?[['메모 삭제',noteRemove,'×']]:[]),
    ...(noteToggle?[['메모 표시/숨기기',noteToggle,'▱']]:[]),
    ['셀 서식…',format,'▤','Ctrl+1',Boolean(noteToggle)],
    ['페이지 나누기 삽입',pageBreak,null,null,true],
    ['페이지 나누기 모두 원래대로',clearPageBreaks],
    ['인쇄 영역 설정',printArea],
    ['인쇄 영역 다시 설정',clearPrintArea],
    ['페이지 설정…',print],
  ];
  return commands.map(([label,run,icon,shortcut,divider])=>({label,run,icon,shortcut,divider,accessKey:cellMenuKeys[label],disabled:!run}));
}

export function QuickAnalysis({values,onClose}){
  const numbers=values.filter(value=>typeof value==='number'&&Number.isFinite(value));
  const sum=numbers.reduce((total,value)=>total+value,0);
  const metrics=[['값 개수',values.filter(value=>value!==''&&value!=null).length],
    ['숫자 개수',numbers.length],['합계',numbers.length?sum:null],
    ['평균',numbers.length?sum/numbers.length:null],
    ['최솟값',numbers.length?numbers.reduce((a,b)=>Math.min(a,b)):null],
    ['최댓값',numbers.length?numbers.reduce((a,b)=>Math.max(a,b)):null]];
  return <div className="sheet-dialog-backdrop" onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <section className="sheet-dialog lw-quick-analysis" role="dialog" aria-modal="true" aria-label="빠른 분석"
      onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();onClose();}}}>
      <h3>빠른 분석</h3>
      <dl>{metrics.map(([label,value])=><div key={label}><dt>{label}</dt>
        <dd>{value==null?'–':value.toLocaleString('ko-KR',{maximumFractionDigits:4})}</dd></div>)}</dl>
      <button autoFocus type="button" onClick={onClose}>닫기</button>
    </section>
  </div>;
}

export function headerMenuActions({axis,cut,copy,paste,pasteOptions,insert,remove,clear,format,size,hide,unhide,printArea,clearPrintArea,pageBreak,clearPageBreaks,print}){
  const isColumn=axis==='columns';
  const commands=[
    ['잘라내기',cut,'✂','Ctrl+X'],
    ['복사',copy,'□','Ctrl+C'],
    ['붙여넣기',paste,'▣','Ctrl+V',true],
    ['선택하여 붙여넣기…',pasteOptions],
    [isColumn?'열 삽입':'행 삽입',insert,null,null,true],
    [isColumn?'열 삭제':'행 삭제',remove],
    ['내용 지우기',clear,null,'Delete'],
    ['셀 서식…',format,'▤','Ctrl+1',true],
    [isColumn?'열 너비…':'행 높이…',size],
    ['숨기기',hide],
    ['숨기기 취소',unhide],
    ['페이지 나누기 삽입',pageBreak,null,null,true,isColumn?'브라우저 인쇄는 열 방향 나누기를 지원하지 않습니다.':undefined],
    ['페이지 나누기 모두 원래대로',clearPageBreaks],
    ['인쇄 영역 설정',printArea],
    ['인쇄 영역 다시 설정',clearPrintArea],
    ['페이지 설정…',print],
  ];
  const headerKeys={'열 삽입':'I','행 삽입':'I','열 삭제':'D','행 삭제':'D','열 너비…':'W','행 높이…':'R',
    '숨기기':'H','숨기기 취소':'U'};
  return commands.map(([label,run,icon,shortcut,divider,description])=>({label,run,icon,shortcut,divider,description,
    accessKey:headerKeys[label]||cellMenuKeys[label],disabled:!run}));
}

export function HeaderFormatToolbar({meta={},onFormat}){
  const disabled=!onFormat;
  const apply=patch=>onFormat?.(patch);
  const button=(title,caption,patch,pressed)=><button type="button" aria-label={title} title={title} disabled={disabled}
    aria-pressed={pressed} onClick={()=>apply(patch)}>{caption}</button>;
  const size=meta.fontSize||11;
  const index=FONT_SIZES.indexOf(size);
  return <div className="lw-header-format" role="toolbar" aria-label="빠른 셀 서식">
    <div>
      <select aria-label="글꼴" value={meta.font||'맑은 고딕'} disabled={disabled}
        onChange={event=>apply({font:event.target.value})}>
        {FONTS.map(font=><option key={font} style={{fontFamily:font}}>{font}</option>)}
      </select>
      <select aria-label="글씨 크기" value={size} disabled={disabled}
        onChange={event=>apply({fontSize:Number(event.target.value)})}>
        {FONT_SIZES.map(value=><option key={value}>{value}</option>)}
      </select>
      {button('글꼴 크기 늘림','가↑',{fontSize:FONT_SIZES[Math.min(index+1,FONT_SIZES.length-1)]})}
      {button('글꼴 크기 줄임','가↓',{fontSize:FONT_SIZES[Math.max(index-1,0)]})}
      {button('회계','₩',{numberFormat:'accounting'})}
      {button('백분율','%',{numberFormat:'percent'})}
      {button('쉼표',',',{numberFormat:'comma',decimals:0})}
    </div>
    <div>
      {button('굵게',<b>가</b>,{bold:!meta.bold},!!meta.bold)}
      {button('기울임',<i>가</i>,{italic:!meta.italic},!!meta.italic)}
      {button('밑줄',<u>가</u>,{underline:!meta.underline},!!meta.underline)}
      {button('가운데 맞춤','≡',{align:meta.align==='center'?'':'center'},meta.align==='center')}
      <WorkbookColorMenu label="채우기 색" icon={<span aria-hidden="true">▨</span>} value={meta.fill}
        fallback="#ffff00" resetLabel="채우기 없음" disabled={disabled} onChange={fill=>apply({fill})}/>
      <WorkbookColorMenu label="글꼴 색" icon={<span aria-hidden="true">A</span>} value={meta.color}
        fallback="#ff0000" resetLabel="자동" disabled={disabled} onChange={color=>apply({color})}/>
      {button('테두리','⊞',{border:meta.border==='all'?'':'all'},meta.border==='all')}
      {button('자릿수 늘림','+.0',{decimals:Math.min(10,(meta.decimals||0)+1)})}
      {button('자릿수 줄임','−.0',{decimals:Math.max(0,(meta.decimals||0)-1)})}
    </div>
  </div>;
}

export function PasteOptions({onClose,onPaste}){
  const group=useId();
  const [mode,setMode]=useState('all'),[operation,setOperation]=useState('none');
  const [transpose,setTranspose]=useState(false),[skipBlanks,setSkipBlanks]=useState(false);
  const linkEnabled=operation==='none'&&!transpose;
  function confirm(event){
    event.preventDefault();
    onPaste({mode,operation,transpose,skipBlanks});
  }
  const picks=(options,value,onChange,name)=>options.map(([choice,label,key,disabled])=>
    <label key={choice} title={disabled?'이 시트에서 지원하지 않는 Excel 서식입니다.':undefined}>
      <input type="radio" name={group+name} checked={value===choice} disabled={disabled} data-paste-key={key}
        autoFocus={choice==='all'} onChange={()=>onChange(choice)}/>{label} ({key})
    </label>);
  return <div className="sheet-dialog-backdrop" onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <form className="sheet-dialog lw-paste-dialog" role="dialog" aria-modal="true" aria-label="선택하여 붙여넣기" data-workbook-paste-dialog
      onSubmit={confirm} onKeyDown={event=>{
        event.stopPropagation();
        if(event.nativeEvent.isComposing||event.ctrlKey||event.metaKey)return;
        if(event.key==='Escape'){event.preventDefault();onClose();return;}
        if(event.key==='Enter'&&event.target.tagName!=='BUTTON'){confirm(event);return;}
        const key=/^Key[A-Z]$/.test(event.code)?event.code.slice(3):event.key.toUpperCase();
        if(key==='E'){event.preventDefault();setTranspose(value=>!value);return;}
        if(key==='B'){event.preventDefault();setSkipBlanks(value=>!value);return;}
        if(key==='L'&&linkEnabled){event.preventDefault();onPaste('link');return;}
        if(!/^[A-Z]$/.test(key))return;
        const choice=event.currentTarget.querySelector('[data-paste-key="'+key+'"]:not(:disabled)');
        if(choice){event.preventDefault();choice.focus();choice.click();}
      }}>
      <h3>선택하여 붙여넣기</h3>
      <fieldset><legend>붙여넣기</legend><div className="lw-paste-choices">
        {picks(pasteSpecialChoices,mode,setMode,'mode')}
      </div></fieldset>
      <fieldset><legend>연산</legend><div className="lw-paste-choices">
        {picks(pasteOperations,operation,setOperation,'operation')}
      </div></fieldset>
      <div className="lw-paste-flags">
        <label><input type="checkbox" checked={skipBlanks} onChange={event=>setSkipBlanks(event.target.checked)}/> 내용 있는 셀만 붙여넣기 (B)</label>
        <label><input type="checkbox" checked={transpose} onChange={event=>setTranspose(event.target.checked)}/> 행/열 바꿈 (E)</label>
      </div>
      <footer>
        <button type="button" data-workbook-paste-trigger disabled={!linkEnabled} onClick={()=>onPaste('link')}>연결하여 붙여넣기 (L)</button>
        <button type="button" onClick={onClose}>취소</button>
        <button type="submit" data-workbook-paste-trigger>확인</button>
      </footer>
    </form>
  </div>;
}

export {default} from './WorkbookFormatDialog';
